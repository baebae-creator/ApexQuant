import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { configFor, useStore } from '../store';
import { fmtCompactUsd, fmtPct } from '../lib/format';
import { buildRecords } from '../lib/strategy';
import {
  BitcoinCyclePolicy,
  DynamicSectorLeaderTracker,
  LeadStockScorer,
} from '../engine/tripleEngine';
import { Card, Pill } from './UI';
import { Icon } from './Icon';

interface Criterion {
  key: string;
  titleKey: string;
  ruleKey: string;
  pass: boolean;
  value: string;
}

/**
 * '엄격 선정 기준 4줄' — 엔진이 실제로 쓰는 네 개의 관문을 1위 후보의 숫자로 보여 준다.
 *
 * ① 유동성·규모 : 시총 $500M↑ · 하루 거래대금 $5M↑ (엔진 하드 게이트, 코어 앵커는 예외)
 * ② 추세·자리   : 모멘텀 65↑(200일선·RS 주도) 또는 −50% 급락 + 우량성 70↑ + 해자 유지
 * ③ 현금흐름·해자: 버팀력 1.5년↑ · 해자 유지 · 매출 성장(+)
 * ④ BTC 4년 게이트: 2026 STRICT_NO_HOLD — BTC/IBIT 만 잠그고 나머지 종목은 예외
 */
export function SelectionCriteria() {
  const { state, market, btcRule } = useStore();
  const { t } = useI18n();
  const year = new Date().getFullYear();

  const view = useMemo(() => {
    if (!market) return null;
    const cfg = configFor(state);
    const records = buildRecords(market);
    const tracker = new DynamicSectorLeaderTracker(cfg);
    tracker.updateFromRecords(records);
    const scorer = new LeadStockScorer(cfg, tracker);
    const top = scorer.selectTopCandidates(records)[0];
    if (!top) return null;
    const rec = records.find((r) => r.ticker === top.ticker);
    if (!rec) return null;

    const quote = market.quotes[rec.ticker];
    const drawdown = quote && quote.peak1y > 0 ? (quote.price - quote.peak1y) / quote.peak1y : 0;
    const hardGate = scorer.passesHardGate(rec);
    const trendPass = top.growthMomentumScore >= cfg.minMomentumToEnter;
    const discountPass =
      drawdown <= cfg.crashDrawdownThreshold && top.qualityScore >= cfg.minQualityForBounce && rec.coreMoatIntact;
    const cashPass = rec.cashRunwayYears >= cfg.minCashRunwayYears && rec.coreMoatIntact && rec.revenueGrowthYoy > 0;
    const btc = new BitcoinCyclePolicy();
    const isBtc = btc.isBtc(rec.ticker, rec.assetClass);
    const btcPass = !isBtc || btcRule === 'HOLD';

    const criteria: Criterion[] = [
      {
        key: 'c1',
        titleKey: 'criteria.c1',
        ruleKey: 'criteria.c1rule',
        pass: hardGate,
        value: `${fmtCompactUsd(rec.marketCap)} · ${fmtCompactUsd(rec.avgDailyDollarVol)}`,
      },
      {
        key: 'c2',
        titleKey: 'criteria.c2',
        ruleKey: 'criteria.c2rule',
        pass: trendPass || discountPass,
        value: trendPass
          ? `RS 3M ${fmtPct(rec.relStrength3m * 100, 1)} · ${top.growthMomentumScore.toFixed(0)}`
          : `DD ${fmtPct(drawdown * 100, 0)} · Q ${top.qualityScore.toFixed(0)}`,
      },
      {
        key: 'c3',
        titleKey: 'criteria.c3',
        ruleKey: 'criteria.c3rule',
        pass: cashPass,
        value: `Rev ${fmtPct(rec.revenueGrowthYoy * 100, 0)} · ${rec.cashRunwayYears.toFixed(1)}y${
          rec.coreMoatIntact ? '' : ' · moat ✕'
        }`,
      },
      {
        key: 'c4',
        titleKey: 'criteria.c4',
        ruleKey: 'criteria.c4rule',
        pass: btcPass,
        value: `${year} ${t(`btc.${btcRule}`)}${isBtc ? '' : ` · ${t('criteria.nonBtc')}`}`,
      },
    ];

    return { ticker: rec.ticker, sector: rec.sector, criteria, passed: criteria.filter((c) => c.pass).length };
  }, [market, state, btcRule, t, year]);

  return (
    <Card style={{ marginTop: 10 }} pad={15}>
      <View style={styles.head}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1 }}>
          <Icon name="shield" size={15} color={C.greenBright} />
          <Text style={[T.micro, { fontSize: 9.5 }]} numberOfLines={1}>
            {t('criteria.title')}
          </Text>
        </View>
        {view ? (
          <Pill
            label={`${t('criteria.basis', { ticker: view.ticker })} · ${view.passed}/4`}
            tone={view.passed === 4 ? 'green' : 'amber'}
            size="xs"
          />
        ) : null}
      </View>

      {view ? (
        <View style={{ marginTop: 10 }}>
          {view.criteria.map((c, i) => (
            <View key={c.key} style={[styles.row, i > 0 && styles.rowDivider]}>
              <View style={[styles.num, { backgroundColor: c.pass ? C.greenBg : C.amberBg }]}>
                <Text style={[T.meta, { fontSize: 9.5, fontWeight: '700', color: c.pass ? C.greenBright : C.amberBright }]}>
                  {i + 1}
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[T.bodySm, { color: C.text, fontWeight: '700', fontSize: 12.5 }]} numberOfLines={1}>
                  {t(c.titleKey)}
                </Text>
                <Text style={[T.meta, { fontSize: 9.5, lineHeight: 13, marginTop: 1 }]} numberOfLines={2}>
                  {t(c.ruleKey, { year, btc: t(`btc.${btcRule}`) })}
                </Text>
                <Text
                  style={[T.meta, { fontSize: 9.5, marginTop: 3, color: c.pass ? C.greenBright : C.amberBright }]}
                  numberOfLines={1}
                >
                  {c.value}
                </Text>
              </View>
              <View style={[styles.chip, { borderColor: c.pass ? C.greenLine : 'rgba(245,158,11,0.45)' }]}>
                <Icon name={c.pass ? 'check' : 'alert'} size={10} color={c.pass ? C.greenBright : C.amberBright} strokeWidth={2.6} />
                <Text style={{ fontSize: 8.5, fontWeight: '700', color: c.pass ? C.greenBright : C.amberBright }}>
                  {c.pass ? t('criteria.pass') : t('criteria.wait')}
                </Text>
              </View>
            </View>
          ))}
        </View>
      ) : (
        <Text style={[T.bodySm, { marginTop: 8, lineHeight: 18 }]}>{t('criteria.missing')}</Text>
      )}

      <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 10, color: C.textFaint }]} numberOfLines={3}>
        {t('criteria.note')}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, paddingVertical: 9 },
  rowDivider: { borderTopWidth: 1, borderTopColor: C.border },
  num: { width: 20, height: 20, borderRadius: 6, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderWidth: 1,
    borderRadius: S.pill,
    paddingHorizontal: 6,
    paddingVertical: 3,
    marginTop: 1,
  },
});
