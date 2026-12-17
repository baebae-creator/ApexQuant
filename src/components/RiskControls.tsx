import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import {
  MDD_CHOICES,
  STOP_COOLDOWN_DAYS,
  STOP_LOSS_CHOICES,
  STOP_LOSS_MAX,
  STOP_LOSS_MIN,
  activeCooldowns,
  type RiskSettings,
} from '../lib/strategy';
import { Card, Divider, Pill, Toggle } from './UI';
import { Icon } from './Icon';

/**
 * 리스크 가드 — 2026-12-17 사용자 요구('손절·계좌 MDD 낙폭 제한').
 *
 * ① 개별 종목 손절선 — 평단 대비 이 % 아래로 내려오면 그 종목만 판다(기본 −15%).
 *    판 종목은 30일 동안 다시 사지 않는다(바로 되사면 손절이 무의미하다).
 * ② 계좌 MDD 서킷브레이커 — 고점 대비 이 % 빠지면 신규 매수를 멈춘다(기본 −20%).
 *    매도·손절은 계속 돈다. 끄거나 %를 바꿀 수 있고, 다음 스캔부터 적용된다.
 */
export function RiskControls({ compact = false }: { compact?: boolean }) {
  const { risk, setRisk, riskStatus, state } = useStore();
  const { t } = useI18n();
  const dd = riskStatus.drawdownPct;
  const breached = riskStatus.breached;
  const cooldowns = activeCooldowns(state.book.stoppedOut);

  const patch = (next: Partial<RiskSettings>) => setRisk({ ...risk, ...next } as RiskSettings);

  return (
    <Card style={{ marginTop: 10 }} pad={15} tone={breached ? 'red' : undefined}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        <Icon name="shield" size={14} color={breached ? C.redBright : C.greenBright} />
        <Text style={[T.h3, { fontSize: 13.5, flex: 1, minWidth: 0 }]} numberOfLines={1}>
          {t('risk.title')}
        </Text>
        <Pill
          label={t('risk.drawdown', { pct: dd.toFixed(1) })}
          tone={breached ? 'red' : dd <= -10 ? 'amber' : 'neutral'}
          size="xs"
        />
      </View>

      {/* ① 개별 종목 손절선 */}
      <View style={styles.block}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[T.bodySm, { fontWeight: '700', fontSize: 12, color: C.text }]} numberOfLines={1}>
              {t('risk.stopLoss')}
            </Text>
            <Text style={[T.meta, { fontSize: 9.5, lineHeight: 13.5, marginTop: 2 }]} numberOfLines={compact ? 2 : 3}>
              {t('risk.stopLossNote', { pct: risk.stopLoss.pct, days: STOP_COOLDOWN_DAYS })}
            </Text>
          </View>
          <Toggle
            value={risk.stopLoss.enabled}
            onChange={(v) => patch({ stopLoss: { ...risk.stopLoss, enabled: v } })}
            label={t('risk.stopLoss')}
          />
        </View>
        <View style={styles.chips}>
          {STOP_LOSS_CHOICES.map((pct) => (
            <Chip
              key={`sl-${pct}`}
              label={`−${pct}%`}
              on={risk.stopLoss.enabled && risk.stopLoss.pct === pct}
              dim={!risk.stopLoss.enabled}
              onPress={() => patch({ stopLoss: { enabled: true, pct } })}
            />
          ))}
        </View>
      </View>

      <Divider style={{ marginVertical: 10 }} />

      {/* ② 계좌 MDD 서킷브레이커 */}
      <View style={styles.block}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[T.bodySm, { fontWeight: '700', fontSize: 12, color: C.text }]} numberOfLines={1}>
              {t('risk.mdd')}
            </Text>
            <Text style={[T.meta, { fontSize: 9.5, lineHeight: 13.5, marginTop: 2 }]} numberOfLines={compact ? 2 : 3}>
              {t('risk.mddNote', { pct: risk.mdd.pct })}
            </Text>
          </View>
          <Toggle
            value={risk.mdd.enabled}
            onChange={(v) => patch({ mdd: { ...risk.mdd, enabled: v } })}
            label={t('risk.mdd')}
          />
        </View>
        <View style={styles.chips}>
          {MDD_CHOICES.map((pct) => (
            <Chip
              key={`mdd-${pct}`}
              label={`−${pct}%`}
              on={risk.mdd.enabled && risk.mdd.pct === pct}
              dim={!risk.mdd.enabled}
              onPress={() => patch({ mdd: { enabled: true, pct } })}
            />
          ))}
        </View>
        {breached ? (
          <View style={styles.breach}>
            <Icon name="alert" size={12} color={C.redBright} />
            <Text style={[T.meta, { fontSize: 10, lineHeight: 14, color: C.redBright, flex: 1 }]} numberOfLines={2}>
              {t('risk.breached', { pct: risk.mdd.pct })}
            </Text>
          </View>
        ) : null}
        {cooldowns.length ? (
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 6, color: C.amberBright }]} numberOfLines={2}>
            {t('risk.cooldown', { n: cooldowns.length, names: cooldowns.slice(0, 4).map((c) => c.ticker).join(', ') })}
          </Text>
        ) : null}
      </View>

      <Text style={[T.meta, { fontSize: 9, lineHeight: 12.5, marginTop: 9, color: C.textFaint }]} numberOfLines={2}>
        {t('risk.note', { min: STOP_LOSS_MIN, max: STOP_LOSS_MAX })}
      </Text>
    </Card>
  );
}

function Chip({ label, on, onPress, dim }: { label: string; on: boolean; onPress: () => void; dim?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      focusable={false}
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      style={[styles.chip, on && styles.chipOn, dim && { opacity: 0.45 }]}
    >
      <Text style={{ fontSize: 10, fontWeight: '700', color: on ? C.greenBright : C.textSub }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  block: { marginTop: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 8 },
  chip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: S.pill,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surfaceAlt,
  },
  chipOn: { borderColor: C.greenLine, backgroundColor: C.greenBg },
  breach: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: S.radiusSm,
    borderWidth: 1,
    borderColor: 'rgba(248,113,113,0.35)',
    backgroundColor: C.redBg,
  },
});
