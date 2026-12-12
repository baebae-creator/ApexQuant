import React, { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { C, FONT, S, T } from '../theme';
import { padBottomOf, padTopOf, useSafeInsets } from '../lib/insets';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import { Btn, Pill, Segmented } from './UI';
import { Icon } from './Icon';

const STEPS = [
  { t: 'onboarding.t1', b: 'onboarding.b1', icon: 'shield' as const },
  { t: 'onboarding.t2', b: 'onboarding.b2', icon: 'lock' as const },
  { t: 'onboarding.t3', b: 'onboarding.b3', icon: 'pulse' as const },
];

export function Onboarding() {
  const { state, setLang, acceptRisk } = useStore();
  const { t } = useI18n();
  const insets = useSafeInsets();
  const [step, setStep] = useState(0);
  const [accepted, setAccepted] = useState(state.riskAccepted);
  const last = step === STEPS.length - 1;

  return (
    <View style={styles.page}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: padTopOf(insets.top) + 18, paddingBottom: padBottomOf(insets.bottom) + 18 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.brandRow}>
          <Text style={styles.wordmark}>AQ<Text style={{ color: C.green }}>.</Text></Text>
          <Pill label="SELF-DIRECTED" tone="outline" size="xs" />
        </View>

        {step === 0 ? (
          <View style={{ marginTop: 38 }}>
            <Text style={[T.micro, { color: C.blue }]}>APEXQUANT · SETUP</Text>
            <Text style={[T.h1, { marginTop: 10 }]}>{t('onboarding.langTitle')}</Text>
            <Text style={[T.bodySm, { marginTop: 8, lineHeight: 20 }]}>{t('onboarding.langBody')}</Text>
            <View style={{ marginTop: 18 }}>
              <Segmented
                options={[
                  { key: 'en', label: 'English' },
                  { key: 'ko', label: '한국어' },
                ]}
                value={state.lang}
                onChange={(v) => setLang(v as 'en' | 'ko')}
                scroll
              />
            </View>
          </View>
        ) : null}

        <View style={[styles.hero, step === 0 && { marginTop: 34 }]}>
          <View style={styles.iconCircle}>
            <Icon name={STEPS[step].icon} size={30} color={C.greenBright} strokeWidth={1.8} />
          </View>
          <Text style={[T.h1, { marginTop: 18, textAlign: 'center' }]}>{t(STEPS[step].t)}</Text>
          <Text style={[T.bodySm, { marginTop: 12, textAlign: 'center', lineHeight: 22, fontSize: 13.5 }]}>
            {t(STEPS[step].b)}
          </Text>
        </View>

        {last ? (
          <Pressable
            onPress={() => setAccepted(!accepted)}
            focusable={false}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: accepted }}
            style={styles.checkRow}
          >
            <View style={[styles.checkbox, accepted && { backgroundColor: C.green, borderColor: C.green }]}>
              {accepted ? <Icon name="check" size={13} color="#04140D" strokeWidth={3} /> : null}
            </View>
            <Text style={[T.bodySm, { flex: 1, color: accepted ? C.text : C.textSub }]}>{t('onboarding.accept')}</Text>
          </Pressable>
        ) : null}

        <View style={styles.footer}>
          <View style={styles.dots}>
            {STEPS.map((_, i) => (
              <View key={i} style={[styles.dot, i === step && { backgroundColor: C.green, width: 18 }]} />
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
            {step > 0 ? (
              <Btn label={t('common.cancel')} variant="outline" onPress={() => setStep(step - 1)} style={{ flex: 1 }} />
            ) : null}
            <Btn
              label={last ? t('onboarding.start') : t('common.continue')}
              variant="green"
              onPress={() => {
                if (!last) setStep(step + 1);
                else if (!accepted) {
                  // 체크 전에는 시작하지 않는다 — 버튼 라벨로 안내한다.
                  setStep(step);
                } else acceptRisk();
              }}
              disabled={last && !accepted}
              style={{ flex: 1.4 }}
              iconRight={last ? 'chevronRight' : undefined}
            />
          </View>
          {last && !accepted ? (
            <Text style={[T.meta, { textAlign: 'center', marginTop: 10, color: C.amberBright }]}>
              {t('onboarding.needAccept')}
            </Text>
          ) : null}
          <Text style={styles.legal}>{t('disclaimer.short')}</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  content: {
    flexGrow: 1,
    paddingHorizontal: S.screenX + 6,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wordmark: {
    fontFamily: FONT.tech,
    fontSize: 26,
    letterSpacing: -0.5,
    color: C.text,
    ...(Platform.OS === 'web' ? {} : {}),
  },
  hero: { alignItems: 'center', marginTop: 30, flex: 1, justifyContent: 'center' },
  iconCircle: {
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: C.greenBg,
    borderWidth: 1,
    borderColor: C.greenLine,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 26,
    padding: 13,
    borderRadius: S.radiusSm,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surface,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: C.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: { marginTop: 28 },
  dots: { flexDirection: 'row', gap: 5, justifyContent: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.surfaceHi },
  legal: { fontSize: 10, lineHeight: 15, color: C.textFaint, textAlign: 'center', marginTop: 14 },
});
