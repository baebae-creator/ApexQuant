import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import { allocationPlan, largestDrift, type AllocationKey } from '../lib/allocation';
import { fmtMoney } from '../lib/format';
import { TF_CLONE_PCT, TF_DEFENSE_ALLOC, TF_STANDBY_TICKER } from '../data/thirteenF';
import { Card } from './UI';
import { Icon } from './Icon';

const META: Record<AllocationKey, { color: string; labelKey: string; bodyKey: string }> = {
  stock: { color: C.green, labelKey: 'allocation.stock', bodyKey: 'allocation.stockBody' },
  gold: { color: C.gold, labelKey: 'allocation.gold', bodyKey: 'allocation.goldBody' },
  cash: { color: C.blue, labelKey: 'allocation.cash', bodyKey: 'allocation.cashBody' },
};

/**
 * 자산 배분 게이지 — 주식 / 금 / 현금·MMF 의 현재 비중과 목표 비중을 같은 막대에 겹쳐 보여 준다.
 * 목표 틱(세로선)보다 채워진 부분이 길면 목표 초과, 짧으면 미달이다.
 */
export function AllocationGauge() {
  const { state, nav, allocation, waterfall, prices } = useStore();
  const { t } = useI18n();
  const currency = state.currency;
  const ratePct = (state.tuning.mmfRate * 100).toFixed(1);

  const buckets = useMemo(() => {
    // 구루 모드 — 주식 (100 − 방어%) · 금 (방어% × 20%) · 대기(SGOV+현금)가 목표다.
    if (state.tuning.mode === 'GURU') {
      const valueOf = (filter: (track: string, ticker: string) => boolean) =>
        state.book.positions
          .filter((p) => filter(p.track, p.ticker))
          .reduce((s, p) => s + p.shares * (prices[p.ticker] ?? p.entryPrice), 0);
      const def = state.tuning.guruDefensePct;
      return allocationPlan({
        nav,
        stockValue: valueOf((track) => track === 'GURU_CLONE'),
        goldValue: valueOf((track, ticker) => track === 'GURU_DEFENSE' && ticker === 'GLD'),
        cashValue:
          state.book.cash + valueOf((track, ticker) => track === 'GURU_DEFENSE' && ticker === 'SGOV'),
        longMaxPct: state.tuning.longMaxPct,
        stockTargetPct: 100 - def,
        goldTargetPct: def * 0.2,
      });
    }
    // '13F 클론 + 방어·급락' 모드 — 주식 70% · 금 6% · 대기(SGOV+현금) 24%가 목표다.
    if (state.tuning.mode === 'THIRTEEN_F') {
      const valueOf = (filter: (track: string, ticker: string) => boolean) =>
        state.book.positions
          .filter((p) => filter(p.track, p.ticker))
          .reduce((s, p) => s + p.shares * (prices[p.ticker] ?? p.entryPrice), 0);
      const stockValue = valueOf((track) => track === 'TF_CLONE' || track === 'TF_DIP');
      const goldValue = valueOf((_track, ticker) => ticker === 'GLD');
      const standby = valueOf((_track, ticker) => ticker === TF_STANDBY_TICKER);
      return allocationPlan({
        nav,
        stockValue,
        goldValue,
        cashValue: state.book.cash + standby,
        longMaxPct: state.tuning.longMaxPct,
        stockTargetPct: TF_CLONE_PCT,
        goldTargetPct: TF_DEFENSE_ALLOC.GLD,
      });
    }
    const stockValue = allocation
      .filter((a) => a.track !== 'DEFENSE_PARKING')
      .reduce((s, a) => s + a.value, 0);
    return allocationPlan({
      nav,
      stockValue,
      goldValue: waterfall.gold,
      cashValue: waterfall.cash,
      longMaxPct: state.tuning.longMaxPct,
    });
  }, [
    allocation,
    nav,
    waterfall,
    prices,
    state.book.positions,
    state.book.cash,
    state.tuning.longMaxPct,
    state.tuning.mode,
    state.tuning.guruDefensePct,
  ]);

  const drift = largestDrift(buckets, 1);
  const driftLabel = drift
    ? `${t(META[drift.key].labelKey)} ${drift.driftPct > 0 ? '+' : ''}${drift.driftPct.toFixed(1)}pt`
    : null;

  return (
    <Card style={{ marginTop: 10 }} pad={15}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <Icon name="layers" size={14} color={C.blueBright} />
          <Text style={[T.micro]} numberOfLines={1}>
            {t('allocation.title')}
          </Text>
        </View>
        <Text style={[T.meta, { fontSize: 10.5 }]} numberOfLines={1}>
          {t('common.total')} {fmtMoney(nav, currency)}
        </Text>
      </View>

      <View style={{ marginTop: 12, gap: 12 }}>
        {buckets.map((b) => {
          const m = META[b.key];
          const barPct = Math.max(0, Math.min(100, b.currentPct));
          const tickPct = Math.max(0, Math.min(100, b.targetPct));
          return (
            <View key={b.key}>
              <View style={styles.row}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                  <View style={[styles.dot, { backgroundColor: m.color }]} />
                  <Text style={[T.bodySm, { color: C.text, fontWeight: '700' }]} numberOfLines={1}>
                    {t(m.labelKey)}
                  </Text>
                  <Text style={[T.meta, { fontSize: 9.5, color: C.textFaint }]} numberOfLines={1}>
                    {t(m.bodyKey, { rate: ratePct })}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 }}>
                  <Text style={[T.numSm, { fontSize: 14 }]} numberOfLines={1}>
                    {b.currentPct.toFixed(1)}%
                  </Text>
                </View>
              </View>

              <View style={styles.trackRow}>
                <View style={styles.track}>
                  <View style={{ width: `${barPct}%`, height: 7, borderRadius: 4, backgroundColor: m.color }} />
                  <View style={[styles.tick, { left: `${tickPct}%` }]} />
                </View>
              </View>

              <View style={styles.foot}>
                <Text style={[T.meta, { fontSize: 9.5, color: C.textFaint }]} numberOfLines={1}>
                  {t('allocation.target', { n: b.targetPct })}
                </Text>
                <Text
                  style={[T.meta, { fontSize: 9.5, color: Math.abs(b.driftPct) >= 1 ? C.amberBright : C.textFaint }]}
                  numberOfLines={1}
                >
                  {b.driftPct > 0 ? '+' : ''}
                  {b.driftPct.toFixed(1)}pt
                </Text>
              </View>
            </View>
          );
        })}
      </View>

      <Text style={[T.meta, { fontSize: 9.5, lineHeight: 14, marginTop: 11, color: C.textFaint }]} numberOfLines={3}>
        {driftLabel ? `${driftLabel} · ` : ''}
        {t('allocation.note', { rate: ratePct })}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  dot: { width: 7, height: 7, borderRadius: 2 },
  trackRow: { marginTop: 6 },
  track: {
    height: 7,
    borderRadius: 4,
    backgroundColor: C.surfaceAlt,
    overflow: 'visible',
  },
  tick: {
    position: 'absolute',
    top: -3,
    width: 2,
    height: 13,
    borderRadius: 1,
    backgroundColor: 'rgba(245,247,250,0.55)',
  },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 5 },
});
