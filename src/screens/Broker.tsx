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
import type { BrokerKeys } from '../lib/keys';
import { Btn, Card, Divider, InfoNote, KeyValue, Pill, SectionTitle, Segmented, Toggle } from '../components/UI';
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
    setMirror,
    setAutoSync,
    openPro,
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

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: padBottomOf(insets.bottom) + 26, paddingHorizontal: S.screenX }}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text style={[T.h1]}>{t('broker.title')}</Text>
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
              <KeyValue k={t('broker.equity')} v={fmtMoney(b.kis.totalEvaluation / (state.currency === 'USD' ? usdKrw : 1), state.currency)} />
              <KeyValue k={t('broker.cash')} v={fmtMoney(b.kis.cash / (state.currency === 'USD' ? usdKrw : 1), state.currency)} />
              <KeyValue k={t('broker.positions')} v={fmtNum(b.kisPositions)} />
              <KeyValue k={t('broker.tokenOk')} v={t('common.connected')} />
            </View>
          ) : null}
          {b.kisStatus === 'error' && b.lastError ? (
            <Text style={[T.meta, { fontSize: 10, color: C.redBright, marginTop: 8 }]} numberOfLines={3}>
              {b.lastError}
            </Text>
          ) : null}
        </Card>
      </View>

      {/* 자동 동기화 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('broker.orders').toUpperCase()} />
        <Card pad={15}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[T.h3, { fontSize: 13.5 }]}>{t('broker.syncToggle')}</Text>
              <Text style={[T.meta, { fontSize: 10, marginTop: 2, lineHeight: 14 }]} numberOfLines={2}>
                {t('broker.ordersBody')}
              </Text>
            </View>
            <Toggle value={b.mirror} onChange={setMirror} label={t('broker.syncToggle')} />
          </View>
          <Divider style={{ marginVertical: 12 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Text style={[T.h3, { fontSize: 13.5 }]}>{t('broker.autoSync')}</Text>
                {!state.pro ? <Pill label={t('common.pro')} tone="gold" size="xs" icon="crown" /> : null}
              </View>
              <Text style={[T.meta, { fontSize: 10, marginTop: 2, lineHeight: 14 }]} numberOfLines={2}>
                {t('broker.autoSyncNote')}
              </Text>
            </View>
            <Toggle value={b.autoSync} onChange={setAutoSync} label={t('broker.autoSync')} />
          </View>
          {!state.pro ? (
            <Pressable onPress={() => openPro('broker')} focusable={false} style={{ marginTop: 10 }}>
              <Text style={[T.meta, { fontSize: 10.5, color: C.greenBright }]}>{t('broker.proRequired')} →</Text>
            </Pressable>
          ) : null}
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
});
