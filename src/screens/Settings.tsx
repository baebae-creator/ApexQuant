import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import { padBottomOf, useSafeInsets } from '../lib/insets';
import { fmtMoney, fmtPct } from '../lib/format';
import { DEFAULT_USD_KRW } from '../lib/fx';
import { Btn, Card, Divider, InfoNote, KeyValue, Pill, SectionTitle, Segmented, Stepper } from '../components/UI';
import { Icon } from '../components/Icon';
import { StrategyRules } from '../components/StrategyRules';

const VERSION = '0.1.7'; // app.json·package.json 과 같은 값으로 둔다.

export function SettingsScreen() {
  const {
    state,
    setLang,
    setCurrency,
    setTuning,
    openPro,
    resetBook,
    replayOnboarding,
    market,
    nav,
  } = useStore();
  const { t } = useI18n();
  const insets = useSafeInsets();
  const [confirmReset, setConfirmReset] = useState(false);
  const tuning = state.tuning;

  const pct = (v: number) => `${Math.round(v * 100)}%`;

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: padBottomOf(insets.bottom) + 26, paddingHorizontal: S.screenX }}
      showsVerticalScrollIndicator={false}
    >
      <View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={[T.h1]}>{t('settings.title')}</Text>
          <Pill label={state.pro ? t('common.pro') : t('common.free')} tone={state.pro ? 'green' : 'outline'} icon="crown" size="xs" />
        </View>
      </View>

      {/* 언어 */}
      <View style={{ marginTop: 16 }}>
        <SectionTitle label={t('settings.language').toUpperCase()} />
        <Card pad={14}>
          <Segmented
            options={[
              { key: 'en', label: t('settings.langEn') },
              { key: 'ko', label: t('settings.langKo') },
            ]}
            value={state.lang}
            onChange={(v) => setLang(v as 'en' | 'ko')}
            scroll
          />
          <Divider style={{ marginVertical: 13 }} />
          <Text style={[T.meta, { fontSize: 10.5, marginBottom: 7 }]}>{t('settings.currency')}</Text>
          <Segmented
            options={[
              { key: 'USD', label: t('settings.currencyUsd') },
              { key: 'KRW', label: t('settings.currencyKrw') },
            ]}
            value={state.currency}
            onChange={(v) => setCurrency(v as 'USD' | 'KRW')}
            scroll
          />
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 8 }]}>
            1 USD = ₩{(market?.usdKrw ?? DEFAULT_USD_KRW).toFixed(0)}
          </Text>
        </Card>
      </View>

      {/* Pro */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('settings.pro').toUpperCase()} />
        <Card pad={15} tone={state.pro ? "green" : undefined}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={[styles.crown, { backgroundColor: state.pro ? C.greenBg : C.goldBg }]}>
              <Icon name="crown" size={18} color={state.pro ? C.greenBright : C.gold} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[T.h3, { fontSize: 14 }]}>{t('pro.title')}</Text>
              <Text style={[T.meta, { fontSize: 10.5, marginTop: 2 }]} numberOfLines={2}>
                {state.pro ? t('settings.proActive') : t('pro.subtitle')}
              </Text>
            </View>
            {!state.pro ? <Btn label={t('common.pro')} variant="green" small onPress={() => openPro('general')} /> : <Pill label={t('pro.active')} tone="green" size="xs" />}
          </View>
          {!state.pro ? (
            <Text style={[T.meta, { fontSize: 10, marginTop: 9 }]}>
              $4.99{t('pro.perMonth')} · $29.99{t('pro.perYear')} ({t('pro.save50')}) · $59.99 {t('pro.once')}
            </Text>
          ) : null}
        </Card>
      </View>

      {/* 전략 & 규칙 — 엔진 탭과 같은 값(자동 동기화) */}
      <View style={{ marginTop: 18 }}>
        <StrategyRules />
      </View>

      {/* 전략 파라미터 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('settings.strategy').toUpperCase()} />
        <Card pad={15}>
          <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15, marginBottom: 6 }]}>{t('settings.strategyNote')}</Text>
          <Stepper label={t('settings.longMax')} value={tuning.longMaxPct} onChange={(v) => setTuning({ longMaxPct: v })} step={0.05} min={0.2} max={0.9} format={pct} />
          <Divider />
          <Stepper label={t('settings.bounceMax')} value={tuning.bounceMaxPct} onChange={(v) => setTuning({ bounceMaxPct: v })} step={0.05} min={0.05} max={0.4} format={pct} />
          <Divider />
          <Stepper label={t('settings.vaccineMax')} value={tuning.vaccineMaxPct} onChange={(v) => setTuning({ vaccineMaxPct: v })} step={0.05} min={0.05} max={0.4} format={pct} />
          <Divider />
          <Stepper label={t('settings.discount')} value={tuning.discountPct} onChange={(v) => setTuning({ discountPct: v })} step={0.01} min={0.05} max={0.6} format={pct} />
          <Divider />
          <Stepper label={t('settings.mmfRate')} value={tuning.mmfRate} onChange={(v) => setTuning({ mmfRate: v })} step={0.005} min={0} max={0.1} format={(v) => fmtPct(v * 100, 1, false)} />
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 8 }]}>
            {t('engine.hwm')} {fmtMoney(state.book.hwm, state.currency)}
          </Text>
        </Card>
      </View>

      {/* 정보 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('settings.about').toUpperCase()} />
        <Card pad={15}>
          <KeyValue k={t('settings.version')} v={VERSION} />
          <Divider style={{ marginVertical: 6 }} />
          <KeyValue k={t('settings.quoteSource')} v={market?.offline ? t('engine.sourceCache') : t('engine.sourceYahoo')} />
          <Divider style={{ marginVertical: 6 }} />
          <KeyValue k={t('settings.engineVersion')} v="GuruPickTripleEngine · BTC 4Y" />
          <Divider style={{ marginVertical: 6 }} />
          <KeyValue k={t('broker.kis')} v="KIS Open API" />
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 8, lineHeight: 14 }]}>{t('settings.quoteSourceBody')}</Text>
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 6, lineHeight: 14 }]}>{t('settings.engineVersionBody')}</Text>
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 6, lineHeight: 14 }]}>{t('settings.dataBody')}</Text>
        </Card>
      </View>

      {/* 계좌 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('engine.paperBook').toUpperCase()} />
        <Card pad={15}>
          <KeyValue k={t('engine.paperBook')} v={fmtMoney(nav, state.currency)} />
          <Divider style={{ marginVertical: 6 }} />
          <KeyValue k={t('common.cash')} v={fmtMoney(state.book.cash, state.currency)} />
          <Divider style={{ marginVertical: 6 }} />
          <KeyValue k={t('common.positions')} v={String(state.book.positions.length)} />
          <Divider style={{ marginVertical: 6 }} />
          <KeyValue k={t('engine.hwm')} v={fmtMoney(state.book.hwm, state.currency)} />
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 8, lineHeight: 14 }]}>
            {t('settings.resetBody', { amount: fmtMoney(state.book.startCash, state.currency) })}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 11 }}>
            {confirmReset ? (
              <>
                <Btn label={t('common.cancel')} variant="outline" small onPress={() => setConfirmReset(false)} style={{ flex: 1 }} />
                <Btn
                  label={t('settings.reset')}
                  variant="danger"
                  small
                  onPress={() => {
                    resetBook();
                    setConfirmReset(false);
                  }}
                  style={{ flex: 1.3 }}
                />
              </>
            ) : (
              <Btn label={t('settings.reset')} variant="danger" small onPress={() => setConfirmReset(true)} icon="refresh" />
            )}
          </View>
          {confirmReset ? (
            <Text style={[T.meta, { fontSize: 10, color: C.redBright, marginTop: 8 }]}>{t('settings.resetConfirm')}</Text>
          ) : null}
        </Card>
      </View>

      {/* 면책 */}
      <View style={{ marginTop: 18, gap: 10 }}>
        <InfoNote icon="shield" title={t('disclaimer.title')} body={t('disclaimer.long')} tone="amber" />
        <InfoNote icon="lock" title={t('settings.data')} body={t('settings.signOutNote')} />
        <Pressable onPress={replayOnboarding} focusable={false} style={styles.linkRow}>
          <Text style={[T.bodySm, { color: C.blue }]}>{t('settings.replay')}</Text>
          <Icon name="chevronRight" size={14} color={C.blue} />
        </Pressable>
        <Text style={[T.meta, { fontSize: 9.5, textAlign: 'center', color: C.textFaint }]}>
          ApexQuant {VERSION} · © 2026
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  crown: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: S.radiusSm,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
});
