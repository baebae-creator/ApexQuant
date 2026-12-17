import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import { allocationPlan, largestDrift, type AllocationKey } from '../lib/allocation';
import { fmtMoney } from '../lib/format';
import { Card } from './UI';
import { Icon } from './Icon';

const META: Record<AllocationKey, { color: string; labelKey: string; bodyKey: string }> = {
  stock: { color: C.green, labelKey: 'allocation.stock', bodyKey: 'allocation.stockBody' },
  cash: { color: C.blue, labelKey: 'allocation.cash', bodyKey: 'allocation.cashBody' },
};

/**
 * 자산 배분 게이지 — 주식(구루 클론)과 현금의 현재 비중과 목표 비중을 같은 막대에 겹쳐 보여 준다.
 * 목표 세로선보다 채워진 부분이 길면 목표 초과, 짧으면 미달이다.
 * 목표는 사용자가 고른 투자 비중(%)이고, 현금 목표는 그 나머지다(방어 슬리브 없음).
 */
export function AllocationGauge() {
  const { state, nav, stockValue, allocationPct } = useStore();
  const { t } = useI18n();
  const currency = state.currency;

  const buckets = useMemo(
    () =>
      allocationPlan({
        nav,
        stockValue,
        cashValue: state.book.cash,
        investPct: allocationPct,
      }),
    [nav, stockValue, state.book.cash, allocationPct],
  );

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
                    {b.key === 'stock' ? t(m.bodyKey, { pct: allocationPct }) : t(m.bodyKey)}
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
        {t('allocation.note')}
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
