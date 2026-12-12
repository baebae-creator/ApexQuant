import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { C, FONT, S, T } from '../theme';
import { padBottomOf, useSafeInsets } from '../lib/insets';
import { useI18n } from '../i18n';
import { PLANS, purchaseDemoPro, type PlanId } from '../lib/pro';
import { useStore } from '../store';
import { Btn, Divider, Pill } from './UI';
import { Icon } from './Icon';

const HEADLINE: Record<string, { kicker: string; titleKey: string; bodyKey: string }> = {
  general: { kicker: 'APEXQUANT PRO', titleKey: 'pro.title', bodyKey: 'pro.subtitle' },
  broker: { kicker: 'PRO · BROKER SYNC', titleKey: 'pro.title', bodyKey: 'pro.subtitle' },
  signals: { kicker: 'PRO · SIGNALS', titleKey: 'pro.title', bodyKey: 'pro.subtitle' },
};

export function ProModal() {
  const { proModal, closePro, setPro, setToast, state } = useStore();
  const { t } = useI18n();
  const insets = useSafeInsets();
  const { height: winH } = useWindowDimensions();
  const [plan, setPlan] = useState<PlanId>('yearly');
  const [busy, setBusy] = useState(false);
  const open = proModal != null;
  const head = HEADLINE[proModal ?? 'general'] ?? HEADLINE.general;
  const maxH = Math.max(300, winH - insets.top - 10);

  const buy = async () => {
    setBusy(true);
    await purchaseDemoPro();
    setBusy(false);
    setPro(true);
    setToast('pro.active');
    closePro();
  };

  return (
    <Modal transparent visible={open} animationType="fade" onRequestClose={closePro}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { marginTop: insets.top + 10, maxHeight: maxH, paddingBottom: padBottomOf(insets.bottom) },
          ]}
          nativeID="aq-pro-sheet"
        >
          <View style={styles.grabber} />
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingBottom: 3 }} showsVerticalScrollIndicator={false}>
            <View style={styles.head}>
              <Pill label={head.kicker} tone="green" size="sm" icon="crown" />
              <Text style={[T.h1, { marginTop: 12 }]}>{t(head.titleKey)}</Text>
              <Text style={[T.bodySm, { marginTop: 8, lineHeight: 20 }]}>{t(head.bodyKey)}</Text>
            </View>

            <View style={{ paddingHorizontal: S.screenX, gap: 8 }}>
              {PLANS.map((p) => {
                const on = p.id === plan;
                return (
                  <Pressable
                    key={p.id}
                    onPress={() => setPlan(p.id)}
                    focusable={false}
                    accessibilityLabel={t(p.labelKey)}
                    style={[
                      styles.plan,
                      { borderColor: on ? C.green : C.border, backgroundColor: on ? C.greenBg : C.surfaceAlt },
                    ]}
                  >
                    <View style={[styles.radio, on && { borderColor: C.green }]}>{on ? <View style={styles.radioDot} /> : null}</View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={{ fontSize: 15, fontWeight: '700', color: C.text }}>{t(p.labelKey)}</Text>
                        {p.badgeKey ? <Pill label={t(p.badgeKey)} tone="green" size="xs" /> : null}
                        {p.trialDays > 0 ? <Pill label={t('pro.trialBadge')} tone="blue" size="xs" /> : null}
                      </View>
                      <Text style={[T.meta, { marginTop: 4, fontSize: 11.5 }]} numberOfLines={1}>
                        {t('pro.f1')} · {t('pro.f3')}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[styles.price, { fontFamily: FONT.techSemi }]}>${p.priceUsd.toFixed(2)}</Text>
                      <Text style={[T.meta, { fontSize: 10.5 }]}>{t(p.perKey)}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <View style={{ paddingHorizontal: S.screenX, paddingTop: 16 }}>
              <Divider />
              {['pro.f1', 'pro.f2', 'pro.f3', 'pro.f4'].map((k) => (
                <View key={k} style={styles.feature}>
                  <View style={styles.featureDot}>
                    <Icon name="check" size={11} color={C.greenBright} strokeWidth={2.8} />
                  </View>
                  <Text style={[T.bodySm, { flex: 1, color: C.text }]}>{t(k)}</Text>
                </View>
              ))}
              <Text style={[T.meta, { fontSize: 10.5, marginTop: 12, lineHeight: 16 }]}>{t('pro.demoNote')}</Text>
            </View>
          </ScrollView>

          <View style={{ paddingHorizontal: S.screenX, paddingTop: 10, gap: 8 }}>
            <Btn
              label={busy ? t('common.loading') : state.pro ? t('pro.active') : plan === 'lifetime' ? t('pro.buy') : t('pro.purchase')}
              variant="green"
              onPress={buy}
              disabled={busy || state.pro}
              icon="crown"
            />
            <Btn label={t('pro.close')} variant="quiet" onPress={closePro} />
            <Text style={[T.meta, { fontSize: 10, textAlign: 'center', color: C.textFaint }]}>{t('pro.legal')}</Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: C.scrim, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: C.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderColor: C.borderStrong,
    paddingTop: 8,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  grabber: { width: 38, height: 4, borderRadius: 2, backgroundColor: C.surfaceHi, alignSelf: 'center', marginBottom: 8 },
  head: { paddingHorizontal: S.screenX, paddingBottom: 16 },
  plan: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderWidth: 1.2,
    borderRadius: S.radiusSm,
    padding: 13,
  },
  radio: {
    width: 19,
    height: 19,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: C.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: C.green },
  price: { fontSize: 16, color: C.text },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 6 },
  featureDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: C.greenBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
