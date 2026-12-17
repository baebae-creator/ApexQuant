import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import {
  CLONE_TOP_N,
  GURU_BACKTESTS,
  GURU_KINDS,
  GURU_PROFILES,
  cloneHoldings,
  guruById,
  overlapTickers,
  pickBi,
  searchGurus,
  type GuruHolding,
  type GuruKind,
  type GuruProfile,
} from '../data/gurus';
import { fmtMoney } from '../lib/format';
import { allocationRun } from '../lib/backtestView';
import { Card, Divider, Pill } from './UI';
import { Icon } from './Icon';
import { GuruAvatar } from './GuruAvatar';
import { Sparkline } from './Charts';

type SortKey = 'CAGR' | 'SHARPE' | 'SIZE' | 'RECENT' | 'NAME';
const PAGE = 20;

const pct1 = (v: number) => `${v.toFixed(1)}%`;
const signedPct = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
const signedPct2 = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;

const CHANGE_TONE: Record<string, 'green' | 'red' | 'neutral' | 'blue'> = {
  increase: 'green',
  new: 'blue',
  decrease: 'red',
  unchanged: 'neutral',
};

/**
 * 구루 전략 라이브러리 — 구루픽(gurufollow)과 같은 실사 사진 + 전체 포트폴리오.
 *
 * · 종류 칩(13F · 행동주의 13D · 내부자 Form 4 · 컨센서스) + 검색(이름·펀드·티커·발행사)
 * · 정렬 — **13F 금액(기본)** · 백테스트 CAGR · 샤프 · 최신 공시 · 이름
 *   (2026-12-17: CAGR 기본을 13F 규모로 바꿨다. 지금의 승자를 과거에 미리 알았다고 가정한
 *    백테스트 수치가 국부펀드·연금을 맨 위에 올려 '좋은 구루'로 오해하게 만들었기 때문이다.)
 * · 카드마다 **장기 백테스트(2015~2026 CAGR·MDD·샤프)** 를 바로 보여 준다(내 투자 비중 환산 포함).
 * · 따라가기 → store.requestGuru — 기존 보유 중 새 북에 없는 종목은 매도 동의 확인 창을 거친다.
 * · 자세히 → 그 구루의 **전체 보유**(비중·13F 금액·증감·예상 평단가·괴리율·6분기 추이)와
 *   13D 공시·Form 4 거래·6분기 13F 이력·13F 수익률
 * · 비교 — 2~3명의 규모·집중도·수익률·겹치는 종목
 */
export function GuruLibrary({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const { t, lang } = useI18n();
  const { guruId, requestGuru, allocationPct } = useStore();
  const [open, setOpen] = useState(defaultOpen);
  const [kind, setKind] = useState<GuruKind | 'ALL'>('ALL');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<SortKey>('SIZE');
  const [compare, setCompare] = useState<string[]>([]);
  const [detail, setDetail] = useState<string | null>(null);

  const rows = useMemo(() => {
    const list = searchGurus(q, kind);
    const sorted = [...list];
    // 백테스트가 없는 북(개별 내부자)은 항상 뒤로 — 숫자가 있는 북부터 보여 준다.
    const cagr = (p: GuruProfile) => p.bt?.pure?.cagrPct ?? Number.NEGATIVE_INFINITY;
    const sharpe = (p: GuruProfile) => p.bt?.pure?.sharpe ?? Number.NEGATIVE_INFINITY;
    if (sort === 'CAGR') sorted.sort((a, b) => cagr(b) - cagr(a));
    else if (sort === 'SHARPE') sorted.sort((a, b) => sharpe(b) - sharpe(a));
    else if (sort === 'SIZE') sorted.sort((a, b) => b.totalValueUsd - a.totalValueUsd);
    else if (sort === 'RECENT') sorted.sort((a, b) => Date.parse(b.filedAt ?? '1970-01-01') - Date.parse(a.filedAt ?? '1970-01-01'));
    else sorted.sort((a, b) => pickBi(a.name, lang).localeCompare(pickBi(b.name, lang)));
    return sorted;
  }, [q, kind, sort, lang]);

  const searching = q.trim().length > 0 || kind !== 'ALL';
  const shown = searching || open ? rows : rows.slice(0, 3);
  const active = (p: GuruProfile) => p.id === guruId;
  const toggleCompare = (id: string) =>
    setCompare((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(-3)));

  return (
    <Card style={{ marginTop: 12 }} pad={15}>
      <Pressable onPress={() => setOpen((v) => !v)} focusable={false} accessibilityLabel={t('guru.libraryTitle')}>
        <View style={styles.head}>
          <Icon name="grid" size={15} color={C.blueBright} />
          <Text style={[T.h3, { fontSize: 14, flex: 1, minWidth: 0 }]} numberOfLines={1}>
            {t('guru.libraryTitle')}
          </Text>
          <Pill label={`${GURU_PROFILES.length}`} tone="blue" size="xs" />
          <Icon name={open ? 'chevronDown' : 'chevronRight'} size={14} color={C.textSub} />
        </View>
      </Pressable>
      <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15, marginTop: 6 }]}>{t('guru.libraryBody', { n: GURU_PROFILES.length })}</Text>

      {!open ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 9 }}>
          {shown.map((p) => (
            <Pill key={p.id} label={pickBi(p.name, lang)} tone={active(p) ? 'green' : 'neutral'} size="xs" />
          ))}
          <Pill label={t('guru.showAll', { n: GURU_PROFILES.length })} tone="outline" size="xs" />
        </View>
      ) : (
        <>
          {/* 검색 */}
          <View style={styles.searchRow}>
            <Icon name="search" size={13} color={C.textFaint} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder={t('guru.searchPlaceholder')}
              placeholderTextColor={C.textFaint}
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
              accessibilityLabel={t('guru.searchPlaceholder')}
            />
            {q ? (
              <Pressable onPress={() => setQ('')} focusable={false} accessibilityLabel={t('guru.clear')} hitSlop={8}>
                <Icon name="x" size={13} color={C.textSub} />
              </Pressable>
            ) : null}
          </View>

          {/* 종류 */}
          <View style={styles.chipWrap}>
            <Chip label={t('guru.kindAll')} on={kind === 'ALL'} onPress={() => setKind('ALL')} />
            {GURU_KINDS.map((k) => (
              <Chip key={k.key} label={t(k.labelKey)} on={kind === k.key} onPress={() => setKind(k.key)} />
            ))}
          </View>

          {/* 정렬 — 13F 공시 규모순이 기본(사후 편향이 없는 사실) */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            <Text style={[T.meta, { fontSize: 9.5 }]}>SORT</Text>
            <Chip label={t('guru.sortSize')} on={sort === 'SIZE'} onPress={() => setSort('SIZE')} small />
            <Chip label={t('guru.sortCagr')} on={sort === 'CAGR'} onPress={() => setSort('CAGR')} small />
            <Chip label={t('guru.sortSharpe')} on={sort === 'SHARPE'} onPress={() => setSort('SHARPE')} small />
            <Chip label={t('guru.sortRecent')} on={sort === 'RECENT'} onPress={() => setSort('RECENT')} small />
            <Chip label={t('guru.sortName')} on={sort === 'NAME'} onPress={() => setSort('NAME')} small />
          </View>

          {/* 편향 고지 — 성과 정렬을 고른 순간에만 강조해 보여 준다 */}
          <Text
            style={[
              T.meta,
              {
                fontSize: 9,
                lineHeight: 13,
                marginTop: 6,
                color: sort === 'CAGR' || sort === 'SHARPE' ? C.amberBright : C.textFaint,
              },
            ]}
            numberOfLines={3}
          >
            {sort === 'CAGR' || sort === 'SHARPE' ? t('guru.biasNotice') : t('guru.sortDefaultNote')}
          </Text>

          {compare.length >= 2 ? <ComparePanel ids={compare} onClear={() => setCompare([])} /> : null}

          {shown.length === 0 ? (
            <Text style={[T.meta, { marginTop: 12 }]}>{t('guru.empty')}</Text>
          ) : (
            <View style={{ gap: 7, marginTop: 11 }}>
              {shown.map((p) => (
                <GuruRow
                  key={p.id}
                  p={p}
                  allocPct={allocationPct}
                  active={active(p)}
                  inCompare={compare.includes(p.id)}
                  open={detail === p.id}
                  onFollow={() => requestGuru(p.id)}
                  onCompare={() => toggleCompare(p.id)}
                  onDetail={() => setDetail((v) => (v === p.id ? null : p.id))}
                />
              ))}
            </View>
          )}

          <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 10, color: C.textFaint }]}>
            {t('guru.applyNote', { n: CLONE_TOP_N })}
          </Text>
        </>
      )}
    </Card>
  );
}

function Chip({ label, on, onPress, small }: { label: string; on: boolean; onPress: () => void; small?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      focusable={false}
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      style={[styles.chip, small && { paddingHorizontal: 8, paddingVertical: 4 }, on && styles.chipOn]}
    >
      <Text style={{ fontSize: small ? 9.5 : 11, fontWeight: '700', color: on ? C.greenBright : C.textSub }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function GuruRow({
  p,
  allocPct,
  active,
  inCompare,
  open,
  onFollow,
  onCompare,
  onDetail,
}: {
  p: GuruProfile;
  allocPct: number;
  active: boolean;
  inCompare: boolean;
  open: boolean;
  onFollow: () => void;
  onCompare: () => void;
  onDetail: () => void;
}) {
  const { t, lang } = useI18n();
  const top = p.holdings.slice(0, 3);
  const run = p.bt?.pure;
  const mine = useMemo(() => allocationRun(p.bt?.pure, allocPct), [p.bt?.pure, allocPct]);
  return (
    <View style={[styles.row, active && { borderColor: C.greenLine, backgroundColor: C.greenBg }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
        <GuruAvatar id={p.id} name={p.name} kind={p.kind} lang={lang} size={44} ring={active} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
            <Text style={[T.bodySm, { color: C.text, fontWeight: '700', fontSize: 13.5 }]} numberOfLines={1}>
              {pickBi(p.name, lang)}
            </Text>
            {active ? <Pill label={t('guru.following')} tone="green" size="xs" icon="check" /> : null}
            {p.stale ? <Pill label={t('guru.stale')} tone="amber" size="xs" /> : null}
            {p.filings13d?.length ? <Pill label="13D" tone="purple" size="xs" /> : null}
          </View>
          <Text style={[T.meta, { fontSize: 10, marginTop: 1 }]} numberOfLines={1}>
            {p.fund} · {p.totalValueLabel} · {t('guru.positions', { n: p.positionCount })}
          </Text>
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 1, color: C.textFaint }]} numberOfLines={1}>
            {t(`guru.kind.${p.kind}`)} {p.reportDate ? `· ${p.reportDate}` : ''}
          </Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 7 }}>
        {top.map((h) => (
          <Pill key={h.ticker} label={`${h.ticker} ${pct1(h.weightPct)}`} tone="neutral" size="xs" />
        ))}
        {p.holdings.length > top.length ? (
          <Pill label={`+${p.holdings.length - top.length}`} tone="outline" size="xs" />
        ) : null}
        <Pill label={t('guru.coverage', { pct: p.coveragePct.toFixed(1) })} tone="outline" size="xs" />
        {p.return13f ? <Pill label={`1Y ${signedPct(p.return13f.oneYear)}`} tone={p.return13f.oneYear >= 0 ? 'green' : 'red'} size="xs" /> : null}
      </View>

      {/* 장기 백테스트 — 고를 때 바로 보이는 숫자 (2015~2026) */}
      <View style={styles.btStrip}>
        {run ? (
          <>
            <Text style={[T.micro, { fontSize: 8, color: C.textFaint, letterSpacing: 0.6 }]}>BT</Text>
            <View style={styles.btCell}>
              <Text style={[styles.btLabel]}>{t('guru.btCagr')}</Text>
              <Text style={[styles.btValue, { color: run.cagrPct >= 0 ? C.greenBright : C.redBright }]} numberOfLines={1}>
                {signedPct2(run.cagrPct)}
              </Text>
            </View>
            <View style={styles.btCell}>
              <Text style={[styles.btLabel]}>{t('guru.btMdd')}</Text>
              <Text style={[styles.btValue, { color: C.redBright }]} numberOfLines={1}>
                {run.mddPct.toFixed(1)}%
              </Text>
            </View>
            <View style={styles.btCell}>
              <Text style={[styles.btLabel]}>{t('guru.btSharpe')}</Text>
              <Text style={[styles.btValue, { color: C.textSub }]} numberOfLines={1}>
                {run.sharpe.toFixed(2)}
              </Text>
            </View>
          </>
        ) : (
          <>
            <Text style={[T.micro, { fontSize: 8, color: C.textFaint, letterSpacing: 0.6 }]}>BT</Text>
            <Text style={[T.meta, { fontSize: 9.5, color: C.textFaint, flex: 1 }]} numberOfLines={1}>
              {t('guru.btMissing')}
            </Text>
          </>
        )}
      </View>
      {run && allocPct !== 100 && mine ? (
        <Text style={[T.meta, { fontSize: 8.5, marginTop: 3, color: C.blueBright }]} numberOfLines={1}>
          {t('guru.btMineLine', {
            pct: allocPct,
            cagr: signedPct2(mine.cagrPct),
            mdd: `${mine.mddPct.toFixed(1)}%`,
          })}
        </Text>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
        <Pressable
          onPress={onFollow}
          focusable={false}
          accessibilityLabel={`${t('guru.follow')} ${pickBi(p.name, lang)}`}
          style={[styles.followBtn, active && { backgroundColor: C.greenBg, borderColor: C.greenLine }]}
        >
          <Icon name={active ? 'check' : 'target'} size={11} color={active ? C.greenBright : C.text} />
          <Text style={{ fontSize: 10.5, fontWeight: '700', color: active ? C.greenBright : C.text }}>
            {active ? t('guru.following') : t('guru.follow')}
          </Text>
        </Pressable>
        <Pressable
          onPress={onCompare}
          focusable={false}
          accessibilityLabel={t('guru.compare')}
          style={[styles.smallBtn, inCompare && { borderColor: C.blue, backgroundColor: C.blueBg }]}
        >
          <Text style={{ fontSize: 10, fontWeight: '700', color: inCompare ? C.blueBright : C.textSub }}>
            {inCompare ? t('guru.compareOn') : t('guru.compare')}
          </Text>
        </Pressable>
        <Pressable onPress={onDetail} focusable={false} accessibilityLabel={t('guru.details')} style={styles.smallBtn}>
          <Text style={{ fontSize: 10, fontWeight: '700', color: C.textSub }}>{open ? t('guru.hide') : t('guru.details')}</Text>
        </Pressable>
      </View>

      {open ? <GuruDetail p={p} /> : null}
    </View>
  );
}

/** 자세히 — 전체 포트폴리오·6분기 이력·13D·Form 4·한계. */
function GuruDetail({ p }: { p: GuruProfile }) {
  const { t, lang } = useI18n();
  const [showAll, setShowAll] = useState(false);
  const rows = showAll ? p.holdings : p.holdings.slice(0, PAGE);
  const values = p.historySeries.map((h) => h.v / 1e9);

  return (
    <View style={styles.detail}>
      {/* 13F 요약 */}
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <MiniStat label={t('guru.colValue')} value={p.totalValueLabel} />
        <MiniStat label={t('guru.colPositions')} value={String(p.positionCount)} />
        <MiniStat
          label={t('guru.return1y')}
          value={p.return13f ? signedPct(p.return13f.oneYear) : '—'}
          tone={p.return13f ? (p.return13f.oneYear >= 0 ? C.greenBright : C.redBright) : undefined}
        />
        <MiniStat
          label={t('guru.returnQ')}
          value={p.return13f ? signedPct(p.return13f.quarter) : '—'}
          tone={p.return13f ? (p.return13f.quarter >= 0 ? C.greenBright : C.redBright) : undefined}
        />
      </View>

      {values.length >= 2 ? (
        <View style={{ marginTop: 8 }}>
          <Text style={[T.micro, { fontSize: 8.5 }]}>{t('guru.aumTrend').toUpperCase()}</Text>
          <View style={{ marginTop: 4 }}>
            <Sparkline values={values} color={C.blue} height={30} strokeWidth={1.5} fill={false} />
          </View>
          <Text style={[T.meta, { fontSize: 8.5, marginTop: 3 }]} numberOfLines={1}>
            {p.historySeries[0]?.d} → {p.historySeries[p.historySeries.length - 1]?.d} · {t('guru.aumUnit')}
          </Text>
        </View>
      ) : null}

      {/* 전체 보유 표 */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }}>
        <Text style={[T.micro, { fontSize: 8.5, flex: 1 }]}>{t('guru.fullBook').toUpperCase()}</Text>
        <Pill label={t('guru.cloneTop', { n: CLONE_TOP_N })} tone="green" size="xs" />
      </View>
      {p.holdings.length === 0 ? (
        <Text style={[T.meta, { fontSize: 10, lineHeight: 14, marginTop: 6 }]}>{t('guru.noHoldings')}</Text>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 5, paddingBottom: 3, borderBottomWidth: 1, borderBottomColor: C.border }}>
            <Text style={[T.meta, { width: 62, fontSize: 8 }]}>{t('guru.colTicker')}</Text>
            <Text style={[T.meta, { flex: 1, fontSize: 8 }]} numberOfLines={1}>
              {t('guru.colIssuer')}
            </Text>
            <Text style={[T.meta, { width: 50, textAlign: 'right', fontSize: 8 }]}>{t('guru.colWeight')}</Text>
          </View>
          {rows.map((h, i) => (
            <HoldingRow key={`${h.ticker}-${i}`} h={h} cloneIndex={i < CLONE_TOP_N} />
          ))}
          {p.holdings.length > PAGE ? (
            <Pressable onPress={() => setShowAll((v) => !v)} focusable={false} style={{ marginTop: 6, alignItems: 'center' }}>
              <Text style={[T.tag, { color: C.blue }]}>
                {showAll ? t('guru.showLess') : t('guru.showMore', { n: p.holdings.length - PAGE })}
              </Text>
            </Pressable>
          ) : null}
          <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 5, color: C.amberBright }]} numberOfLines={3}>
            {t('guru.coverageNote', { pct: p.coveragePct.toFixed(1) })}
          </Text>
        </>
      )}

      {/* 13D 공시 */}
      {p.filings13d?.length ? (
        <View style={{ marginTop: 9 }}>
          <Text style={[T.micro, { fontSize: 8.5 }]}>{t('guru.filings13d').toUpperCase()}</Text>
          {p.filings13d.slice(0, 5).map((f) => (
            <Text key={`${f.accession ?? f.filedDate}-${f.ticker}`} style={[T.meta, { fontSize: 9.5, marginTop: 3 }]} numberOfLines={2}>
              {f.form} · {f.filedDate} · {f.issuer}
              {f.ticker ? ` (${f.ticker})` : ''}
              {f.percent ? ` · ${f.percent.toFixed(1)}%` : ''}
            </Text>
          ))}
        </View>
      ) : null}

      {/* Form 4 거래 */}
      {p.form4?.transactions?.length ? (
        <View style={{ marginTop: 9 }}>
          <Text style={[T.micro, { fontSize: 8.5 }]}>{t('guru.form4Title').toUpperCase()}</Text>
          <Text style={[T.meta, { fontSize: 9, marginTop: 2 }]} numberOfLines={2}>
            {p.form4.issuer} · {p.form4.relationship} · {t('guru.form4Owned', { n: Math.round(p.form4.sharesOwned).toLocaleString('en-US') })}
          </Text>
          {p.form4.transactions.slice(0, 6).map((x, i) => (
            <View key={`${x.date}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 }}>
              <Text style={[T.meta, { width: 66, fontSize: 9 }]}>{x.date}</Text>
              <Pill
                label={x.code}
                tone={x.code === 'P' ? 'green' : x.code === 'S' ? 'red' : 'neutral'}
                size="xs"
              />
              <Text style={[T.meta, { flex: 1, fontSize: 9.5 }]} numberOfLines={1}>
                {x.label} · {Math.round(x.shares).toLocaleString('en-US')}
                {x.price > 0 ? ` @ $${x.price.toFixed(2)}` : ''}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* 구성원(컨센서스·13D 합성) */}
      {p.members?.length ? (
        <View style={{ marginTop: 9 }}>
          <Text style={[T.micro, { fontSize: 8.5 }]}>
            {p.kind === 'CONSENSUS' ? t('guru.consensusTitle') : t('guru.activistTitle')}
          </Text>
          {p.members.slice(0, 10).map((m) => (
            <View key={m.ticker} style={styles.holdingRow}>
              <Text style={[T.bodySm, { width: 60, color: C.text, fontWeight: '700', fontSize: 11 }]} numberOfLines={1}>
                {m.ticker}
              </Text>
              <Text style={[T.meta, { flex: 1, fontSize: 9 }]} numberOfLines={2}>
                {m.gurus.slice(0, 4).map((id) => pickBi(guruById(id).name, lang)).join(' · ')}
                {m.gurus.length > 4 ? ` +${m.gurus.length - 4}` : ''}
              </Text>
              <Text style={[T.meta, { fontSize: 9, width: 64, textAlign: 'right' }]} numberOfLines={1}>
                {m.note ?? `${m.gurus.length}`}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* 내부자 합성 모드 */}
      {p.insiderBook?.length ? (
        <View style={{ marginTop: 9 }}>
          <Text style={[T.micro, { fontSize: 8.5 }]}>{t('guru.insiderTitle').toUpperCase()}</Text>
          {p.insiderBook.slice(0, 8).map((b) => (
            <Text key={b.ticker} style={[T.meta, { fontSize: 9.5, marginTop: 2 }]} numberOfLines={2}>
              {b.ticker} · {b.lastDate} · {b.people.join(', ')}
            </Text>
          ))}
        </View>
      ) : null}

      {p.history ? (
        <Text style={[T.meta, { fontSize: 9.5, lineHeight: 13.5, marginTop: 8 }]} numberOfLines={2}>
          {t('guru.history')} {p.history.cagrPct.toFixed(1)}% ·{' '}
          {t('guru.historyBasis', { period: p.history.period, basis: pickBi(p.history.basis, lang) })}
        </Text>
      ) : null}

      {p.bt?.pure ? (
        <View style={{ marginTop: 8 }}>
          <Text style={[T.micro, { fontSize: 8.5 }]}>{t('guru.backtest').toUpperCase()}</Text>
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 3 }]} numberOfLines={2}>
            {t('guru.btPure')} {signedPct2(p.bt.pure.cagrPct)} · {t('guru.btMdd')} {p.bt.pure.mddPct.toFixed(1)}% ·{' '}
            {t('guru.btSharpe')} {p.bt.pure.sharpe.toFixed(2)} · {t('guru.btYears', { n: Math.round(p.bt.pure.years) })}
          </Text>
          {GURU_BACKTESTS.spy ? (
            <Text style={[T.meta, { fontSize: 9, marginTop: 2, color: C.textFaint }]} numberOfLines={1}>
              {t('guru.btSpy', {
                cagr: GURU_BACKTESTS.spy.cagrPct.toFixed(2),
                mdd: GURU_BACKTESTS.spy.mddPct.toFixed(2),
              })}
            </Text>
          ) : null}
        </View>
      ) : (
        <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 8, color: C.textFaint }]} numberOfLines={2}>
          {t('guru.noBacktest')}
        </Text>
      )}

      {p.note ? (
        <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 6, color: C.textSub }]} numberOfLines={3}>
          {pickBi(p.note, lang)}
        </Text>
      ) : null}
      <Text style={[T.meta, { fontSize: 8.5, lineHeight: 12.5, marginTop: 4, color: C.amberBright }]} numberOfLines={3}>
        {t('guru.btCaveat')}
      </Text>
      {p.warnings.length ? (
        <Text style={[T.meta, { fontSize: 8.5, lineHeight: 12, marginTop: 4, color: C.textFaint }]} numberOfLines={2}>
          {p.warnings.join(' · ')}
        </Text>
      ) : null}
    </View>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <View style={styles.stat}>
      <Text style={[T.meta, { fontSize: 8, color: C.textFaint }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[T.numSm, { fontSize: 12, marginTop: 1, color: tone ?? C.text }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

/** 13F 금액은 수십억 달러라 좁은 칸에선 축약해 쓴다. */
function compactUsd(v: number): string {
  if (!(v > 0)) return '—';
  if (v >= 1e9) return `$${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
  return `$${Math.round(v)}`;
}

function HoldingRow({ h, cloneIndex }: { h: GuruHolding; cloneIndex: boolean }) {
  const { t } = useI18n();
  return (
    <View style={styles.holdBlock}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={[T.bodySm, { width: 62, color: C.text, fontWeight: '700', fontSize: 11.5 }]} numberOfLines={1}>
          {h.ticker}
        </Text>
        <Text style={[T.meta, { flex: 1, minWidth: 0, fontSize: 9 }]} numberOfLines={1}>
          {h.issuer}
        </Text>
        <Pill label={t(`guru.change.${h.change}`)} tone={CHANGE_TONE[h.change] ?? 'neutral'} size="xs" />
        <Text
          style={[T.numSm, { width: 50, textAlign: 'right', fontSize: 11, color: cloneIndex ? C.greenBright : C.textSub }]}
          numberOfLines={1}
        >
          {h.weightPct.toFixed(2)}%
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 1 }}>
        <View style={{ width: 62, height: 13 }}>
          {h.trend.length >= 2 ? (
            <Sparkline
              values={h.trend}
              color={h.trend[h.trend.length - 1] >= h.trend[0] ? C.green : C.red}
              height={13}
              strokeWidth={1.2}
              fill={false}
            />
          ) : null}
        </View>
        <Text style={[T.meta, { flex: 1, minWidth: 0, fontSize: 8.5 }]} numberOfLines={1}>
          {compactUsd(h.valueUsd)}
        </Text>
        <Text style={[T.meta, { width: 50, textAlign: 'right', fontSize: 8.5 }]} numberOfLines={1}>
          {h.estAvg ? `$${h.estAvg.toFixed(0)}` : '—'}
        </Text>
        <Text
          style={[
            T.meta,
            {
              width: 50,
              textAlign: 'right',
              fontSize: 8.5,
              color: h.premiumPct === null ? C.textFaint : h.premiumPct >= 0 ? C.greenBright : C.redBright,
            },
          ]}
          numberOfLines={1}
        >
          {h.premiumPct === null ? '—' : `${h.premiumPct >= 0 ? '+' : ''}${h.premiumPct.toFixed(0)}%`}
        </Text>
      </View>
    </View>
  );
}

/** 비교 — 2~3명의 규모·집중도·수익률·겹치는 종목. */
function ComparePanel({ ids, onClear }: { ids: string[]; onClear: () => void }) {
  const { t, lang } = useI18n();
  const picked = ids.map((id) => GURU_PROFILES.find((p) => p.id === id)).filter((p): p is GuruProfile => !!p);
  if (picked.length < 2) return null;
  const overlaps: { a: string; b: string; list: string[] }[] = [];
  for (let i = 0; i < picked.length; i++) {
    for (let j = i + 1; j < picked.length; j++) {
      overlaps.push({
        a: pickBi(picked[i].name, lang),
        b: pickBi(picked[j].name, lang),
        list: overlapTickers(picked[i], picked[j]),
      });
    }
  }
  const rows: { key: string; value: (p: GuruProfile) => string }[] = [
    { key: 'guru.rowAsOf', value: (p) => (p.reportDate ?? p.filedAt ?? '—') },
    { key: 'guru.colValue', value: (p) => p.totalValueLabel },
    { key: 'guru.rowPositions', value: (p) => p.positionCount.toLocaleString('en-US') },
    { key: 'guru.rowCoverage', value: (p) => `${p.coveragePct.toFixed(1)}%` },
    { key: 'guru.return1y', value: (p) => (p.return13f ? signedPct(p.return13f.oneYear) : '—') },
    { key: 'guru.rowCagr', value: (p) => (p.bt?.pure ? `+${p.bt.pure.cagrPct.toFixed(1)}%` : '—') },
    { key: 'guru.rowMdd', value: (p) => (p.bt?.pure ? `${p.bt.pure.mddPct.toFixed(1)}%` : '—') },
    { key: 'guru.rowSharpe', value: (p) => (p.bt?.pure ? p.bt.pure.sharpe.toFixed(2) : '—') },
    { key: 'guru.rowHistory', value: (p) => (p.history ? `${p.history.cagrPct.toFixed(1)}%` : '—') },
  ];
  return (
    <View style={styles.compare}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name="layers" size={12} color={C.blueBright} />
        <Text style={[T.micro, { fontSize: 9, flex: 1 }]}>{t('guru.compareTitle').toUpperCase()}</Text>
        <Pressable onPress={onClear} focusable={false} accessibilityLabel={t('guru.clear')} hitSlop={8}>
          <Text style={[T.tag, { color: C.blue }]}>{t('guru.clear')}</Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', marginTop: 7 }}>
        <View style={{ width: 74 }} />
        {picked.map((p) => (
          <View key={p.id} style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
            <GuruAvatar id={p.id} name={p.name} kind={p.kind} lang={lang} size={30} />
            <Text style={[T.meta, { fontSize: 9.5, fontWeight: '700', color: C.text, marginTop: 3 }]} numberOfLines={1}>
              {pickBi(p.name, lang)}
            </Text>
            <Text style={[T.meta, { fontSize: 8, color: C.textFaint }]} numberOfLines={1}>
              {p.fundShort}
            </Text>
          </View>
        ))}
      </View>
      {rows.map((r) => (
        <View key={r.key} style={{ flexDirection: 'row', marginTop: 5 }}>
          <Text style={[T.meta, { width: 74, fontSize: 8.5 }]} numberOfLines={1}>
            {t(r.key)}
          </Text>
          {picked.map((p) => (
            <Text key={p.id} style={[T.numSm, { flex: 1, fontSize: 10.5, color: C.text, textAlign: 'center' }]} numberOfLines={1}>
              {r.value(p)}
            </Text>
          ))}
        </View>
      ))}
      <Divider style={{ marginVertical: 7 }} />
      {overlaps.map((o) => (
        <Text key={`${o.a}-${o.b}`} style={[T.meta, { fontSize: 8.5, marginTop: 2 }]} numberOfLines={2}>
          {o.a} ∩ {o.b}: {o.list.length ? o.list.slice(0, 8).join(', ') : t('guru.overlapNone')}
        </Text>
      ))}
      <Text style={[T.meta, { fontSize: 8, lineHeight: 11, marginTop: 5, color: C.textFaint }]} numberOfLines={2}>
        {t('guru.compareBody')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: S.radiusSm,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.bg,
  },
  input: { flex: 1, minWidth: 0, color: C.text, fontSize: 12, padding: 0 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 9 },
  chip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: S.pill,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surfaceAlt,
  },
  chipOn: { borderColor: C.greenLine, backgroundColor: C.greenBg },
  row: {
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.bg,
    borderRadius: S.radiusSm,
    padding: 10,
  },
  followBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: S.pill,
    borderWidth: 1,
    borderColor: C.borderStrong,
    backgroundColor: C.surfaceHi,
  },
  smallBtn: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: S.pill,
    borderWidth: 1,
    borderColor: C.border,
  },
  detail: {
    marginTop: 9,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
  stat: {
    flex: 1,
    minWidth: 0,
    backgroundColor: C.surfaceAlt,
    borderRadius: 8,
    paddingVertical: 5,
    paddingHorizontal: 6,
  },
  holdingRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2.5 },
  holdBlock: { paddingVertical: 3, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.04)' },
  btStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 7,
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: C.surfaceAlt,
  },
  btCell: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
  btLabel: { fontSize: 8, fontWeight: '700', letterSpacing: 0.3, color: C.textFaint },
  btValue: { fontSize: 11.5, fontWeight: '700' },
  compare: {
    marginTop: 10,
    padding: 10,
    borderRadius: S.radiusSm,
    borderWidth: 1,
    borderColor: 'rgba(56,189,248,0.35)',
    backgroundColor: C.blueBg,
  },
});
