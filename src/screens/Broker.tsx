import React, { useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import { padBottomOf, useSafeInsets } from '../lib/insets';
import { fmtMoney, fmtNum } from '../lib/format';
import { dispatchModeOf, type OrderDispatchMode } from '../lib/dispatch';
import type { BrokerKeys } from '../lib/keys';
import { Btn, Card, Divider, InfoNote, KeyValue, Pill, SectionTitle, Segmented } from '../components/UI';
import { Icon } from '../components/Icon';

function Field({
  label,
  value,
  onChange,
  secure,
  placeholder,
  keyboardType,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  secure?: boolean;
  placeholder?: string;
  keyboardType?: 'default' | 'number-pad';
}) {
  const [hidden, setHidden] = useState(!!secure);
  return (
    <View style={{ marginTop: 9 }}>
      <Text style={[T.meta, { fontSize: 10.5, marginBottom: 5, color: C.textSub }]}>{label}</Text>
      <View style={styles.inputWrap}>
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={C.textFaint}
          secureTextEntry={hidden}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType={keyboardType ?? 'default'}
          style={styles.input}
        />
        {secure ? (
          <Pressable onPress={() => setHidden(!hidden)} focusable={false} hitSlop={6} style={{ padding: 4 }}>
            <Icon name={hidden ? 'eye' : 'eyeOff'} size={15} color={C.textFaint} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function BrokerScreen() {
  const {
    state,
    keys,
    keysError,
    saveBrokerField,
    setBrokerMode,
    connectAlpaca,
    connectKis,
    clearBroker,
    setOrderDispatch,
    usdKrw,
  } = useStore();
  const { t } = useI18n();
  const insets = useSafeInsets();
  const [busyA, setBusyA] = useState(false);
  const [busyK, setBusyK] = useState(false);
  const b = state.broker;
  const field = (k: keyof BrokerKeys) => (v: string) => saveBrokerField(k, v);

  const askClear = () => {
    if (Platform.OS === 'web') {
      // 웹 검수용 — 브라우저 confirm 대신 두 번 누르기.
      clearBroker();
      return;
    }
    Alert.alert(t('broker.clear'), t('broker.cleared'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('broker.clear'), style: 'destructive', onPress: () => clearBroker() },
    ]);
  };

  const testAlpaca = async () => {
    setBusyA(true);
    await connectAlpaca();
    setBusyA(false);
  };
  const testKis = async () => {
    setBusyK(true);
    await connectKis();
    setBusyK(false);
  };

  const dispatchMode: OrderDispatchMode = dispatchModeOf(b);
  const onDispatch = (v: OrderDispatchMode) => {
    const live = b.kisMode === 'real' || b.alpacaMode === 'live';
    if (v === 'auto' && live && Platform.OS !== 'web') {
      Alert.alert(t('broker.autoWarnTitle'), t('broker.autoWarnBody'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('common.continue'), style: 'destructive', onPress: () => setOrderDispatch(v) },
      ]);
      return;
    }
    setOrderDispatch(v);
  };
  const usCount = Math.max(b.kisUsCount, b.kisPositionsList.filter((p) => p.market === 'US').length);
  const krCount = Math.max(b.kisKrCount, b.kisPositionsList.filter((p) => p.market === 'KR').length);

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: padBottomOf(insets.bottom) + 26, paddingHorizontal: S.screenX }}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text style={[T.h1, { flexShrink: 1 }]} numberOfLines={1}>
            {t('broker.title')}
          </Text>
          <Pill label={t('broker.byo')} tone="blue" size="xs" />
        </View>
        <Text style={[T.meta, { marginTop: 4, lineHeight: 17 }]}>{t('broker.subtitle')}</Text>
      </View>

      {/* Alpaca */}
      <View style={{ marginTop: 16 }}>
        <Card pad={15}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={[styles.brokerIcon, { backgroundColor: C.amberBg }]}>
              <Text style={[styles.brokerMark, { color: C.amberBright }]}>A</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[T.h3]} numberOfLines={1}>
                {t('broker.alpaca')}
              </Text>
              <Text style={[T.meta, { fontSize: 10.5, marginTop: 1 }]} numberOfLines={1}>
                {t('broker.alpacaSub')}
              </Text>
            </View>
            <Pill
              label={b.alpacaStatus === 'connected' ? t('common.connected') : b.alpacaStatus === 'error' ? t('broker.failed') : t('common.disconnected')}
              tone={b.alpacaStatus === 'connected' ? 'green' : b.alpacaStatus === 'error' ? 'red' : 'neutral'}
              size="xs"
            />
          </View>

          <View style={{ marginTop: 12 }}>
            <Segmented
              options={[
                { key: 'paper', label: t('broker.paper') },
                { key: 'live', label: t('broker.live') },
              ]}
              value={b.alpacaMode}
              onChange={(v) => setBrokerMode('alpaca', v)}
            />
            <Text style={[T.meta, { fontSize: 9.5, marginTop: 7, lineHeight: 14 }]}>
              {b.alpacaMode === 'live' ? t('broker.alpacaLiveNote') : t('broker.alpacaPaperNote')}
            </Text>
          </View>

          <Field label={t('broker.keyId')} value={keys.alpacaKeyId} onChange={field('alpacaKeyId')} placeholder="APCA-API-KEY-ID" />
          <Field label={t('broker.keySecret')} value={keys.alpacaSecret} onChange={field('alpacaSecret')} secure placeholder="APCA-API-SECRET-KEY" />
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 6, color: C.textFaint }]}>{t('broker.keysLocal')}</Text>

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 11 }}>
            <Btn
              label={busyA ? t('common.testing') : t('broker.testConnection')}
              variant="green"
              small
              onPress={testAlpaca}
              disabled={busyA}
              style={{ flex: 1 }}
            />
          </View>

          {b.alpacaStatus === 'connected' && b.alpaca ? (
            <View style={styles.accountBox}>
              <KeyValue k={t('broker.equity')} v={fmtMoney(b.alpaca.equity, state.currency)} />
              <KeyValue k={t('broker.cash')} v={fmtMoney(b.alpaca.cash, state.currency)} />
              <KeyValue k={t('broker.buyingPower')} v={fmtMoney(b.alpaca.buyingPower, state.currency)} />
              <KeyValue k={t('broker.positions')} v={fmtNum(b.alpacaPositions)} />
              <KeyValue k={t('broker.status')} v={b.alpaca.status || '—'} />
            </View>
          ) : null}
          {b.alpacaStatus === 'error' && b.lastError ? (
            <Text style={[T.meta, { fontSize: 10, color: C.redBright, marginTop: 8 }]} numberOfLines={3}>
              {b.lastError}
            </Text>
          ) : null}
        </Card>
      </View>

      {/* KIS */}
      <View style={{ marginTop: 12 }}>
        <Card pad={15}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={[styles.brokerIcon, { backgroundColor: C.blueBg }]}>
              <Text style={[styles.brokerMark, { color: C.blueBright }]}>K</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[T.h3]} numberOfLines={1}>
                {t('broker.kis')}
              </Text>
              <Text style={[T.meta, { fontSize: 10.5, marginTop: 1 }]} numberOfLines={1}>
                {t('broker.kisSub')}
              </Text>
            </View>
            <Pill
              label={b.kisStatus === 'connected' ? t('common.connected') : b.kisStatus === 'error' ? t('broker.failed') : t('common.disconnected')}
              tone={b.kisStatus === 'connected' ? 'green' : b.kisStatus === 'error' ? 'red' : 'neutral'}
              size="xs"
            />
          </View>

          <View style={{ marginTop: 12 }}>
            <Segmented
              options={[
                { key: 'virtual', label: t('broker.virtual') },
                { key: 'real', label: t('broker.real') },
              ]}
              value={b.kisMode}
              onChange={(v) => setBrokerMode('kis', v)}
            />
            <Text style={[T.meta, { fontSize: 9.5, marginTop: 7, lineHeight: 14 }]}>
              {b.kisMode === 'real' ? t('broker.kisRealNote') : t('broker.kisVirtualNote')}
            </Text>
          </View>

          <Field label={t('broker.appKey')} value={keys.kisAppKey} onChange={field('kisAppKey')} />
          <Field label={t('broker.appSecret')} value={keys.kisAppSecret} onChange={field('kisAppSecret')} secure />
          <View style={{ flexDirection: 'row', gap: 9 }}>
            <View style={{ flex: 1.6 }}>
              <Field label={t('broker.accountNo')} value={keys.kisAccountNo} onChange={field('kisAccountNo')} placeholder="12345678-01" />
            </View>
            <View style={{ flex: 1 }}>
              <Field
                label={t('broker.productCode')}
                value={keys.kisProductCode}
                onChange={field('kisProductCode')}
                placeholder="01"
                keyboardType="number-pad"
              />
            </View>
          </View>
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 6, color: C.textFaint }]}>
            {t('broker.keysLocal')} · {t('broker.oauth')}
          </Text>

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 11 }}>
            <Btn
              label={busyK ? t('common.testing') : t('broker.testConnection')}
              variant="green"
              small
              onPress={testKis}
              disabled={busyK}
              style={{ flex: 1 }}
            />
          </View>

          {b.kisStatus === 'connected' && b.kis ? (
            <View style={styles.accountBox}>
              <KeyValue
                k={t('broker.totalKrw')}
                v={
                  state.currency === 'KRW'
                    ? `₩${fmtNum(b.kis.totalEvaluation)}`
                    : fmtMoney(b.kis.totalEvaluation / usdKrw, 'USD')
                }
              />
              <KeyValue k={t('broker.krwCash')} v={`₩${fmtNum(b.kis.cash)}`} />
              <KeyValue k={t('broker.usdCash')} v={`$${fmtNum(b.kis.usdCash ?? 0, 2)}`} />
              <KeyValue k={t('broker.usdEquity')} v={`$${fmtNum(b.kis.usdEvaluation ?? 0, 2)}`} />
              {b.kis.usdKrw ? <KeyValue k={t('broker.fxRate')} v={`₩${fmtNum(b.kis.usdKrw)} / $1`} /> : null}
              <KeyValue
                k={t('broker.holdings')}
                v={`${t('broker.us')} ${usCount} · ${t('broker.kr')} ${krCount}`}
              />
            </View>
          ) : null}
          {b.kisStatus === 'connected' && b.kisPositionsList.length ? (
            <View style={styles.posList}>
              {b.kisPositionsList.map((p) => (
                <View key={`${p.market}-${p.ticker}`} style={styles.posRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
                    <Pill label={p.market} tone={p.market === 'US' ? 'blue' : 'neutral'} size="xs" />
                    <Text style={[T.bodySm, { color: C.text }]} numberOfLines={1}>
                      {p.ticker}
                    </Text>
                  </View>
                  <Text style={[T.num, { fontSize: 11, color: C.textSub }]} numberOfLines={1}>
                    {fmtNum(p.qty, p.qty % 1 === 0 ? 0 : 4)} ·{' '}
                    {p.currency === 'USD' ? `$${fmtNum(p.marketValue, 2)}` : `₩${fmtNum(p.marketValue)}`}
                  </Text>
                </View>
              ))}
              {b.kisPositions > b.kisPositionsList.length ? (
                <Text style={[T.meta, { fontSize: 9.5, marginTop: 4 }]}>
                  +{b.kisPositions - b.kisPositionsList.length} {t('broker.more')}
                </Text>
              ) : null}
            </View>
          ) : null}
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 8, lineHeight: 14, color: C.textFaint }]}>
            {t('broker.usOrderNote')}
          </Text>
          {b.kisWarnings.length ? (
            <View style={{ marginTop: 6 }}>
              {b.kisWarnings.slice(0, 3).map((w) => (
                <Text key={w} style={[T.meta, { fontSize: 9.5, color: C.amberBright, lineHeight: 14 }]} numberOfLines={2}>
                  · {w}
                </Text>
              ))}
            </View>
          ) : null}
          {b.kisStatus === 'error' && b.lastError ? (
            <Text style={[T.meta, { fontSize: 10, color: C.redBright, marginTop: 8 }]} numberOfLines={3}>
              {b.lastError}
            </Text>
          ) : null}
        </Card>
      </View>

      {/* 주문 실행 방식 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('broker.orders').toUpperCase()} />
        <Card pad={15}>
          <Text style={[T.h3, { fontSize: 13.5 }]}>{t('broker.execMode')}</Text>
          <Text style={[T.meta, { fontSize: 10, marginTop: 2, lineHeight: 14 }]}>{t('broker.execModeNote')}</Text>
          <View style={{ marginTop: 10 }}>
            <Segmented
              options={[
                { key: 'off', label: t('broker.dispatchOff') },
                { key: 'confirm', label: t('broker.dispatchConfirm') },
                { key: 'auto', label: t('broker.dispatchAuto') },
              ]}
              value={dispatchMode}
              onChange={(v) => onDispatch(v as 'off' | 'confirm' | 'auto')}
            />
          </View>
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 8, lineHeight: 14 }]}>
            {dispatchMode === 'off'
              ? t('broker.dispatchOffNote')
              : dispatchMode === 'auto'
                ? t('broker.autoSyncNote')
                : t('broker.dispatchConfirmNote')}
          </Text>
        </Card>
      </View>

      {/* 무인 자동매매 — GitHub Actions */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('broker.autoTradeTitle').toUpperCase()} />
        <Card pad={15}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <View style={[styles.brokerIcon, { backgroundColor: C.greenBg, width: 32, height: 32, borderRadius: 9 }]}>
              <Icon name="pulse" size={16} color={C.greenBright} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[T.h3, { fontSize: 13.5 }]}>{t('broker.autoTradeName')}</Text>
              <Text style={[T.meta, { fontSize: 10, marginTop: 1 }]}>{t('broker.autoTradeWhen')}</Text>
            </View>
            <Pill label={t('broker.autoTradeDry')} tone="amber" size="xs" />
          </View>
          <Text style={[T.meta, { fontSize: 10, marginTop: 9, lineHeight: 15 }]}>{t('broker.autoTradeBody')}</Text>
          <Divider style={{ marginVertical: 10 }} />
          <Text style={[T.meta, { fontSize: 9.5, lineHeight: 14, color: C.textFaint }]}>
            {t('broker.autoTradeSecrets')}
          </Text>
          <Text style={[T.meta, { fontSize: 9.5, marginTop: 5, lineHeight: 14 }]}>
            AUTO_TRADE_SETUP.md · .github/workflows/auto-trade.yml
          </Text>
        </Card>
      </View>

      {keysError ? (
        <View style={{ marginTop: 12 }}>
          <InfoNote icon="alert" body={t(keysError)} tone="amber" />
        </View>
      ) : null}

      <View style={{ marginTop: 16, gap: 10 }}>
        <InfoNote icon="lock" title={t('broker.securityTitle')} body={t('broker.securityBody')} tone="green" />
        <InfoNote icon="shield" title={t('broker.disclaimerTitle')} body={t('broker.disclaimerBody')} />
        <InfoNote icon="info" body={t('disclaimer.long')} />
        <Btn label={t('broker.clear')} variant="danger" small onPress={askClear} icon="x" />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  brokerIcon: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  brokerMark: { fontSize: 18, fontWeight: '800' },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: Platform.OS === 'ios' ? 11 : 4,
  },
  input: {
    flex: 1,
    color: C.text,
    fontSize: 13,
    paddingVertical: 7,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : {}),
  },
  accountBox: {
    marginTop: 12,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: S.radiusSm,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  posList: {
    marginTop: 8,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: S.radiusSm,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  posRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 4,
  },
});
