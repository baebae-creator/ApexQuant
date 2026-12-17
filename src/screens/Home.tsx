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
import { C, FONT, S, T } from '../theme';
import { useI18n } from '../i18n';
import { useStore, type Tab } from '../store';
import { padBottomOf, useSafeInsets } from '../lib/insets';
import { fmtMoney, fmtPct, fmtTimeAgo, fmtUsdPrice } from '../lib/format';
import { pickBi } from '../data/gurus';
import { Card, Divider, Pill, SectionTitle, Btn } from '../components/UI';
import { Icon } from '../components/Icon';
import { Sparkline } from '../components/Charts';
import { BriefingCard } from '../components/BriefingCard';
import { AllocationGauge } from '../components/AllocationGauge';
import { AllocationPicker } from '../components/AllocationPicker';
import { PositionsDonut } from '../components/PositionsDonut';
import { GuruAvatar } from '../components/GuruAvatar';

/**
 * 홈 — 구루 전략 하나만 보여 준다.
 * 총자산 · 따라가는 구루 · 투자 비중 · 배분 게이지 · 보유(구루 북) · 시그널.
 */
export function HomeScreen({ go }: { go: (t: Tab) => void }) {
  const {
    state,
    market,
    marketLoading,
    refreshQuotes,
    nav,
    todayPnl,
    totalReturnPct,
    stockPct,
    regime,
    positionRows,
    pendingSignals,
    scan,
    scanning,
    openDetail,
    guru,
    allocationPct,
  } = useStore();
  const { t, lang } = useI18n();
  const insets = useSafeInsets();
  const currency = state.currency;
  const up = todayPnl >= 0;
  const hist = state.book.navHistory.map((p) => p.v);
  const lastScan = state.scan?.at ?? null;
  // 0주·0달러 유령 줄은 보유로 치지 않는다(전량 매도 뒤에도 '수량 0.00' 줄이 남지 않게).
  const empty = positionRows.length === 0;
  // 관심 종목 = 이 구루의 상위 종목(북 그대로).
  const bookSymbols = guru.holdings.map((h) => h.ticker).slice(0, 12);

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
          <Pressable onPress={() => go('engine')} focusable={false} accessibilityLabel={t('guru.title')}>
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

      {/* 따라가는 구루 */}
      <Card style={{ marginTop: 10 }} pad={15} tone="green" onPress={() => go('engine')}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <Icon name="target" size={15} color={C.greenBright} />
          <Text style={[T.micro, { flex: 1, minWidth: 0 }]} numberOfLines={1}>
            {t('guru.followingTitle').toUpperCase()}
          </Text>
          <Icon name="chevronRight" size={14} color={C.textFaint} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 7 }}>
          <GuruAvatar id={guru.id} name={guru.name} kind={guru.kind} lang={lang} size={46} ring />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[T.h2, { fontSize: 18 }]} numberOfLines={1}>
              {pickBi(guru.name, lang)}
            </Text>
            <Text style={[T.meta, { fontSize: 10.5, marginTop: 1 }]} numberOfLines={1}>
              {guru.fund}
              {guru.reportDate ? ` · ${t('guru.asOf', { date: guru.reportDate })}` : ''}
            </Text>
          </View>
          <Pill label={guru.totalValueLabel} tone="neutral" size="xs" />
          <Pill label={`${allocationPct}%`} tone="green" size="xs" />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 8 }}>
          {guru.holdings.slice(0, 4).map((h) => (
            <Pill key={h.ticker} label={`${h.ticker} ${h.weightPct.toFixed(1)}%`} tone="neutral" size="xs" />
          ))}
          {guru.holdings.length > 4 ? <Pill label={`+${guru.holdings.length - 4}`} tone="outline" size="xs" /> : null}
          {guru.stale ? <Pill label={t('guru.stale')} tone="amber" size="xs" icon="alert" /> : null}
        </View>
      </Card>

      {/* 투자 비중 선택 */}
      <AllocationPicker />

      {/* 자산 배분 게이지 — 주식 / 현금 */}
      <AllocationGauge />

      {/* 시장 온도 (참고) */}
      <View style={styles.duo}>
        <Card style={{ flex: 1 }} pad={13}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={[T.micro, { fontSize: 9.5 }]} numberOfLines={1}>
              {t('home.regimeShort').toUpperCase()}
            </Text>
            <Pill
              label={t(`regime.${regime.regime}`)}
              tone={regime.regime === 'OVERHEAT' ? 'amber' : regime.regime === 'PANIC' ? 'red' : 'green'}
              size="xs"
            />
          </View>
          <Text style={[T.numSm, { marginTop: 7 }]}>{fmtPct(regime.spxVsMa200Pct, 1)}</Text>
          <Text style={[T.meta, { fontSize: 10.5, marginTop: 1 }]} numberOfLines={1}>
            {t('home.spxVs200')}
          </Text>
          <Text style={[T.meta, { fontSize: 10.5, marginTop: 4 }]} numberOfLines={1}>
            {t('home.vix')} {market ? market.vix.price.toFixed(1) : '—'}
          </Text>
        </Card>
        <Card style={{ flex: 1 }} pad={13} tone="blue">
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={[T.micro, { fontSize: 9.5 }]} numberOfLines={1}>
              {t('home.stockNow').toUpperCase()}
            </Text>
            <Icon name="layers" size={13} color={C.blueBright} />
          </View>
          <Text style={[T.numSm, { marginTop: 7 }]} numberOfLines={1}>
            {stockPct.toFixed(1)}%
          </Text>
          <Text style={[T.meta, { fontSize: 10.5, marginTop: 1 }]} numberOfLines={1}>
            {t('home.stockTargetNow', { pct: allocationPct })}
          </Text>
          <Text style={[T.meta, { fontSize: 10, marginTop: 4, lineHeight: 14 }]} numberOfLines={3}>
            {t('home.stockNowBody')}
          </Text>
        </Card>
      </View>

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

      {/* 보유 — 구루 북 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('home.positions').toUpperCase()} />
        {empty ? (
          <Card pad={16}>
            <Text style={[T.h3]}>{t('home.emptyTitle')}</Text>
            <Text style={[T.bodySm, { marginTop: 6, lineHeight: 19 }]}>{t('home.emptyBody', { name: pickBi(guru.name, lang) })}</Text>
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
            </View>
          </Card>
        ) : (
          <>
            <Card pad={16} style={{ marginBottom: 10 }}>
              <PositionsDonut rows={positionRows} currency={currency} />
            </Card>
            <Card pad={0}>
              {positionRows.map((row, i) => {
                const p = row.position;
                const pos = row.pnlPct >= 0;
                const holding = guru.holdings.find((h) => h.ticker === p.ticker);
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
                          {holding ? (
                            <Pill label={t('guru.weightPill', { pct: holding.weightPct.toFixed(1) })} tone="neutral" size="xs" />
                          ) : null}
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

      {/* 이 구루의 북 */}
      <View style={{ marginTop: 18 }}>
        <SectionTitle label={t('home.guruBook').toUpperCase()} right={t('home.refreshQuotes')} onRight={refreshQuotes} />
        <Card pad={0}>
          {bookSymbols.map((sym, i) => {
            const q = market?.quotes[sym];
            const positive = (q?.changePct ?? 0) >= 0;
            const w = guru.holdings.find((h) => h.ticker === sym)?.weightPct ?? 0;
            return (
              <View key={sym}>
                {i > 0 ? <Divider style={{ marginLeft: 14 }} /> : null}
                <Pressable
                  onPress={() => openDetail(sym)}
                  focusable={false}
                  accessibilityLabel={`${sym} detail`}
                  style={styles.watchRow}
                >
                  <View style={{ width: 78, flexShrink: 0 }}>
                    <Text style={[T.h3, { fontSize: 14 }]} numberOfLines={1}>
                      {sym}
                    </Text>
                    <Text style={[T.meta, { fontSize: 9.5, marginTop: 1 }]} numberOfLines={1}>
                      {t('guru.weightPill', { pct: w.toFixed(1) })}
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
