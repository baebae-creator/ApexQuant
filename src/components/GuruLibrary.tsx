import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import {
  GURU_CATEGORIES,
  GURU_PROFILES,
  overlapTickers,
  pickBi,
  searchGurus,
  type GuruCategory,
  type GuruProfile,
} from '../data/gurus';
import { Card, Divider, Pill } from './UI';
import { Icon } from './Icon';

type SortKey = 'RECENT' | 'WEIGHT' | 'NAME';

const pct1 = (v: number) => `${v.toFixed(1)}%`;
const usdB = (v: number) =>
  v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${Math.round(v / 1e6)}M` : `$${Math.round(v)}`;

/**
 * 구루 전략 라이브러리 — 21개 모드(19명 13F + 내부자 Form 4 + 컨센서스)를 한 화면에서 탐색한다.
 *
 * · 카테고리 칩(가치·매크로·퀀트·행동주의·성장·내부자·컨센서스) + 검색(이름·펀드·티커·발행사)
 * · 정렬 — 최신 공시 / 상위 비중 / 이름
 * · 따라가기 → store.setGuru (모드도 GURU 로 바뀌고 다음 스캔에서 모의계좌가 재조정된다)
 * · 비교 — 2~3명을 골라 기준일·집중도·클론 백테스트·겹치는 종목을 나란히
 * · 자세히 — 전체 보유 표, 13D 공시, 공개 펀드 수익률, 백테스트, 한계 고지
 */
export function GuruLibrary({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const { t, lang } = useI18n();
  const { mode, guruId, setGuru } = useStore();
  const [open, setOpen] = useState(defaultOpen);
  const [cat, setCat] = useState<GuruCategory | 'ALL'>('ALL');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<SortKey>('RECENT');
  const [compare, setCompare] = useState<string[]>([]);
  const [detail, setDetail] = useState<string | null>(null);

  useEffect(() => {
    if (defaultOpen) setOpen(true);
  }, [defaultOpen]);

  const rows = useMemo(() => {
    const list = searchGurus(q, cat);
    const sorted = [...list];
    if (sort === 'RECENT') {
      sorted.sort((a, b) => Date.parse(b.filedAt ?? '1970-01-01') - Date.parse(a.filedAt ?? '1970-01-01'));
    } else if (sort === 'WEIGHT') {
      sorted.sort((a, b) => (b.holdings[0]?.weightPct ?? 0) - (a.holdings[0]?.weightPct ?? 0));
    } else {
      sorted.sort((a, b) => pickBi(a.name, lang).localeCompare(pickBi(b.name, lang)));
    }
    return sorted;
  }, [q, cat, sort, lang]);

  const searching = q.trim().length > 0 || cat !== 'ALL';
  const shown = searching || open ? rows : rows.slice(0, 3);
  const active = (p: GuruProfile) => mode === 'GURU' && p.id === guruId;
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
      <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15, marginTop: 6 }]}>{t('guru.libraryBody')}</Text>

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

          {/* 카테고리 */}
          <View style={styles.chipWrap}>
            <Chip label={t('guru.catAll')} on={cat === 'ALL'} onPress={() => setCat('ALL')} />
            {GURU_CATEGORIES.map((c) => (
              <Chip key={c.key} label={t(c.labelKey)} on={cat === c.key} onPress={() => setCat(c.key)} />
            ))}
          </View>

          {/* 정렬 */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
            <Text style={[T.meta, { fontSize: 9.5 }]}>SORT</Text>
            <Chip label={t('guru.sortRecent')} on={sort === 'RECENT'} onPress={() => setSort('RECENT')} small />
            <Chip label={t('guru.sortWeight')} on={sort === 'WEIGHT'} onPress={() => setSort('WEIGHT')} small />
            <Chip label={t('guru.sortName')} on={sort === 'NAME'} onPress={() => setSort('NAME')} small />
          </View>

          {compare.length >= 2 ? <ComparePanel ids={compare} onClear={() => setCompare([])} /> : null}

          {shown.length === 0 ? (
            <Text style={[T.meta, { marginTop: 12 }]}>{t('guru.empty')}</Text>
          ) : (
            <View style={{ gap: 7, marginTop: 11 }}>
              {shown.map((p) => (
                <GuruRow
                  key={p.id}
                  p={p}
                  active={active(p)}
                  inCompare={compare.includes(p.id)}
                  open={detail === p.id}
                  onFollow={() => setGuru(p.id)}
                  onCompare={() => toggleCompare(p.id)}
                  onDetail={() => setDetail((v) => (v === p.id ? null : p.id))}
                />
              ))}
            </View>
          )}

          {!searching && open ? (
            <Pressable onPress={() => setOpen(false)} focusable={false} style={{ marginTop: 10, alignItems: 'center' }}>
              <Text style={[T.tag, { color: C.blue }]}>{t('guru.collapse')}</Text>
            </Pressable>
          ) : null}

          <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 10, color: C.textFaint }]}>
            {t('guru.applyNote')}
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
  active,
  inCompare,
  open,
  onFollow,
  onCompare,
  onDetail,
}: {
  p: GuruProfile;
  active: boolean;
  inCompare: boolean;
  open: boolean;
  onFollow: () => void;
  onCompare: () => void;
  onDetail: () => void;
}) {
  const { t, lang } = useI18n();
  const top = p.holdings.slice(0, 4);
  const date = p.reportDate ?? p.filedAt;
  return (
    <View style={[styles.row, active && { borderColor: C.greenLine, backgroundColor: C.greenBg }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
            <Text style={[T.bodySm, { color: C.text, fontWeight: '700', fontSize: 13 }]} numberOfLines={1}>
              {pickBi(p.name, lang)}
            </Text>
            <Pill label={t(GURU_CATEGORIES.find((c) => c.key === p.category)?.labelKey ?? 'guru.catAll')} tone="neutral" size="xs" />
            {active ? <Pill label={t('guru.following')} tone="green" size="xs" icon="check" /> : null}
            {p.stale ? <Pill label={t('guru.stale')} tone="amber" size="xs" /> : null}
            {p.event13D ? <Pill label="13D" tone="purple" size="xs" /> : null}
          </View>
          <Text style={[T.meta, { fontSize: 10, marginTop: 1 }]} numberOfLines={1}>
            {p.fund}
            {date ? ` · ${date}` : ''}
            {` · ${t('guru.positions', { n: p.positionCount })}`}
          </Text>
        </View>
      </View>

      <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15, marginTop: 5 }]} numberOfLines={2}>
        {pickBi(p.style, lang)}
      </Text>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
        {top.map((h) => (
          <Pill key={h.ticker} label={`${h.ticker} ${pct1(h.weightPct)}`} tone="neutral" size="xs" />
        ))}
        {p.holdings.length > top.length ? (
          <Pill label={`+${p.holdings.length - top.length}`} tone="outline" size="xs" />
        ) : null}
        <Pill label={t('guru.coverage', { pct: p.coveragePct.toFixed(1) })} tone="outline" size="xs" />
      </View>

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

/** 자세히 — 전체 보유 표·13D·공개 수익률·백테스트·한계. */
function GuruDetail({ p }: { p: GuruProfile }) {
  const { t, lang } = useI18n();
  const bt = p.bt;
  const consYear = bt?.def30?.annual ?? bt?.pure?.annual;
  return (
    <View style={styles.detail}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={[T.micro, { fontSize: 8.5, flex: 1 }]}>{t('guru.targets').toUpperCase()}</Text>
        <Text style={[T.meta, { fontSize: 8.5 }]}>{pickBi(p.tags, lang)}</Text>
      </View>
      {p.holdings.length === 0 ? (
        <Text style={[T.meta, { fontSize: 10, lineHeight: 14, marginTop: 6 }]}>{t('guru.noHoldings')}</Text>
      ) : (
        <View style={{ marginTop: 5 }}>
          {p.holdings.map((h) => (
            <View key={h.ticker} style={styles.holdingRow}>
              <Text style={[T.bodySm, { width: 58, color: C.text, fontWeight: '700', fontSize: 11.5 }]} numberOfLines={1}>
                {h.ticker}
              </Text>
              <Text style={[T.meta, { flex: 1, fontSize: 9.5 }]} numberOfLines={1}>
                {h.issuer}
              </Text>
              <Text style={[T.numSm, { fontSize: 11.5, color: C.textSub }]}>{pct1(h.weightPct)}</Text>
              <Text style={[T.meta, { fontSize: 9, width: 62, textAlign: 'right' }]} numberOfLines={1}>
                {h.valueUsd > 0 ? usdB(h.valueUsd) : '—'}
              </Text>
            </View>
          ))}
        </View>
      )}
      <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 5, color: C.amberBright }]} numberOfLines={3}>
        {t('guru.coverageNote', { pct: p.coveragePct.toFixed(1) })}
      </Text>

      {p.event13D ? (
        <View style={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name="alert" size={11} color={C.purple} />
          <Text style={[T.meta, { fontSize: 9.5, flex: 1 }]} numberOfLines={2}>
            {t('guru.event13d', { form: p.event13D.form, date: p.event13D.filedAt })}
            {p.event13D.issuer || p.event13D.ticker
              ? ` · ${t('guru.event13dTicker', { issuer: p.event13D.issuer ?? '', ticker: p.event13D.ticker ?? '—' })}`
              : ''}
          </Text>
        </View>
      ) : null}

      {p.insiderBook?.length ? (
        <View style={{ marginTop: 9 }}>
          <Text style={[T.micro, { fontSize: 8.5 }]}>{t('guru.insiderTitle').toUpperCase()}</Text>
          <Text style={[T.meta, { fontSize: 9.5, lineHeight: 13.5, marginTop: 3 }]} numberOfLines={3}>
            {t('guru.insiderBody', { days: 730 })}
          </Text>
          {p.insiderBook.map((b) => (
            <Text key={b.ticker} style={[T.meta, { fontSize: 9.5, marginTop: 2 }]} numberOfLines={1}>
              {b.ticker} · {b.lastDate} · {b.people.join(', ')}
            </Text>
          ))}
        </View>
      ) : null}

      {p.members?.length ? (
        <View style={{ marginTop: 9 }}>
          <Text style={[T.micro, { fontSize: 8.5 }]}>{t('guru.consensusTitle').toUpperCase()}</Text>
          {p.members.map((m) => (
            <Text key={m.ticker} style={[T.meta, { fontSize: 9.5, marginTop: 2 }]} numberOfLines={1}>
              {m.ticker} · {m.gurus.length}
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

      {bt?.def30 || bt?.pure ? (
        <View style={{ marginTop: 8 }}>
          <Text style={[T.micro, { fontSize: 8.5 }]}>{t('guru.backtest').toUpperCase()}</Text>
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 5 }}>
            {([['pure', bt?.pure], ['def30', bt?.def30]] as const)
              .filter(([, r]) => !!r)
              .map(([k, r]) => (
                <View key={k} style={styles.btBox}>
                  <Text style={[T.meta, { fontSize: 8.5 }]}>{k === 'pure' ? t('guru.btPure') : t('guru.btDef30')}</Text>
                  <Text style={[T.numSm, { fontSize: 13, color: C.greenBright }]}>+{r!.cagrPct.toFixed(1)}%</Text>
                  <Text style={[T.meta, { fontSize: 8.5, color: C.redBright }]}>
                    {t('guru.btMdd')} {r!.mddPct.toFixed(1)}%
                  </Text>
                  <Text style={[T.meta, { fontSize: 8.5 }]}>
                    {t('guru.btSharpe')} {r!.sharpe.toFixed(2)}
                  </Text>
                </View>
              ))}
          </View>
          {consYear ? (
            <Text style={[T.meta, { fontSize: 8.5, marginTop: 4 }]} numberOfLines={1}>
              {Object.keys(consYear)
                .slice(-12)
                .map((y) => `${y.slice(2)} ${consYear[y] > 0 ? '+' : ''}${consYear[y]}`)
                .join(' · ')}
            </Text>
          ) : null}
          <Text style={[T.meta, { fontSize: 8.5, lineHeight: 12.5, marginTop: 4, color: C.amberBright }]} numberOfLines={3}>
            {t('guru.btCaveat')}
          </Text>
        </View>
      ) : (
        <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 8, color: C.textFaint }]} numberOfLines={2}>
          {t('guru.btCaveat')}
        </Text>
      )}

      {p.caveat ? (
        <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 6, color: C.textSub }]} numberOfLines={3}>
          {pickBi(p.caveat, lang)}
        </Text>
      ) : null}
      {p.stale ? (
        <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 4, color: C.amberBright }]} numberOfLines={2}>
          {t('guru.staleBody', { date: p.reportDate ?? p.filedAt ?? '—' })}
        </Text>
      ) : null}
      {p.warnings.length ? (
        <Text style={[T.meta, { fontSize: 8.5, lineHeight: 12, marginTop: 4, color: C.textFaint }]} numberOfLines={2}>
          {p.warnings.join(' · ')}
        </Text>
      ) : null}
    </View>
  );
}

/** 비교 — 2~3명의 기준일·집중도·백테스트·겹치는 종목. */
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
    { key: 'guru.rowPositions', value: (p) => String(p.positionCount) },
    { key: 'guru.rowCoverage', value: (p) => `${p.coveragePct.toFixed(1)}%` },
    { key: 'guru.rowCagr', value: (p) => (p.bt?.def30 ? `+${p.bt.def30.cagrPct.toFixed(1)}%` : '—') },
    { key: 'guru.rowMdd', value: (p) => (p.bt?.def30 ? `${p.bt.def30.mddPct.toFixed(1)}%` : '—') },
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
          <View key={p.id} style={{ flex: 1, minWidth: 0 }}>
            <Text style={[T.meta, { fontSize: 9.5, fontWeight: '700', color: C.text }]} numberOfLines={1}>
              {pickBi(p.name, lang)}
            </Text>
            <Text style={[T.meta, { fontSize: 8, color: C.textFaint }]} numberOfLines={1}>
              {p.fund}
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
            <Text key={p.id} style={[T.numSm, { flex: 1, fontSize: 10.5, color: C.text }]} numberOfLines={1}>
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
  holdingRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 },
  btBox: {
    flex: 1,
    minWidth: 0,
    backgroundColor: C.surfaceAlt,
    borderRadius: 9,
    padding: 7,
  },
  compare: {
    marginTop: 10,
    padding: 10,
    borderRadius: S.radiusSm,
    borderWidth: 1,
    borderColor: 'rgba(56,189,248,0.35)',
    backgroundColor: C.blueBg,
  },
});
