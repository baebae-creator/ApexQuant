import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore } from '../store';
import { padBottomOf, useSafeInsets } from '../lib/insets';
import { fmtMoney, fmtTimeAgo } from '../lib/format';
import { dayKey, signalTitleKey } from '../lib/strategy';
import { pickBi } from '../data/gurus';
import { queueSummary } from '../lib/orderQueue';
import { Btn, Card, Divider, InfoNote, Pill, SectionTitle, Toggle } from '../components/UI';
import { Icon } from '../components/Icon';
import { AllocationPicker } from '../components/AllocationPicker';
import { GuruCard } from '../components/GuruCard';
import { GuruBacktestCard } from '../components/GuruBacktestCard';
import { GuruLibrary } from '../components/GuruLibrary';
import { ExecutionPolicy } from '../components/ExecutionPolicy';
import { RiskControls } from '../components/RiskControls';

/**
 * 엔진 탭 — 구루 전략 라이브러리와 시그널.
 *
 * ① 따라가는 구루 카드(목표 비중·한계 고지) ② 투자 비중 선택 ③ 리스크 가드 ④ 클론 백테스트
 * ⑤ 라이브러리(전체 탐색·비교·선택) ⑥ 시그널 집행 ⑦ 실행 정책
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
    pendingOrders,
    confirmAllPendingOrders,
  } = useStore();
  const { t, lang } = useI18n();
  const insets = useSafeInsets();

  const info = state.scan;
  const executedToday = state.signals.filter((s) => s.status === 'executed' && s.day === dayKey());
  const queue = queueSummary(pendingOrders);
  const queuedIds = new Set(pendingOrders.map((q) => q.signalId));
  const scanRisk = info?.risk;
  const riskLine =
    scanRisk && (scanRisk.breached || scanRisk.stopLoss.length)
      ? t('risk.breached', { pct: scanRisk.mddLimitPct ?? 0 })
      : null;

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

      {/* ③ 리스크 가드 — 손절선 · 계좌 MDD 서킷브레이커 */}
      <RiskControls compact />

      {/* 지난 스캔의 리스크 동작 — 손절·매수 차단을 숨기지 않는다 */}
      {scanRisk ? (
        <Text
          style={[
            T.meta,
            {
              fontSize: 9.5,
              lineHeight: 13.5,
              marginTop: 6,
              color: scanRisk.breached || scanRisk.stopLoss.length ? C.amberBright : C.textFaint,
            },
          ]}
          numberOfLines={3}
        >
          {scanRisk.breached && riskLine
            ? riskLine
            : scanRisk.stopLoss.length
              ? t('engine.scanRisk', {
                  n: scanRisk.stopLoss.length,
                  names: scanRisk.stopLoss.map((x) => x.ticker).join(', '),
                })
              : t('engine.scanRiskNone', {
                  dd: Math.abs(scanRisk.drawdownPct).toFixed(1),
                  n: scanRisk.blockedBuys,
                })}
        </Text>
      ) : null}

      {/* ③ 클론 백테스트 — 100% 순수 + 내 비중 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('guru.backtest').toUpperCase()} />
        <GuruBacktestCard />
      </View>

      {/* ④ 전략 라이브러리 */}
      <GuruLibrary />

      {/* ⑥ 시그널 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle
          label={`${t('engine.signals').toUpperCase()}${pendingSignals.length ? ` · ${t('engine.pending', { n: pendingSignals.length })}` : ''}`}
          right={pendingSignals.length > 1 ? t('common.executeAll') : undefined}
          onRight={executeAll}
        />
        {/* 실계좌 확인 대기 — 큐에 쌓인 주문은 시트에서 한 건씩 보낸다 */}
        {queue.count ? (
          <Card pad={12} tone="amber" style={{ marginBottom: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Icon name="alert" size={14} color={C.amberBright} />
              <Text style={[T.meta, { fontSize: 10.5, flex: 1, minWidth: 0 }]} numberOfLines={2}>
                {t('engine.queueBanner', { n: queue.count, amount: fmtMoney(queue.notional, state.currency) })}
              </Text>
              <Btn label={t('order.sendAll', { n: queue.count })} variant="outline" small onPress={confirmAllPendingOrders} />
            </View>
          </Card>
        ) : null}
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
                        {queuedIds.has(sig.id) ? ` · ${t('order.queuedPill')}` : ''}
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

      {/* ⑦ 실행 정책 */}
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
