import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import { CLONE_TOP_N, GURU_KINDS, guruTargets, pickBi } from '../data/gurus';
import { fmtMoney } from '../lib/format';
import { Btn, Card, Divider, InfoNote, Pill } from './UI';
import { Icon } from './Icon';
import { GuruAvatar } from './GuruAvatar';

const pct1 = (v: number) => `${v.toFixed(1)}%`;

/**
 * 구루 카드 — 지금 따라가는 구루(실사 사진)와 목표 비중.
 *
 * · 13F 기준일·규모·원래 비중(coverage)과 한계 고지
 * · 추종 상위 15종목의 목표 비중(총자산 대비) — 투자 비중(%)만큼만 담고 나머지는 현금
 * · 13D 공시·Form 4 가 있으면 한 줄로 알린다(자세한 목록은 라이브러리 '자세히')
 */
export function GuruCard() {
  const { state, guru, allocationPct, scan, scanning, stockValue } = useStore();
  const { t, lang } = useI18n();

  const targets = guruTargets(guru, allocationPct);
  const targetSum = targets.reduce((s, x) => s + x.weight, 0);
  const kindLabel = t(GURU_KINDS.find((k) => k.key === guru.kind)?.labelKey ?? 'guru.kind13f');

  return (
    <Card style={{ marginTop: 12 }} pad={15} tone="green">
      <View style={styles.head}>
        <Icon name="target" size={15} color={C.greenBright} />
        <Text style={[T.micro, { color: C.text, flex: 1, minWidth: 0 }]} numberOfLines={1}>
          {t('guru.title').toUpperCase()}
        </Text>
        <Pill label={kindLabel} tone="green" size="xs" />
        <Pill label={t('guru.allocPill', { pct: allocationPct })} tone="gold" size="xs" />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 9 }}>
        <GuruAvatar id={guru.id} name={guru.name} kind={guru.kind} lang={lang} size={54} ring />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[T.h2, { fontSize: 18 }]} numberOfLines={1}>
            {pickBi(guru.name, lang)}
          </Text>
          <Text style={[T.meta, { fontSize: 10.5, marginTop: 1 }]} numberOfLines={2}>
            {guru.fund} · {guru.totalValueLabel} · {t('guru.positions', { n: guru.positionCount })}
            {guru.reportDate ? ` · ${guru.reportDate}` : ''}
          </Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 8 }}>
        <Pill label={t('guru.coverage', { pct: guru.coveragePct.toFixed(1) })} tone="neutral" size="xs" />
        <Pill label={t('guru.cloneTop', { n: CLONE_TOP_N })} tone="blue" size="xs" />
        {guru.return13f ? (
          <Pill
            label={`1Y ${guru.return13f.oneYear >= 0 ? '+' : ''}${guru.return13f.oneYear.toFixed(1)}%`}
            tone={guru.return13f.oneYear >= 0 ? 'green' : 'red'}
            size="xs"
          />
        ) : null}
        {guru.stale ? <Pill label={t('guru.stale')} tone="amber" size="xs" icon="alert" /> : null}
        {guru.filings13d?.length ? <Pill label={`13D ${guru.filings13d.length}`} tone="purple" size="xs" /> : null}
        {guru.form4 ? <Pill label="Form 4" tone="neutral" size="xs" /> : null}
      </View>

      {/* 목표 비중 — 총자산 대비 */}
      <Divider style={{ marginVertical: 11 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        <Text style={[T.micro, { fontSize: 9, flex: 1 }]}>{t('guru.targets').toUpperCase()}</Text>
        <Pill label={t('guru.targetTotal', { pct: (targetSum * 100).toFixed(0) })} tone="green" size="xs" />
      </View>
      {targets.length === 0 ? (
        <Text style={[T.meta, { fontSize: 10, lineHeight: 14, marginTop: 6 }]}>{t('guru.noHoldings')}</Text>
      ) : (
        <View style={{ marginTop: 6 }}>
          {targets.map((x, i) => {
            const h = guru.holdings.find((y) => y.ticker === x.ticker);
            return (
              <View key={x.ticker} style={styles.targetRow}>
                <Text style={[T.numSm, { width: 16, fontSize: 9, color: C.textFaint }]}>{i + 1}</Text>
                <Text style={[T.bodySm, { width: 62, color: C.text, fontWeight: '700', fontSize: 11.5 }]} numberOfLines={1}>
                  {x.ticker}
                </Text>
                <Text style={[T.meta, { flex: 1, fontSize: 9 }]} numberOfLines={1}>
                  {h?.issuer ?? '—'}
                </Text>
                <Text style={[T.meta, { width: 44, textAlign: 'right', fontSize: 9 }]} numberOfLines={1}>
                  {h ? `${h.weightPct.toFixed(1)}%` : '—'}
                </Text>
                <Text style={[T.numSm, { width: 52, textAlign: 'right', fontSize: 11 }]}>{pct1(x.weight * 100)}</Text>
              </View>
            );
          })}
          <Text style={[T.meta, { fontSize: 9, marginTop: 5, color: C.textFaint }]} numberOfLines={3}>
            {t('guru.rebalanceNote')}
          </Text>
        </View>
      )}

      <View style={styles.cashBox}>
        <Icon name="lock" size={12} color={C.blueBright} />
        <Text style={[T.meta, { fontSize: 9.5, lineHeight: 14, flex: 1, color: C.textSub }]}>
          {t('guru.cashNote', { pct: 100 - allocationPct })}
        </Text>
      </View>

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

      {guru.kind !== '13F' ? (
        <View style={{ marginTop: 10 }}>
          <InfoNote icon="alert" body={pickBi(guru.note ?? { en: '', ko: '' }, lang)} tone="amber" />
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 9 }}>
        <Text style={[T.meta, { fontSize: 9, color: C.textFaint, flex: 1 }]} numberOfLines={2}>
          {t('guru.investedNow', { amount: fmtMoney(stockValue, state.currency) })}
        </Text>
        <Btn
          label={scanning ? t('engine.scanning') : t('engine.runScan')}
          variant="outline"
          small
          icon="refresh"
          onPress={() => scan(true)}
          disabled={scanning}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  targetRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2.5 },
  cashBox: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    padding: 10,
    borderRadius: S.radiusSm,
    backgroundColor: C.blueBg,
    borderWidth: 1,
    borderColor: 'rgba(56,189,248,0.35)',
  },
  warnBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: S.radiusSm,
    backgroundColor: C.amberBg,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.35)',
  },
});
