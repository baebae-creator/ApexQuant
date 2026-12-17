import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import {
  GURU_BACKTESTS,
  GURU_CATEGORIES,
  GURU_DEFENSE_CHOICES,
  guruById,
  guruTargets,
  pickBi,
  type GuruProfile,
} from '../data/gurus';
import { fmtMoney } from '../lib/format';
import { AnnualBars } from './Charts';
import { Btn, Card, Divider, InfoNote, Pill, SectionTitle, Segmented } from './UI';
import { Icon } from './Icon';

const pct1 = (v: number) => `${v.toFixed(1)}%`;

/**
 * 구루 모드 카드 — 엔진 탭에서 GURU 모드를 고른 동안만 보인다.
 *
 * · 지금 따라가는 구루의 13F 기준일·상위 종목·원래 비중(coverage)
 * · 방어 슬리브 선택(순수 100% / 20% / 30%) — 바꾸면 목표 비중이 즉시 다시 계산된다
 * · 목표 비중 표(총자산 대비)와 클론 백테스트(순수·방어 30%) + 사후 편향 고지
 * · 다른 모드 포지션이 남아 있으면 경고한다(목표 비중이 흐트러지므로)
 */
export function GuruCard() {
  const { state, mode, guru, guruDefensePct, setGuruDefense, scan, scanning } = useStore();
  const { t, lang } = useI18n();
  if (mode !== 'GURU') return null;

  const targets = guruTargets(guru, guruDefensePct);
  const cloneTargets = targets.filter((x) => x.track === 'GURU_CLONE');
  const defenseTargets = targets.filter((x) => x.track === 'GURU_DEFENSE');
  const stockPct = Math.round(100 - guruDefensePct);
  const foreign = state.book.positions.some(
    (p) => p.track !== 'GURU_CLONE' && p.track !== 'GURU_DEFENSE',
  );
  const bt = guru.bt;
  const mix = guruDefensePct > 0 ? bt?.def30 : bt?.pure;
  const annual = mix?.annual ?? bt?.def30?.annual ?? bt?.pure?.annual;
  const spy = GURU_BACKTESTS.spy;

  return (
    <>
      <Card style={{ marginTop: 12 }} pad={15} tone="green">
        <View style={styles.head}>
          <Icon name="target" size={15} color={C.greenBright} />
          <Text style={[T.micro, { color: C.text, flex: 1, minWidth: 0 }]} numberOfLines={1}>
            {t('guru.title').toUpperCase()}
          </Text>
          <Pill
            label={t(GURU_CATEGORIES.find((c) => c.key === guru.category)?.labelKey ?? 'guru.catAll')}
            tone="green"
            size="xs"
          />
          <Pill label={t('guru.pill')} tone="blue" size="xs" />
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[T.h2, { fontSize: 18 }]} numberOfLines={1}>
              {pickBi(guru.name, lang)}
            </Text>
            <Text style={[T.meta, { fontSize: 11, marginTop: 1 }]} numberOfLines={1}>
              {guru.fund}
              {guru.reportDate ? ` · ${t('guru.asOf', { date: guru.reportDate })}` : ''}
            </Text>
          </View>
          <Btn
            label={scanning ? t('engine.scanning') : t('engine.runScan')}
            variant="outline"
            small
            icon="refresh"
            onPress={() => scan(true)}
            disabled={scanning}
          />
        </View>

        <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15, marginTop: 7 }]}>{pickBi(guru.style, lang)}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 8 }}>
          <Pill label={t('guru.positions', { n: guru.positionCount })} tone="neutral" size="xs" />
          <Pill label={t('guru.coverage', { pct: guru.coveragePct.toFixed(1) })} tone="neutral" size="xs" />
          {guru.stale ? <Pill label={t('guru.stale')} tone="amber" size="xs" icon="alert" /> : null}
          {guru.event13D ? <Pill label="13D" tone="purple" size="xs" /> : null}
        </View>

        {/* 방어 슬리브 */}
        <View style={{ marginTop: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Icon name="shield" size={13} color={C.gold} />
            <Text style={[T.micro, { fontSize: 9, flex: 1 }]}>{t('guru.defense').toUpperCase()}</Text>
            <Pill label={`${stockPct} : ${guruDefensePct}`} tone="gold" size="xs" />
          </View>
          <View style={{ marginTop: 7 }}>
            <Segmented
              options={GURU_DEFENSE_CHOICES.map((v) => ({
                key: String(v),
                label: v === 0 ? t('guru.defense0') : v === 20 ? t('guru.defense20') : t('guru.defense30'),
              }))}
              value={String(guruDefensePct)}
              onChange={(k) => setGuruDefense(Number(k))}
              scroll
            />
          </View>
          <Text style={[T.meta, { fontSize: 10, lineHeight: 14, marginTop: 6 }]}>
            {t('guru.defenseBody', { a: stockPct, b: guruDefensePct })}
          </Text>
        </View>

        {/* 목표 비중 */}
        <Divider style={{ marginVertical: 11 }} />
        <Text style={[T.micro, { fontSize: 9 }]}>{t('guru.targets').toUpperCase()}</Text>
        {cloneTargets.length === 0 && defenseTargets.length === 0 ? (
          <Text style={[T.meta, { fontSize: 10, lineHeight: 14, marginTop: 6 }]}>{t('guru.noHoldings')}</Text>
        ) : (
          <View style={{ marginTop: 6 }}>
            {targets.map((x) => (
              <View key={`${x.track}-${x.ticker}`} style={styles.targetRow}>
                <Text style={[T.bodySm, { width: 56, color: C.text, fontWeight: '700', fontSize: 11.5 }]} numberOfLines={1}>
                  {x.ticker}
                </Text>
                <Text style={[T.meta, { flex: 1, fontSize: 9.5 }]} numberOfLines={1}>
                  {x.track === 'GURU_DEFENSE' ? t('track.guruDefense') : t('track.guruClone')}
                </Text>
                <Text style={[T.numSm, { fontSize: 11.5, color: C.textSub }]}>{pct1(x.weight * 100)}</Text>
              </View>
            ))}
            <Text style={[T.meta, { fontSize: 9, marginTop: 5, color: C.textFaint }]} numberOfLines={2}>
              {t('guru.rebalanceNote')}
            </Text>
          </View>
        )}

        {/* 사후 편향 고지 — 이 문장을 지우거나 약하게 바꾸지 않는다 */}
        <View style={styles.warnBox}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name="info" size={12} color={C.amberBright} />
            <Text style={[T.micro, { fontSize: 8.5, flex: 1, color: C.amberBright }]} numberOfLines={1}>
              {t('guru.lookaheadPill').toUpperCase()}
            </Text>
          </View>
          <Text style={[T.meta, { fontSize: 9.5, lineHeight: 14, marginTop: 5, color: C.textSub }]}>
            {t('guru.btCaveat')}
          </Text>
          {guru.stale ? (
            <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 4, color: C.amberBright }]} numberOfLines={2}>
              {t('guru.staleBody', { date: guru.reportDate ?? guru.filedAt ?? '—' })}
            </Text>
          ) : null}
        </View>

        {foreign ? (
          <View style={{ marginTop: 10 }}>
            <InfoNote icon="alert" body={t('guru.cleanBook')} tone="amber" />
          </View>
        ) : null}
      </Card>

      {/* 클론 백테스트 — 규칙의 성격을 보는 참고값 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('guru.backtest').toUpperCase()} />
        <Card pad={15}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="flask" size={15} color={C.greenBright} />
            <Text style={[T.bodySm, { fontSize: 11.5, lineHeight: 16, color: C.text, fontWeight: '700', flex: 1 }]} numberOfLines={2}>
              {pickBi(guru.name, lang)} · {pickBi(guru.tags, lang)}
            </Text>
            <Pill label={t('guru.lookaheadPill')} tone="amber" size="xs" />
          </View>

          {bt?.pure || bt?.def30 ? (
            <>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 11 }}>
                {([['pure', bt?.pure], ['def30', bt?.def30]] as const)
                  .filter(([, r]) => !!r)
                  .map(([k, r]) => (
                    <View key={k} style={styles.btBox}>
                      <Text style={[T.meta, { fontSize: 9.5 }]}>{k === 'pure' ? t('guru.btPure') : t('guru.btDef30')}</Text>
                      <Text style={[T.num, { marginTop: 3, color: C.greenBright, fontSize: 20 }]} numberOfLines={1}>
                        +{r!.cagrPct.toFixed(2)}%
                      </Text>
                      <Text style={[T.meta, { fontSize: 9, marginTop: 1 }]}>{t('guru.btCagr')}</Text>
                      <Text style={[T.meta, { fontSize: 9.5, marginTop: 6, color: C.redBright }]} numberOfLines={1}>
                        {t('guru.btMdd')} {r!.mddPct.toFixed(2)}%
                      </Text>
                      <Text style={[T.meta, { fontSize: 9, marginTop: 2 }]} numberOfLines={1}>
                        {t('guru.btSharpe')} {r!.sharpe.toFixed(2)}
                      </Text>
                    </View>
                  ))}
              </View>
              {mix ? (
                <Text style={[T.meta, { fontSize: 9, marginTop: 6, color: C.textFaint }]} numberOfLines={2}>
                  {t('guru.btNote', {
                    start: GURU_BACKTESTS.start,
                    end: GURU_BACKTESTS.end,
                    final: fmtMoney(mix.finalUsd, state.currency),
                  })}
                </Text>
              ) : null}
              {spy ? (
                <Text style={[T.meta, { fontSize: 9, marginTop: 3, color: C.textFaint }]} numberOfLines={1}>
                  {t('guru.btSpy', { cagr: spy.cagrPct.toFixed(2), mdd: spy.mddPct.toFixed(2) })}
                </Text>
              ) : null}
              {annual ? (
                <View style={{ marginTop: 12 }}>
                  <Text style={[T.micro, { fontSize: 9, marginBottom: 6 }]}>{t('guru.annual').toUpperCase()}</Text>
                  <AnnualBars data={Object.entries(annual).map(([year, pct]) => ({ year: Number(year), pct }))} />
                </View>
              ) : null}
            </>
          ) : (
            <Text style={[T.meta, { fontSize: 10, lineHeight: 15, marginTop: 10 }]}>{t('guru.noHoldings')}</Text>
          )}

          {guru.history ? (
            <>
              <Divider style={{ marginVertical: 11 }} />
              <Text style={[T.meta, { fontSize: 10, lineHeight: 15 }]} numberOfLines={3}>
                {t('guru.history')} · {guru.history.cagrPct.toFixed(1)}% (
                {t('guru.historyBasis', { period: guru.history.period, basis: pickBi(guru.history.basis, lang) })})
              </Text>
            </>
          ) : null}
          {guru.caveat ? (
            <Text style={[T.meta, { fontSize: 9.5, lineHeight: 14, marginTop: 7, color: C.textSub }]} numberOfLines={4}>
              {pickBi(guru.caveat, lang)}
            </Text>
          ) : null}
          <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 8, color: C.amberBright }]} numberOfLines={4}>
            {t('guru.btCaveat')}
          </Text>
          <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 4, color: C.textFaint }]} numberOfLines={2}>
            {t('engine.disclaimerBacktest')}
          </Text>
        </Card>
      </View>

      {/* 인사이더 모드 — 누가 언제 샀는지 */}
      {guru.insiderBook?.length ? <InsiderList profile={guru} /> : null}
      {/* 컨센서스 모드 — 누구와 겹치는지 */}
      {guru.members?.length ? <ConsensusList profile={guru} /> : null}
    </>
  );
}

function InsiderList({ profile }: { profile: GuruProfile }) {
  const { t } = useI18n();
  return (
    <View style={{ marginTop: 18 }}>
      <SectionTitle label={t('guru.insiderTitle').toUpperCase()} />
      <Card pad={14}>
        <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15 }]}>{t('guru.insiderBody', { days: 730 })}</Text>
        <View style={{ marginTop: 9, gap: 6 }}>
          {(profile.insiderBook ?? []).map((b) => (
            <View key={b.ticker} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[T.bodySm, { width: 56, color: C.text, fontWeight: '700', fontSize: 12 }]}>{b.ticker}</Text>
              <Text style={[T.meta, { flex: 1, fontSize: 10 }]} numberOfLines={1}>
                {b.people.join(', ')}
              </Text>
              <Text style={[T.meta, { fontSize: 10 }]}>{b.lastDate}</Text>
            </View>
          ))}
        </View>
      </Card>
    </View>
  );
}

function ConsensusList({ profile }: { profile: GuruProfile }) {
  const { t, lang } = useI18n();
  return (
    <View style={{ marginTop: 18 }}>
      <SectionTitle label={t('guru.consensusTitle').toUpperCase()} />
      <Card pad={14}>
        <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15 }]}>
          {t('guru.consensusBody', { n: profile.members?.[0]?.gurus.length ?? 0 })}
        </Text>
        <View style={{ marginTop: 9, gap: 6 }}>
          {(profile.members ?? []).map((m) => (
            <View key={m.ticker} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[T.bodySm, { width: 56, color: C.text, fontWeight: '700', fontSize: 12 }]}>{m.ticker}</Text>
              <Text style={[T.meta, { flex: 1, fontSize: 10 }]} numberOfLines={1}>
                {m.gurus.map((id) => guruName(id, lang)).join(' · ')}
              </Text>
              <Pill label={`${m.gurus.length}`} tone="green" size="xs" />
            </View>
          ))}
        </View>
      </Card>
    </View>
  );
}

function guruName(id: string, lang: string): string {
  return pickBi(guruById(id).name, lang);
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  targetRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2.5 },
  btBox: {
    flex: 1,
    minWidth: 0,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: S.radiusSm,
    padding: 10,
  },
  warnBox: {
    marginTop: 11,
    padding: 10,
    borderRadius: S.radiusSm,
    backgroundColor: C.amberBg,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.35)',
  },
});
