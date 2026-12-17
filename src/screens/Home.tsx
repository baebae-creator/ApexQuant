import React from 'react';
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { C, FONT, REGIME_COLOR, S, T, TRACK_COLORS, TRACK_LABEL_KEY } from '../theme';
import { useI18n } from '../i18n';
import { useStore, type Tab } from '../store';
import { padBottomOf, useSafeInsets } from '../lib/insets';
import { fmtMoney, fmtPct, fmtTimeAgo, fmtUsdPrice } from '../lib/format';
import { WATCHLIST } from '../data/universe';
import { TF_CLONE_TICKERS } from '../data/thirteenF';
import { Card, Divider, Pill, SectionTitle, Btn } from '../components/UI';
import { Icon } from '../components/Icon';
import { Sparkline } from '../components/Charts';
import { BriefingCard } from '../components/BriefingCard';
import { AllocationGauge } from '../components/AllocationGauge';
import { PositionsDonut } from '../components/PositionsDonut';
import { SectorHeatmap } from '../components/SectorHeatmap';

export function HomeScreen({ go }: { go: (t: Tab) => void }) {
  const {
    state,
    market,
    marketLoading,
    refreshQuotes,
    nav,
    todayPnl,
    totalReturnPct,
    allocation,
    waterfall,
    regime,
    btcRule,
    positionRows,
    loadSample,
    openPro,
    pendingSignals,
    scan,
    scanning,
    openDetail,
    guru,
  } = useStore();
  const { t, lang } = useI18n();
  const insets = useSafeInsets();
  const currency = state.currency;
  const up = todayPnl >= 0;
  const hist = state.book.navHistory.map((p) => p.v);
  const lastScan = state.scan?.at ?? null;
  const regimeTone = REGIME_COLOR[regime.regime] ?? REGIME_COLOR.NORMAL;
  const empty = state.book.positions.length === 0 && Math.abs(state.book.cash - state.book.startCash) < 1;
  const tf = state.tuning.mode === 'THIRTEEN_F';
  const guruMode = state.tuning.mode === 'GURU';
  // 13F·구루 모드에서는 관심 종목도 그 북의 종목을 보여 준다.
  const watchSymbols = guruMode
    ? guru.holdings.map((h) => h.ticker).slice(0, 12)
    : tf
      ? TF_CLONE_TICKERS
      : WATCHLIST;
  const clonePct = allocation.find((a) => a.track === 'TF_CLONE')?.pct ?? 0;
  const standbyPct = allocation.find((a) => a.track === 'DEFENSE_PARKING')?.pct ?? 0;
  const dipCount = state.book.positions.filter((p) => p.track === 'TF_DIP').length;

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: padBottomOf(insets.bottom) + 24, paddingHorizontal: S.screenX }}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={marketLoading}
          onRefresh={refreshQuotes}
          tintColor={C.textSub}
          colors={[C.green]}
          progressBackgroundColor={C.surface}
        />
      }
    >
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 9, flexShrink: 1 }}>
          <Text style={styles.wordmark}>
            AQ<Text style={{ color: C.green }}>.</Text>
          </Text>
          <Text style={[T.micro, { color: C.textFaint, marginBottom: 5 }]}>PORTFOLIO</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <Pressable onPress={() => openPro('general')} focusable={false} accessibilityLabel={t('settings.pro')}>
            <Pill
              label={state.pro ? t('common.pro') : t('common.free')}
              tone={state.pro ? 'green' : 'outline'}
              icon="crown"
              size="sm"
            />
          </Pressable>
          <Pressable
            onPress={refreshQuotes}
            focusable={false}
            accessibilityLabel={t('home.refreshQuotes')}
            style={styles.iconBtn}
          >
            <Icon name="refresh" size={16} color={marketLoading ? C.textFaint : C.textSub} />
          </Pressable>
        </View>
      </View>

      {/* AI 한 줄 브리핑 */}
      <BriefingCard />

      {/* 총자산 */}
      <Card style={styles.hero} pad={17}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text style={[T.micro, { color: C.textSub }]}>{t('home.totalValue').toUpperCase()}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <View style={[styles.dot, { backgroundColor: !market ? C.textFaint : market.offline ? C.amber : C.green }]} />
            <Text style={[T.micro, { color: !market ? C.textFaint : market.offline ? C.amberBright : C.textSub, fontSize: 9.5 }]} numberOfLines={1}>
              {!market
                ? '—'
                : market.offline
                  ? t('common.offline')
                  : t('engine.liveAt', { time: hhmmss(market.fetchedAt) })}
            </Text>
          </View>
        </View>
        <Text style={[T.numLg, { marginTop: 5 }]} numberOfLines={1} adjustsFontSizeToFit>
          {fmtMoney(nav, currency)}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 6, flexWrap: 'wrap' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Icon name={up ? 'arrowUp' : 'arrowDown'} size={12} color={up ? C.greenBright : C.redBright} strokeWidth={2.4} />
            <Text style={[T.bodySm, { color: up ? C.greenBright : C.redBright, fontWeight: '700' }]} numberOfLines={1}>
              {fmtMoney(todayPnl, currency)} · {fmtPct((todayPnl / Math.max(1, nav - todayPnl)) * 100)}
            </Text>
            <Text style={[T.meta, { color: C.textFaint }]}>{t('home.todayPnl')}</Text>
          </View>
          <Text style={[T.meta, { color: totalReturnPct >= 0 ? C.greenBright : C.redBright }]} numberOfLines={1}>
            {fmtPct(totalReturnPct)} {t('home.totalReturn')}
          </Text>
        </View>
        <View style={{ marginTop: 10 }}>
          <Sparkline values={hist.length > 1 ? hist : [100000, 100000]} color={up ? C.green : C.red} height={50} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
          <Text style={[T.meta, { fontSize: 10.5 }]}>
            {t('engine.paperBook')} · {fmtMoney(state.book.startCash, currency)} {t('home.start')}
          </Text>
          <Text style={[T.meta, { fontSize: 10.5 }]}>
            {t('home.lastScan')} {fmtTimeAgo(lastScan, lang)}
          </Text>
        </View>
      </Card>

      {/* 국면 + BTC */}
      <View style={styles.duo}>
        <Card style={{ flex: 1.05 }} pad={13}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={[T.micro, { fontSize: 9.5 }]} numberOfLines={1}>{t('home.regimeShort').toUpperCase()}</Text>
            <Pill label={t(`regime.${regime.regime}`)} tone={regime.regime === 'OVERHEAT' ? 'amber' : regime.regime === 'PANIC' ? 'red' : 'green'} size="xs" />
          </View>
          <Text style={[T.numSm, { marginTop: 7 }]}>{fmtPct(regime.spxVsMa200Pct, 1)}</Text>
          <Text style={[T.meta, { fontSize: 10.5, marginTop: 1 }]} numberOfLines={1}>
            {t('home.spxVs200')}
          </Text>
          <Text style={[T.meta, { fontSize: 10.5, marginTop: 4 }]} numberOfLines={1}>
            {t('home.vix')} {market ? market.vix.price.toFixed(1) : '—'}
          </Text>
        </Card>

        {tf ? (
          <Card style={{ flex: 1 }} pad={13} tone="green">
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={[T.micro, { fontSize: 9.5 }]} numberOfLines={1}>
                {t('tf.clone').toUpperCase()}
              </Text>
              <Icon name="layers" size={13} color={C.blueBright} />
            </View>
            <Text style={[T.numSm, { marginTop: 7 }]} numberOfLines={1}>
              {clonePct.toFixed(1)}%
            </Text>
            <View style={{ marginTop: 3 }}>
              <Pill label={t('tf.pill')} tone="green" size="xs" />
            </View>
            <Text style={[T.meta, { fontSize: 10, marginTop: 5, lineHeight: 14 }]} numberOfLines={3}>
              {t('home.tfDipStatus', { n: dipCount, pct: standbyPct.toFixed(1) })}
            </Text>
          </Card>
        ) : (
        <Card style={{ flex: 1 }} pad={13} tone={btcRule === 'STRICT_NO_HOLD' ? 'red' : btcRule === 'SELL_EXIT' ? 'amber' : 'green'}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={[T.micro, { fontSize: 9.5 }]}>{t('home.btcCycle').toUpperCase()}</Text>
            <Icon name="bitcoin" size={13} color={C.gold} />
          </View>
          <Text style={[T.numSm, { marginTop: 7, color: C.text }]} numberOfLines={1}>
            {new Date().getFullYear()}
          </Text>
          <View style={{ marginTop: 3 }}>
            <Pill label={t(`btc.${btcRule}`)} tone={btcRule === 'HOLD' ? 'green' : 'red'} size="xs" />
          </View>
          <Text style={[T.meta, { fontSize: 10, marginTop: 5, lineHeight: 14 }]} numberOfLines={3}>
            {btcRule === 'HOLD' ? t('home.btcHold') : btcRule === 'SELL_EXIT' ? t('home.btcExit') : t('home.btcNoHold')}
          </Text>
        </Card>
        )}
      </View>

      {/* 자산 배분 게이지 — 주식 / 금 / 현금·MMF 현재 vs 목표 */}
      <AllocationGauge />

      {/* 트랙 배분 */}
      <Card style={{ marginTop: 10 }} pad={15}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={[T.micro]}>{t('home.allocation').toUpperCase()}</Text>
          <Text style={[T.meta, { fontSize: 10.5 }]}>
            {t('common.cash')} {fmtMoney(state.book.cash, currency)}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }}>
          <Text style={[T.meta, { fontSize: 9.5 }]}>{t('engine.trackCaps')}</Text>
          <Text style={[T.meta, { fontSize: 9.5 }]} numberOfLines={1}>
            {guruMode
              ? t('guru.allocTargets', { a: 100 - state.tuning.guruDefensePct, b: state.tuning.guruDefensePct })
              : tf
                ? t('tf.allocTargets')
                : `${Math.round(state.tuning.longMaxPct * 100)}% / ${Math.round(state.tuning.bounceMaxPct * 100)}% / ${Math.round(
                    state.tuning.vaccineMaxPct * 100,
                  )}%`}
          </Text>
        </View>
        <View style={{ marginTop: 9, gap: 8 }}>
          {allocation.map((a) => (
            <View key={a.track} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={[styles.legendDot, { backgroundColor: TRACK_COLORS[a.track] ?? C.slate }]} />
              <Text style={[T.bodySm, { flex: 1, color: C.text }]} numberOfLines={1}>
                {a.track === 'PANDEMIC_VACCINE' ? t('track.vaccineShort') : t(TRACK_LABEL_KEY[a.track] ?? a.track)}
              </Text>
              <Text style={[T.meta, { flex: 1, textAlign: 'right', color: C.text }]} numberOfLines={1}>
                {fmtMoney(a.value, currency)}
              </Text>
              <Text
                style={[T.numSm, { width: 54, textAlign: 'right', fontSize: 12.5, lineHeight: 18, color: C.textSub }]}
                numberOfLines={1}
              >
                {a.pct.toFixed(1)}%
              </Text>
            </View>
          ))}
        </View>
      </Card>

      {/* 미국 테마 히트맵 */}
      <SectorHeatmap />

      {/* 워터폴 */}
      <Card style={{ marginTop: 10 }} pad={15}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={[T.micro]}>{t('home.waterfall').toUpperCase()}</Text>
          <Icon name="droplet" size={14} color={C.gold} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'stretch', gap: 8, marginTop: 12 }}>
          <View style={styles.waterStep}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Text style={[T.micro, { fontSize: 9, color: C.gold }]}>1</Text>
              <Text style={[T.meta, { fontSize: 10.5 }]}>{t('home.cashFirst')}</Text>
            </View>
            <Text style={[T.numSm, { marginTop: 5 }]} numberOfLines={1}>
              {fmtMoney(waterfall.cash, currency)}
            </Text>
          </View>
          <View style={styles.arrowCol}>
            <Icon name="chevronRight" size={14} color={C.textFaint} />
          </View>
          <View style={styles.waterStep}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Text style={[T.micro, { fontSize: 9, color: C.gold }]}>2</Text>
              <Text style={[T.meta, { fontSize: 10.5 }]}>{t('home.goldSecond')}</Text>
            </View>
            <Text style={[T.numSm, { marginTop: 5 }]} numberOfLines={1}>
              {fmtMoney(waterfall.gold, currency)}
            </Text>
          </View>
        </View>
        <Text style={[T.meta, { fontSize: 10.5, lineHeight: 15, marginTop: 10 }]}>{t('home.waterfallBody')}</Text>
      </Card>

      {/* 시그널 요약 */}
      <Card style={{ marginTop: 10 }} pad={14} onPress={() => go('engine')}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={[styles.signalIcon, { backgroundColor: pendingSignals.length ? C.greenBg : C.surfaceAlt }]}>
            <Icon name="pulse" size={17} color={pendingSignals.length ? C.greenBright : C.textSub} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[T.h3]} numberOfLines={1}>
              {pendingSignals.length ? t('engine.pending', { n: pendingSignals.length }) : t('engine.noSignals')}
            </Text>
            <Text style={[T.meta, { fontSize: 10.5, marginTop: 2 }]} numberOfLines={1}>
              {t('engine.subtitle')}
            </Text>
          </View>
          <Icon name="chevronRight" size={16} color={C.textFaint} />
        </View>
      </Card>

      {/* 관심 종목 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('home.watchlist').toUpperCase()} right={t('home.refreshQuotes')} onRight={refreshQuotes} />
        <Card pad={0}>
          {watchSymbols.map((sym, i) => {
            const q = market?.quotes[sym];
            const positive = (q?.changePct ?? 0) >= 0;
            return (
              <View key={sym}>
                {i > 0 ? <Divider style={{ marginLeft: 14 }} /> : null}
                <Pressable
                  onPress={() => openDetail(sym)}
                  focusable={false}
                  accessibilityLabel={`${sym} detail`}
                  style={styles.watchRow}
                >
                  <View style={{ width: 74, flexShrink: 0 }}>
                    <Text style={[T.h3, { fontSize: 14 }]} numberOfLines={1}>
                      {sym}
                    </Text>
                    <Text style={[T.meta, { fontSize: 9.5, marginTop: 1 }]} numberOfLines={1}>
                      {q?.name ?? ''}
                    </Text>
                  </View>
                  <View style={{ width: 58, height: 24 }}>
                    {q ? (
                      <Sparkline values={q.closes.slice(-30)} color={positive ? C.green : C.red} height={24} strokeWidth={1.4} fill={false} />
                    ) : null}
                  </View>
                  <View style={{ flex: 1, alignItems: 'flex-end', minWidth: 0 }}>
                    <Text style={[T.numSm, { fontSize: 14 }]} numberOfLines={1}>
                      {q ? fmtUsdPrice(q.price) : '—'}
                    </Text>
                    <Text style={[T.meta, { fontSize: 10, color: positive ? C.greenBright : C.redBright }]} numberOfLines={1}>
                      {q ? fmtPct(q.changePct) : '—'}
                    </Text>
                  </View>
                </Pressable>
              </View>
            );
          })}
        </Card>
      </View>

      {/* 보유 포지션 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('home.positions').toUpperCase()} />
        {empty ? (
          <Card pad={16}>
            <Text style={[T.h3]}>{t('home.emptyTitle')}</Text>
            <Text style={[T.bodySm, { marginTop: 6, lineHeight: 19 }]}>{t('home.emptyBody')}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 13 }}>
              <Btn
                label={t('home.scanNow')}
                variant="green"
                small
                onPress={() => {
                  go('engine');
                  void scan(true);
                }}
                disabled={scanning}
                icon="pulse"
              />
              <Btn label={t('home.loadDemo')} variant="outline" small onPress={loadSample} />
            </View>
            <Text style={[T.meta, { fontSize: 10, marginTop: 9 }]}>{t('home.sampleNote')}</Text>
          </Card>
        ) : (
          <>
            {/* 종목별 보유 비중 도넛 — 누르면 가운데 표시가 그 종목으로 바뀐다 */}
            <Card pad={16} style={{ marginBottom: 10 }}>
              <PositionsDonut rows={positionRows} currency={currency} />
            </Card>
            <Card pad={0}>
            {positionRows.map((row, i) => {
              const p = row.position;
              const pos = row.pnlPct >= 0;
              return (
                <View key={p.id}>
                  {i > 0 ? <Divider style={{ marginLeft: 14 }} /> : null}
                  <Pressable
                    onPress={() => openDetail(p.ticker)}
                    focusable={false}
                    accessibilityLabel={`${p.ticker} detail`}
                    style={styles.posRow}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={[T.h3, { fontSize: 14 }]} numberOfLines={1}>
                          {p.ticker}
                        </Text>
                        <Pill
                          label={t(TRACK_LABEL_KEY[p.track] ?? p.track)}
                          tone={
                            p.track === 'LONG_400X' ? 'green' : p.track === 'CRASH_BOUNCE' ? 'blue' : p.track === 'PANDEMIC_VACCINE' ? 'purple' : 'gold'
                          }
                          size="xs"
                        />
                      </View>
                      <Text style={[T.meta, { fontSize: 10, marginTop: 3 }]} numberOfLines={1}>
                        {t('home.shares')} {p.shares.toFixed(2)} · {t('home.avg')} {fmtUsdPrice(p.entryPrice)}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
                      <Text style={[T.numSm, { fontSize: 13 }]} numberOfLines={1}>
                        {fmtMoney(row.value, currency)}
                      </Text>
                      <Text style={[T.meta, { fontSize: 10, color: pos ? C.greenBright : C.redBright }]} numberOfLines={1}>
                        {fmtPct(row.pnlPct)}
                      </Text>
                    </View>
                    <Icon name="chevronRight" size={13} color={C.textFaint} />
                  </Pressable>
                </View>
              );
            })}
          </Card>
          </>
        )}
      </View>

      {market?.offline ? (
        <Text style={[T.meta, { fontSize: 10.5, marginTop: 12, color: C.amberBright }]}>{t('quotes.offline')}</Text>
      ) : null}

      <Text style={[T.meta, { fontSize: 10, lineHeight: 15, marginTop: 18, color: C.textFaint, textAlign: 'center' }]}>
        {t('disclaimer.short')}
      </Text>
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
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  wordmark: {
    fontFamily: FONT.tech,
    fontSize: 24,
    letterSpacing: -0.6,
    color: C.text,
    ...(Platform.OS === 'web' ? {} : {}),
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
  },
  hero: {},
  duo: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
    alignItems: 'stretch',
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  legendDot: { width: 7, height: 7, borderRadius: 2 },
  waterStep: {
    flex: 1,
    minWidth: 0,
    backgroundColor: C.surfaceAlt,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: S.radiusSm,
    padding: 11,
  },
  arrowCol: { justifyContent: 'center', alignItems: 'center', width: 14 },
  signalIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  watchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  posRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 11 },
});
