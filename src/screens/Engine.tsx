import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import { padBottomOf, useSafeInsets } from '../lib/insets';
import { fmtMoney, fmtTimeAgo } from '../lib/format';
import { dayKey, signalTitleKey } from '../lib/strategy';
import { pickBi } from '../data/gurus';
import { Btn, Card, Divider, InfoNote, Pill, SectionTitle, Toggle } from '../components/UI';
import { Icon } from '../components/Icon';
import { AllocationPicker } from '../components/AllocationPicker';
import { GuruCard } from '../components/GuruCard';
import { GuruBacktestCard } from '../components/GuruBacktestCard';
import { GuruLibrary } from '../components/GuruLibrary';
import { ExecutionPolicy } from '../components/ExecutionPolicy';

/**
 * 엔진 탭 — 구루 전략 라이브러리와 시그널.
 *
 * ① 따라가는 구루 카드(목표 비중·한계 고지) ② 투자 비중 선택 ③ 클론 백테스트(100% + 내 비중)
 * ④ 라이브러리(21종 탐색·비교·선택) ⑤ 시그널 집행 ⑥ 실행 정책
 */
export function EngineScreen() {
  const {
    state,
    scan,
    scanning,
    scanError,
    market,
    pendingSignals,
    executeSignal,
    executeAll,
    dismissSignal,
    openDetail,
    guru,
    setAutoExecute,
  } = useStore();
  const { t, lang } = useI18n();
  const insets = useSafeInsets();

  const info = state.scan;
  const executedToday = state.signals.filter((s) => s.status === 'executed' && s.day === dayKey());

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: padBottomOf(insets.bottom) + 24, paddingHorizontal: S.screenX }}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[T.h1]}>{t('engine.title')}</Text>
          <Text style={[T.meta, { marginTop: 3 }]} numberOfLines={2}>
            {t('engine.subtitle')}
          </Text>
        </View>
        <Btn
          label={scanning ? t('engine.scanning') : t('engine.runScan')}
          variant="green"
          small
          icon="refresh"
          onPress={() => scan(true)}
          disabled={scanning}
        />
      </View>

      <View style={styles.statusRow}>
        <Pill
          label={pickBi(guru.name, lang)}
          tone="green"
          size="xs"
        />
        <Text style={[T.meta, { fontSize: 10.5, flexShrink: 1 }]} numberOfLines={1}>
          {info ? t('engine.lastScan', { time: fmtTimeAgo(info.at, lang) }) : t('home.never')}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginLeft: 'auto' }}>
          <View
            style={[
              styles.dot,
              { backgroundColor: !market ? C.textFaint : market.offline ? C.amber : C.green },
            ]}
          />
          <Text style={[T.meta, { fontSize: 10.5, color: market?.offline ? C.amberBright : C.textSub }]} numberOfLines={1}>
            {!market
              ? '—'
              : market.offline
                ? t('engine.offlineData')
                : t('engine.liveAt', { time: hhmmss(market.fetchedAt) })}
          </Text>
        </View>
      </View>
      {scanError ? (
        <View style={{ marginTop: 10 }}>
          <InfoNote icon="alert" body={t(scanError)} tone="amber" />
        </View>
      ) : null}

      {/* ① 따라가는 구루 */}
      <GuruCard />

      {/* ② 투자 비중 — 내 자금 중 몇 %를 이 전략에 넣는가 */}
      <AllocationPicker />

      {/* ③ 클론 백테스트 — 100% 순수 + 내 비중 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('guru.backtest').toUpperCase()} />
        <GuruBacktestCard />
      </View>

      {/* ④ 전략 라이브러리 */}
      <GuruLibrary />

      {/* ⑤ 시그널 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle
          label={`${t('engine.signals').toUpperCase()}${pendingSignals.length ? ` · ${t('engine.pending', { n: pendingSignals.length })}` : ''}`}
          right={pendingSignals.length > 1 ? t('common.executeAll') : undefined}
          onRight={executeAll}
        />
        {pendingSignals.length === 0 ? (
          <Card pad={16}>
            <Text style={[T.h3]}>{t('engine.noSignals')}</Text>
            <Text style={[T.bodySm, { marginTop: 6, lineHeight: 19 }]}>{t('engine.noSignalsBody')}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Btn label={t('engine.runScan')} variant="green" small onPress={() => scan(true)} disabled={scanning} icon="pulse" />
            </View>
          </Card>
        ) : (
          <View style={{ gap: 8 }}>
            {pendingSignals.map((sig) => {
              const buy = sig.action.startsWith('BUY_');
              return (
                <Card key={sig.id} pad={13} tone={buy ? 'green' : 'amber'}>
                  <Pressable
                    onPress={() => openDetail(sig.ticker)}
                    focusable={false}
                    accessibilityLabel={`${sig.ticker} detail`}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}
                  >
                    <View style={[styles.trackBar, { backgroundColor: buy ? C.green : C.amber }]} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[T.h3, { fontSize: 14 }]} numberOfLines={1}>
                        {t(signalTitleKey(sig.action), { ticker: sig.ticker })}
                      </Text>
                      <Text style={[T.meta, { fontSize: 10.5, marginTop: 3 }]} numberOfLines={1}>
                        {sig.ticker}
                        {sig.amount ? ` · ${fmtMoney(sig.amount, state.currency)}` : ''}
                      </Text>
                    </View>
                    <Text style={[T.meta, { fontSize: 10, color: C.textFaint }]}>{fmtTimeAgo(sig.at, lang)}</Text>
                    <Icon name="chevronRight" size={13} color={C.textFaint} />
                  </Pressable>
                  {sig.reasonCode ? (
                    <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15, marginTop: 8 }]} numberOfLines={3}>
                      {t(`reason.${sig.reasonCode}`, { ...(sig.reasonParams ?? {}) })}
                    </Text>
                  ) : null}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
                    <Btn
                      label={t('common.execute')}
                      variant={buy ? 'green' : 'amber'}
                      small
                      onPress={() => executeSignal(sig.id)}
                      style={{ flex: 1 }}
                    />
                    <Pressable
                      onPress={() => dismissSignal(sig.id)}
                      focusable={false}
                      accessibilityLabel={t('common.dismiss')}
                      style={styles.dismissBtn}
                    >
                      <Icon name="x" size={14} color={C.textSub} />
                    </Pressable>
                  </View>
                </Card>
              );
            })}
          </View>
        )}
        {executedToday.length ? (
          <Text style={[T.meta, { fontSize: 10.5, marginTop: 8 }]}>
            {t('engine.executedToday')} · {executedToday.length}
          </Text>
        ) : null}
      </View>

      {/* ⑥ 실행 정책 */}
      <Card style={{ marginTop: 12 }} pad={14}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Icon name="pulse" size={16} color={state.autoExecute ? C.greenBright : C.textSub} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[T.h3, { fontSize: 13.5 }]}>{t('engine.autoExec')}</Text>
            <Text style={[T.meta, { fontSize: 10, marginTop: 2, lineHeight: 14 }]} numberOfLines={3}>
              {t('engine.autoExecNote')}
            </Text>
          </View>
          <Toggle value={state.autoExecute} onChange={setAutoExecute} label={t('engine.autoExec')} />
        </View>
      </Card>
      <ExecutionPolicy />
    </ScrollView>
  );
}

function hhmmss(ts: number): string {
  const d = new Date(ts);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 9,
  },
  trackBar: { width: 3, height: 30, borderRadius: 2 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dismissBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: C.border,
  },
});
