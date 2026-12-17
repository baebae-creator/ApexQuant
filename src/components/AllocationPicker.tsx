import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import {
  GURU_ALLOCATION_CHOICES,
  GURU_ALLOCATION_MAX,
  GURU_ALLOCATION_MIN,
} from '../data/gurus';
import { fmtMoney } from '../lib/format';
import { Card, Pill } from './UI';
import { Icon } from './Icon';

/**
 * 투자 비중 선택 — 내 전체 자금 중 몇 %를 이 구루 전략에 넣을지(2026-12-17 사용자 지시).
 *
 * · 25 / 50 / 75 / 100% 칩 + 5%p 단위 −/+ 로 직접 조절.
 * · 나머지는 SGOV·GLD 같은 상품을 사지 않고 **순수 현금(USD)** 으로 둔다.
 * · 비중을 낮추면 다음 스캔에서 초과분을 팔아 현금이 되고, 높이면 현금으로 더 산다.
 */
export function AllocationPicker({ compact = false }: { compact?: boolean }) {
  const { nav, allocationPct, targetInvestUsd, setAllocation, state } = useStore();
  const { t } = useI18n();
  const cashUsd = Math.max(0, nav - targetInvestUsd);
  const step = (delta: number) => setAllocation(allocationPct + delta);

  return (
    <Card style={{ marginTop: 10 }} pad={compact ? 13 : 15}>
      <View style={styles.head}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1, minWidth: 0 }}>
          <Icon name="sliders" size={14} color={C.greenBright} />
          <Text style={[T.micro, { flexShrink: 1 }]} numberOfLines={1}>
            {t('alloc.title').toUpperCase()}
          </Text>
        </View>
        <Pill label={`${allocationPct}%`} tone={allocationPct >= 100 ? 'green' : 'blue'} size="xs" />
      </View>

      <Text style={[T.meta, { fontSize: 10, lineHeight: 14, marginTop: 5 }]} numberOfLines={2}>
        {t('alloc.body')}
      </Text>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }}>
        {GURU_ALLOCATION_CHOICES.map((v) => {
          const on = allocationPct === v;
          return (
            <Pressable
              key={v}
              onPress={() => setAllocation(v)}
              focusable={false}
              accessibilityLabel={`${v}%`}
              accessibilityState={{ selected: on }}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[styles.chipText, on && { color: C.greenBright }]}>{v}%</Text>
            </Pressable>
          );
        })}
      </View>

      {/* 직접 조절 — 5%p 단위 */}
      <View style={styles.stepperRow}>
        <Pressable
          onPress={() => step(-5)}
          disabled={allocationPct <= GURU_ALLOCATION_MIN}
          focusable={false}
          accessibilityLabel={t('alloc.minus')}
          style={[styles.stepper, allocationPct <= GURU_ALLOCATION_MIN && { opacity: 0.4 }]}
        >
          <Icon name="minus" size={14} color={C.text} />
        </Pressable>
        <View style={styles.stepperTrack}>
          <View style={{ width: `${allocationPct}%`, height: 6, borderRadius: 3, backgroundColor: C.green }} />
          <View style={[styles.stepperTick, { left: `${allocationPct}%` }]} />
        </View>
        <Text style={[T.numSm, { width: 46, textAlign: 'center', fontSize: 14 }]} numberOfLines={1}>
          {allocationPct}%
        </Text>
        <Pressable
          onPress={() => step(5)}
          disabled={allocationPct >= GURU_ALLOCATION_MAX}
          focusable={false}
          accessibilityLabel={t('alloc.plus')}
          style={[styles.stepper, allocationPct >= GURU_ALLOCATION_MAX && { opacity: 0.4 }]}
        >
          <Icon name="plus" size={14} color={C.text} />
        </Pressable>
      </View>

      <View style={styles.split}>
        <View style={styles.splitBox}>
          <Text style={[T.micro, { fontSize: 8.5, color: C.greenBright }]} numberOfLines={1}>
            {t('alloc.invested').toUpperCase()}
          </Text>
          <Text style={[T.numSm, { marginTop: 3, fontSize: 14 }]} numberOfLines={1}>
            {fmtMoney(targetInvestUsd, state.currency)}
          </Text>
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 1 }]} numberOfLines={1}>
            {t('alloc.investedBody', { pct: allocationPct })}
          </Text>
        </View>
        <View style={styles.splitBox}>
          <Text style={[T.micro, { fontSize: 8.5, color: C.blueBright }]} numberOfLines={1}>
            {t('alloc.cash').toUpperCase()}
          </Text>
          <Text style={[T.numSm, { marginTop: 3, fontSize: 14 }]} numberOfLines={1}>
            {fmtMoney(cashUsd, state.currency)}
          </Text>
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 1 }]} numberOfLines={1}>
            {t('alloc.cashBody', { pct: 100 - allocationPct })}
          </Text>
        </View>
      </View>

      <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 9, color: C.textFaint }]} numberOfLines={3}>
        {t('alloc.note')}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: S.pill,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surfaceAlt,
  },
  chipOn: { borderColor: C.greenLine, backgroundColor: C.greenBg },
  chipText: { fontSize: 11.5, fontWeight: '700', color: C.textSub },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 9 },
  stepperTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: C.surfaceAlt,
    overflow: 'visible',
    justifyContent: 'center',
  },
  stepperTick: {
    position: 'absolute',
    top: -3,
    width: 2,
    height: 12,
    borderRadius: 1,
    backgroundColor: 'rgba(245,247,250,0.7)',
  },
  stepper: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: C.borderStrong,
    backgroundColor: C.surfaceHi,
  },
  split: { flexDirection: 'row', gap: 8, marginTop: 11 },
  splitBox: {
    flex: 1,
    minWidth: 0,
    backgroundColor: C.surfaceAlt,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: S.radiusSm,
    padding: 10,
  },
});
