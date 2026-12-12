import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import {
  BOUNCE_CHOICES,
  EXECUTION_MODES,
  PRESETS,
  STOP_LOSS_ON_PCT,
  TAKE_PROFIT_CHOICES,
  presetById,
} from '../engine/presets';
import { Card, Divider, Pill, Segmented, Toggle } from './UI';
import { Icon } from './Icon';

const signed = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;

/**
 * 전략 & 규칙 — 엔진 탭 맨 위와 설정에 같이 놓는다(같은 store 값을 읽으므로 자동 동기화).
 * 프리셋을 고르면 6개 규칙이 한 번에 바뀌고, 커스텀 규칙을 하나라도 건드리면 배지가 Custom 이 된다.
 */
export function StrategyRules() {
  const { state, setTuning, applyPreset, setExecutionMode, presetId } = useStore();
  const { t } = useI18n();
  const tuning = state.tuning;
  const custom = presetId === 'custom';
  const badge = custom ? t('rules.custom') : t(presetById(presetId).nameKey);

  return (
    <Card pad={15}>
      <View style={styles.head}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1, minWidth: 0 }}>
          <Icon name="sliders" size={15} color={custom ? C.amberBright : C.greenBright} />
          <Text style={[T.h3, { fontSize: 14 }]} numberOfLines={1}>
            {t('rules.title')}
          </Text>
        </View>
        <Pill label={badge} tone={custom ? 'amber' : 'green'} size="xs" icon={custom ? undefined : 'check'} />
      </View>
      <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15, marginTop: 5 }]}>{t('rules.subtitle')}</Text>

      {/* 프리셋 3종 — 전략 포트폴리오 카드 */}
      <Text style={[T.micro, { fontSize: 9, marginTop: 12 }]}>{t('portfolio.title').toUpperCase()}</Text>
      <View style={{ gap: 7, marginTop: 8 }}>
        {PRESETS.map((p) => {
          const on = presetId === p.id;
          return (
            <Pressable
              key={p.id}
              onPress={() => applyPreset(p.id)}
              focusable={false}
              accessibilityLabel={t(p.nameKey)}
              accessibilityState={{ selected: on }}
              style={[styles.preset, on && styles.presetOn]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text
                    style={[T.bodySm, { color: on ? C.text : C.textSub, fontWeight: '700', flexShrink: 1, fontSize: 13 }]}
                    numberOfLines={1}
                  >
                    {t(p.nameKey)}
                  </Text>
                  {p.recommended ? <Pill label={t('rules.recommended')} tone="green" size="xs" /> : null}
                </View>
                {on ? <Icon name="check" size={13} color={C.greenBright} strokeWidth={2.6} /> : null}
              </View>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 8 }}>
                <Pill label={`5x Long ${Math.round(p.longMaxPct * 100)}%`} tone={on ? 'green' : 'neutral'} size="xs" />
                <Pill label={`Disc ${Math.round(p.discountPct * 100)}%`} tone="neutral" size="xs" />
                <Pill label={`Bounce ${signed(p.crashDrawdownPct)}`} tone="neutral" size="xs" />
                <Pill label={`TP ${signed(p.takeProfitPct)}`} tone="neutral" size="xs" />
                <Pill label={`SL ${p.stopLossEnabled ? signed(p.stopLossPct) : 'OFF'}`} tone="neutral" size="xs" />
                <Pill
                  label={`BTC 4Y ${p.btcCycleGate ? 'ON' : 'OFF'}`}
                  tone={p.btcCycleGate ? 'blue' : 'neutral'}
                  size="xs"
                />
              </View>
            </Pressable>
          );
        })}
      </View>

      <Divider style={{ marginVertical: 13 }} />
      <Text style={[T.micro, { fontSize: 9.5 }]}>{t('rules.customRules').toUpperCase()}</Text>

      {/* 익절 목표 */}
      <View style={styles.ruleBlock}>
        <Text style={[T.meta, { fontSize: 11.5, marginBottom: 7 }]}>{t('rules.takeProfit')}</Text>
        <Segmented
          options={TAKE_PROFIT_CHOICES.map((v) => ({ key: String(v), label: signed(v) }))}
          value={String(tuning.takeProfitPct)}
          onChange={(k) => setTuning({ takeProfitPct: Number(k) })}
          scroll
        />
      </View>

      {/* 급락 반등 진입선 */}
      <View style={styles.ruleBlock}>
        <Text style={[T.meta, { fontSize: 11.5, marginBottom: 7 }]}>{t('rules.bounceEntry')}</Text>
        <Segmented
          options={BOUNCE_CHOICES.map((v) => ({ key: String(v), label: signed(v) }))}
          value={String(tuning.crashDrawdownPct)}
          onChange={(k) => setTuning({ crashDrawdownPct: Number(k) })}
          scroll
        />
      </View>

      {/* 손절 보호 */}
      <View style={styles.toggleRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[T.meta, { fontSize: 11.5 }]}>{t('rules.stopLoss')}</Text>
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 2, color: tuning.stopLossEnabled ? C.greenBright : C.textFaint }]}>
            {tuning.stopLossEnabled ? t('rules.stopLossOn') : t('rules.stopLossOff')}
          </Text>
        </View>
        <Toggle
          value={tuning.stopLossEnabled}
          onChange={(v) => setTuning({ stopLossEnabled: v, ...(v ? { stopLossPct: STOP_LOSS_ON_PCT } : {}) })}
          label={t('rules.stopLoss')}
        />
      </View>

      {/* BTC 4년 게이트 */}
      <View style={styles.toggleRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[T.meta, { fontSize: 11.5 }]}>{t('rules.btcGate')}</Text>
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 2, lineHeight: 13.5 }]} numberOfLines={2}>
            {tuning.btcCycleGate ? t('rules.btcGateOn') : t('rules.btcGateOff')}
          </Text>
        </View>
        <Toggle value={tuning.btcCycleGate} onChange={(v) => setTuning({ btcCycleGate: v })} label={t('rules.btcGate')} />
      </View>

      {/* 실행 모드 */}
      <View style={{ marginTop: 11 }}>
        <Text style={[T.meta, { fontSize: 11.5, marginBottom: 6 }]}>{t('rules.execMode')}</Text>
        <View style={{ gap: 5 }}>
          {EXECUTION_MODES.map((m) => {
            const on = tuning.executionMode === m.id;
            return (
              <Pressable
                key={m.id}
                onPress={() => setExecutionMode(m.id)}
                focusable={false}
                accessibilityLabel={t(m.labelKey)}
                accessibilityState={{ selected: on }}
                style={[styles.execRow, on && { borderColor: C.greenLine, backgroundColor: C.greenBg }]}
              >
                <View style={[styles.radio, on && { borderColor: C.greenBright }]}>
                  {on ? <View style={styles.radioDot} /> : null}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[T.meta, { fontSize: 11.5, color: on ? C.text : C.textSub, fontWeight: '600' }]} numberOfLines={1}>
                    {t(m.labelKey)}
                  </Text>
                  <Text style={[T.meta, { fontSize: 9, lineHeight: 12.5, marginTop: 1 }]} numberOfLines={2}>
                    {t(m.noteKey)}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 10, color: C.textFaint }]}>{t('rules.note')}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  preset: {
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surfaceAlt,
    borderRadius: S.radiusSm,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  presetOn: { borderColor: C.greenLine, backgroundColor: C.greenBg },
  ruleBlock: { marginTop: 11 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 11,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
  execRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: S.radiusSm,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  radio: {
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: C.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.greenBright },
});
