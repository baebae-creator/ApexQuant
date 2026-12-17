import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import { guruById, pickBi } from '../data/gurus';
import { fmtMoney } from '../lib/format';
import { padBottomOf, useSafeInsets } from '../lib/insets';
import { Btn, Divider, Pill } from './UI';
import { Icon } from './Icon';
import { GuruAvatar } from './GuruAvatar';

/**
 * 구루 전환 확인 창 — 2026-12-17 사용자 요구.
 *
 * '따라가기'를 누르면 새 구루에 없는 기존 보유가 매도된다. 그 사실을 모르고 누르면
 * 계좌가 조용히 바뀌므로, **매도 대상·금액을 보여 주고 '매도 동의' 체크**를 받은 뒤에만 바꾼다.
 * 동의하고 누르면 전환 + 즉시 스캔·집행(매도 → 매수)까지 이어져 홈 보유가 바로 새 북이 된다.
 * 체크하지 않으면 전환하지 않는다(체크 전에는 확인 버튼이 비활성).
 */
export function GuruSwitchModal() {
  const { pendingGuruSwitch, confirmGuruSwitch, cancelGuruSwitch, state, scanning } = useStore();
  const { t, lang } = useI18n();
  const insets = useSafeInsets();
  const [consent, setConsent] = useState(false);
  const plan = pendingGuruSwitch;

  // 창이 닫히면 동의 체크도 초기화한다(다음 전환에 남지 않게).
  React.useEffect(() => {
    if (!plan) setConsent(false);
  }, [plan]);

  if (!plan) return null;
  const from = guruById(plan.fromId);
  const to = guruById(plan.toId);
  const shown = plan.sells.slice(0, 6);
  const more = plan.sells.length - shown.length;

  return (
    <Modal transparent visible animationType="fade" onRequestClose={cancelGuruSwitch}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { paddingBottom: padBottomOf(insets.bottom) + 14 }]}>
          <View style={styles.grabber} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <View style={styles.iconWrap}>
              <Icon name="target" size={18} color={C.amberBright} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[T.h2]}>{t('guru.switchTitle')}</Text>
              <Text style={[T.meta, { marginTop: 3 }]} numberOfLines={2}>
                {t('guru.switchBody', {
                  from: pickBi(from.name, lang),
                  to: pickBi(to.name, lang),
                })}
              </Text>
            </View>
          </View>

          {/* from → to */}
          <View style={styles.flow}>
            <View style={styles.flowSide}>
              <GuruAvatar id={from.id} name={from.name} kind={from.kind} lang={lang} size={34} />
              <Text style={[T.meta, { fontSize: 10.5, marginTop: 4 }]} numberOfLines={1}>
                {pickBi(from.name, lang)}
              </Text>
            </View>
            <Icon name="chevronRight" size={16} color={C.textFaint} />
            <View style={styles.flowSide}>
              <GuruAvatar id={to.id} name={to.name} kind={to.kind} lang={lang} size={34} ring />
              <Text style={[T.meta, { fontSize: 10.5, marginTop: 4, color: C.greenBright }]} numberOfLines={1}>
                {pickBi(to.name, lang)}
              </Text>
            </View>
          </View>

          {/* 매도 대상 */}
          <View style={styles.sellHead}>
            <Text style={[T.micro, { fontSize: 9.5, flex: 1, color: C.redBright }]} numberOfLines={1}>
              {t('guru.switchSellHead', { n: plan.sells.length, amount: fmtMoney(plan.sellTotal, state.currency) })}
            </Text>
            <Pill label={`${Math.round((plan.sellTotal / Math.max(1, plan.nav)) * 100)}%`} tone="red" size="xs" />
          </View>
          <ScrollView style={{ maxHeight: 168, marginTop: 4 }} showsVerticalScrollIndicator={false} nestedScrollEnabled>
            {shown.map((s) => (
              <View key={s.ticker} style={styles.sellRow}>
                <Text style={[T.bodySm, { color: C.text, fontWeight: '700', width: 68, fontSize: 11.5 }]} numberOfLines={1}>
                  {s.ticker}
                </Text>
                <Text style={[T.meta, { flex: 1, minWidth: 0, fontSize: 9.5 }]} numberOfLines={1}>
                  {s.shares.toFixed(2)}× @ {s.price.toFixed(2)}
                </Text>
                <Text style={[T.numSm, { fontSize: 11.5, color: C.textSub, textAlign: 'right' }]} numberOfLines={1}>
                  {fmtMoney(s.value, state.currency)}
                </Text>
              </View>
            ))}
            {more > 0 ? (
              <Text style={[T.meta, { fontSize: 10, marginTop: 3 }]}>+{more}</Text>
            ) : null}
          </ScrollView>

          <Divider style={{ marginVertical: 9 }} />
          <Text style={[T.meta, { fontSize: 10, lineHeight: 15 }]} numberOfLines={2}>
            {t('guru.switchKeep', { n: plan.keepCount })}
          </Text>
          <Text style={[T.meta, { fontSize: 10, lineHeight: 15, marginTop: 2 }]} numberOfLines={2}>
            {t('guru.switchBuy', { n: plan.buyCount })}
          </Text>

          {/* 매도 동의 체크 */}
          <Pressable
            onPress={() => setConsent((v) => !v)}
            focusable={false}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: consent }}
            accessibilityLabel={t('guru.switchConsent')}
            style={[styles.consent, consent && styles.consentOn]}
          >
            <View style={[styles.checkbox, consent && styles.checkboxOn]}>
              {consent ? <Icon name="check" size={12} color={C.bg} strokeWidth={3} /> : null}
            </View>
            <Text style={[T.bodySm, { flex: 1, minWidth: 0, fontSize: 11.5, lineHeight: 16, color: consent ? C.text : C.textSub }]}>
              {t('guru.switchConsent')}
            </Text>
          </Pressable>

          <Text style={[T.meta, { fontSize: 9.5, lineHeight: 14, marginTop: 9, color: C.textFaint }]} numberOfLines={4}>
            {t('guru.switchNote')}
          </Text>

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
            <Btn label={t('common.cancel')} variant="outline" onPress={cancelGuruSwitch} style={{ flex: 1 }} />
            <Btn
              label={scanning ? t('engine.scanning') : t('guru.switchConfirm')}
              variant="green"
              onPress={() => {
                if (!consent) return;
                void confirmGuruSwitch();
              }}
              disabled={!consent || scanning}
              style={{ flex: 1.6 }}
            />
          </View>
          {!consent ? (
            <Text style={[T.meta, { fontSize: 9.5, marginTop: 7, textAlign: 'center', color: C.amberBright }]}>
              {t('guru.switchNeedConsent')}
            </Text>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(3,5,10,0.72)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: C.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  grabber: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: C.borderStrong,
    marginBottom: 12,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.amberBg,
  },
  flow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    marginTop: 13,
    marginBottom: 4,
  },
  flowSide: { alignItems: 'center', minWidth: 96, maxWidth: 132 },
  sellHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  sellRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  consent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 12,
    paddingVertical: 10,
    paddingHorizontal: 11,
    borderRadius: S.radiusSm,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.bg,
  },
  consentOn: { borderColor: C.greenLine, backgroundColor: C.greenBg },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: C.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: C.greenBright, borderColor: C.greenBright },
});
