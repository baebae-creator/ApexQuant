import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';
import { C, S, T } from '../theme';
import { useI18n } from '../i18n';
import { configFor, useStore } from '../store';
import { padBottomOf, useSafeInsets } from '../lib/insets';
import { fmtMoney, fmtPct, fmtUsdPrice } from '../lib/format';
import { BY_TICKER, SECTOR_LABEL_KEY } from '../data/universe';
import {
  BitcoinCyclePolicy,
  DynamicSectorLeaderTracker,
  LeadStockScorer,
} from '../engine/tripleEngine';
import { buildRecords } from '../lib/strategy';
import { Btn, Divider, Pill } from './UI';
import { Icon } from './Icon';

type Range = '1M' | '3M' | '1Y';
const RANGE_DAYS: Record<Range, number> = { '1M': 21, '3M': 63, '1Y': 252 };

const CW = 320;
const CH = 168;
const PAD_L = 4;
const PAD_R = 46;
const PAD_T = 10;
const PAD_B = 26;
const PLOT_W = CW - PAD_L - PAD_R;
const PLOT_H = CH - PAD_T - PAD_B;

/** 종목 상세 · 가격 차트 — 홈·엔진의 종목 행을 누르면 열린다. */
export function StockDetailModal() {
  const {
    detailTicker,
    closeDetail,
    market,
    state,
    pendingSignals,
    executeSignal,
    paperBuy,
  } = useStore();
  const { t } = useI18n();
  const insets = useSafeInsets();
  const { height: winH } = useWindowDimensions();
  const [range, setRange] = useState<Range>('3M');

  const ticker = detailTicker;
  const seed = ticker ? BY_TICKER[ticker] : undefined;
  const quote = ticker ? market?.quotes[ticker] ?? null : null;
  const scanned = ticker ? state.scan?.candidates.find((c) => c.ticker === ticker) ?? null : null;
  // 스캔 전에도 같은 스코어러 공식으로 모멘텀·우량성을 계산해 보여 준다.
  const liveScore = useMemo(() => {
    if (scanned || !market || !ticker) return null;
    try {
      const cfg = configFor(state);
      const records = buildRecords(market);
      const tracker = new DynamicSectorLeaderTracker(cfg);
      tracker.updateFromRecords(records);
      const rec = records.find((r) => r.ticker === ticker);
      return rec ? new LeadStockScorer(cfg, tracker).scoreRecord(rec) : null;
    } catch {
      return null;
    }
  }, [scanned, market, ticker, state]);
  const candidate = scanned ?? liveScore;
  const held = ticker ? state.book.positions.filter((p) => p.ticker === ticker) : [];
  const shares = held.reduce((s, p) => s + p.shares, 0);
  const heldValue = held.reduce((s, p) => s + p.shares * p.entryPrice, 0);
  const avgEntry = shares > 0 ? heldValue / shares : 0;
  const pending = ticker ? pendingSignals.find((s) => s.ticker === ticker) ?? null : null;

  const price = quote?.price ?? 0;
  const fair = quote ? (quote.ma200 > 0 ? quote.ma200 * 1.08 : price) : 0;
  const peak = quote?.peak1y ?? 0;
  const drawdown = peak > 0 ? ((price - peak) / peak) * 100 : 0;
  const discountNow = fair > 0 ? ((fair - price) / fair) * 100 : 0;
  const longNeed = state.tuning.discountPct * 100;
  const longEligible = discountNow >= longNeed;
  const moat = seed?.coreMoatIntact ?? true;
  const quality = candidate?.qualityScore ?? (moat ? 60 : 45);
  const bounceNeed = state.tuning.crashDrawdownPct * 100;
  const bounceEligible = drawdown <= bounceNeed && quality >= 70 && moat;
  const btcAction = useMemo(() => new BitcoinCyclePolicy().getActionForYear(new Date().getFullYear()), []);
  const isBtc = !!seed && (seed.assetClass === 'CRYPTO_BTC' || seed.ticker === 'IBIT');

  const open = !!ticker;
  const soldOut = price <= 0;

  return (
    <Modal transparent visible={open} animationType="slide" onRequestClose={closeDetail}>
      <View style={styles.backdrop}>
        <Pressable style={{ flex: 1 }} onPress={closeDetail} focusable={false} accessibilityLabel={t('detail.close')} />
        <View
          style={[styles.sheet, { maxHeight: Math.max(320, winH - insets.top - 24), paddingBottom: padBottomOf(insets.bottom) }]}
          nativeID="aq-detail-sheet"
        >
          <View style={styles.grabber} />
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 14 }}>
            {/* 헤더 */}
            <View style={styles.header}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={[T.display, { fontSize: 26 }]} numberOfLines={1}>
                    {ticker}
                  </Text>
                  {seed ? (
                    <Pill
                      label={t(SECTOR_LABEL_KEY[seed.sector] ?? seed.sector)}
                      tone={seed.sector === 'VACCINE_BIO' ? 'purple' : 'neutral'}
                      size="xs"
                    />
                  ) : null}
                </View>
                <Text style={[T.meta, { fontSize: 11.5, marginTop: 2 }]} numberOfLines={1}>
                  {seed?.name ?? quote?.name ?? ''}
                </Text>
              </View>
              <Pressable onPress={closeDetail} focusable={false} accessibilityLabel={t('detail.close')} style={styles.closeBtn}>
                <Icon name="x" size={15} color={C.textSub} />
              </Pressable>
            </View>

            {/* 가격 */}
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, marginTop: 10 }}>
              <Text style={[T.numLg, { fontSize: 30 }]} numberOfLines={1}>
                {soldOut ? '—' : fmtUsdPrice(price)}
              </Text>
              {quote ? (
                <Text
                  style={[
                    T.bodySm,
                    { color: quote.changePct >= 0 ? C.greenBright : C.redBright, fontWeight: '700', marginBottom: 4 },
                  ]}
                  numberOfLines={1}
                >
                  {fmtPct(quote.changePct)}
                </Text>
              ) : null}
              <View style={{ flex: 1 }} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 5 }}>
                <View
                  style={[
                    styles.dot,
                    { backgroundColor: !quote ? C.textFaint : quote.source === 'yahoo' ? C.green : C.amber },
                  ]}
                />
                <Text style={[T.meta, { fontSize: 9.5 }]} numberOfLines={1}>
                  {!quote
                    ? t('detail.noQuote')
                    : quote.source === 'yahoo'
                      ? t('engine.liveAt', { time: hhmmss(market?.fetchedAt ?? quote.asOf) })
                      : t('engine.offlineData')}
                </Text>
              </View>
            </View>

            {shares > 0 ? (
              <Text style={[T.meta, { fontSize: 10.5, marginTop: 4, color: C.gold }]} numberOfLines={1}>
                {t('detail.held', { shares: shares.toFixed(2), price: fmtUsdPrice(avgEntry) })}
              </Text>
            ) : null}

            {/* 차트 */}
            <View style={styles.chartCard}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={[T.micro, { fontSize: 9 }]}>{t('detail.chart').toUpperCase()}</Text>
                <View style={styles.rangeRow}>
                  {(['1M', '3M', '1Y'] as Range[]).map((r) => {
                    const on = range === r;
                    return (
                      <Pressable
                        key={r}
                        onPress={() => setRange(r)}
                        focusable={false}
                        accessibilityLabel={t(r === '1M' ? 'detail.range1m' : r === '3M' ? 'detail.range3m' : 'detail.range1y')}
                        accessibilityState={{ selected: on }}
                        style={[styles.rangeBtn, on && styles.rangeBtnOn]}
                      >
                        <Text style={{ fontSize: 10, fontWeight: '700', color: on ? C.text : C.textFaint }}>
                          {t(r === '1M' ? 'detail.range1m' : r === '3M' ? 'detail.range3m' : 'detail.range1y')}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {quote && quote.closes.length >= 2 ? (
                <PriceChart
                  values={quote.closes.slice(-RANGE_DAYS[range])}
                  asOf={quote.asOf}
                  ma200={quote.ma200}
                  entry={avgEntry}
                  prevHigh={quote.prevHigh}
                />
              ) : (
                <Text style={[T.bodySm, { marginTop: 16, lineHeight: 19 }]}>{t('detail.noQuote')}</Text>
              )}

              {quote ? (
                <View style={styles.legendRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <View style={[styles.legendLine, { backgroundColor: C.blue }]} />
                    <Text style={[T.meta, { fontSize: 9.5 }]}>
                      {t('detail.ma200')} {fmtUsdPrice(quote.ma200)}
                    </Text>
                  </View>
                  {avgEntry > 0 ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <View style={[styles.legendLine, { backgroundColor: C.gold }]} />
                      <Text style={[T.meta, { fontSize: 9.5 }]}>
                        {t('detail.entry')} {fmtUsdPrice(avgEntry)}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>

            {/* 핵심 지표 */}
            <Text style={[T.micro, { fontSize: 9, marginTop: 14 }]}>{t('detail.metrics').toUpperCase()}</Text>
            <View style={styles.metricGrid}>
              <Metric label={t('detail.high52')} value={quote ? fmtUsdPrice(quote.peak1y) : '—'} />
              <Metric
                label={t('detail.drawdown')}
                value={quote ? fmtPct(drawdown, 1) : '—'}
                color={drawdown < 0 ? C.redBright : C.text}
              />
              <Metric label={t('detail.rsi')} value={quote ? quote.rsi14.toFixed(1) : '—'} />
              <Metric label={t('detail.ma200')} value={quote ? fmtUsdPrice(quote.ma200) : '—'} />
              <Metric label={t('detail.fairValue')} value={quote ? fmtUsdPrice(fair) : '—'} />
              <Metric
                label={`${t('detail.momentum')} · ${t('detail.quality')}`}
                value={candidate ? `${candidate.growthMomentumScore.toFixed(1)} · ${candidate.qualityScore.toFixed(0)}` : '—'}
              />
            </View>

            {/* 진입 조건 */}
            <View style={styles.gateBox}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={[T.micro, { fontSize: 9 }]}>{t('detail.eligibility').toUpperCase()}</Text>
                <Pill
                  label={longEligible || bounceEligible ? t('detail.eligible') : t('detail.waiting')}
                  tone={longEligible || bounceEligible ? 'green' : 'neutral'}
                  size="xs"
                />
              </View>
              <GateLine on={longEligible} text={t('detail.longGate', { need: `${Math.round(longNeed)}%`, now: `${discountNow.toFixed(1)}%` })} />
              <GateLine
                on={bounceEligible}
                text={t('detail.bounceGate', { need: `${Math.round(bounceNeed)}%`, now: `${drawdown.toFixed(1)}%` })}
              />
              {!bounceEligible ? (
                <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 3, color: C.textFaint, paddingLeft: 14 }]}>
                  {t('detail.bounceQuality')}
                </Text>
              ) : null}
              {isBtc ? (
                <Text style={[T.meta, { fontSize: 9.5, marginTop: 6, color: state.tuning.btcCycleGate ? C.redBright : C.textSub }]}>
                  {t('detail.btcGate', { year: new Date().getFullYear(), action: t(`btc.${btcAction}`) })}
                </Text>
              ) : null}
            </View>

            {/* 빠른 실행 */}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
              {pending ? (
                <Btn
                  label={t('detail.execute')}
                  variant="green"
                  icon="pulse"
                  style={{ flex: 1 }}
                  onPress={async () => {
                    await executeSignal(pending.id);
                    closeDetail();
                  }}
                />
              ) : (
                <Btn
                  label={t('detail.paperBuy', { amount: fmtMoney(Math.min(1_000, state.book.cash), state.currency) })}
                  variant="green"
                  icon="arrowUp"
                  style={{ flex: 1 }}
                  disabled={soldOut || state.book.cash < 10}
                  onPress={() => paperBuy(ticker!)}
                />
              )}
            </View>
            <Text style={[T.meta, { fontSize: 9, lineHeight: 13, marginTop: 8, textAlign: 'center', color: C.textFaint }]}>
              {t('disclaimer.short')}
            </Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function Metric({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={styles.metric}>
      <Text style={[T.meta, { fontSize: 9 }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[T.numSm, { fontSize: 13.5, marginTop: 2, color: color ?? C.text }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function GateLine({ on, text }: { on: boolean; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 5 }}>
      <View style={[styles.gateDot, { backgroundColor: on ? C.greenBright : C.textFaint }]} />
      <Text style={[T.meta, { fontSize: 9.5, lineHeight: 13.5, flex: 1, color: on ? C.text : C.textSub }]}>{text}</Text>
    </View>
  );
}

function hhmmss(ts: number): string {
  const d = new Date(ts);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}

/** 실제 일봉 종가로 그리는 가격 차트 + 200MA·진입가 점선. */
function PriceChart({
  values,
  asOf,
  ma200,
  entry,
  prevHigh,
}: {
  values: number[];
  asOf: number;
  ma200: number;
  entry: number;
  prevHigh: number;
}) {
  const clean = values.filter((v) => Number.isFinite(v) && v > 0);
  if (clean.length < 2) return <View style={{ height: CH }} />;

  const extra: number[] = [];
  if (ma200 > 0) extra.push(ma200);
  if (entry > 0) extra.push(entry);
  const minRaw = Math.min(...clean, ...extra);
  const maxRaw = Math.max(...clean, ...extra);
  const pad = (maxRaw - minRaw || maxRaw * 0.02 || 1) * 0.06;
  const min = minRaw - pad;
  const max = maxRaw + pad;
  const span = max - min || 1;

  const x = (i: number) => PAD_L + (i / (clean.length - 1)) * PLOT_W;
  const y = (v: number) => PAD_T + (1 - (v - min) / span) * PLOT_H;

  const pts = clean.map((v, i) => `${x(i).toFixed(2)},${y(v).toFixed(2)}`);
  const line = `M${pts.join(' L')}`;
  const area = `${line} L${x(clean.length - 1).toFixed(2)},${PAD_T + PLOT_H} L${PAD_L},${PAD_T + PLOT_H} Z`;

  const up = clean[clean.length - 1] >= clean[0];
  const color = up ? C.green : C.red;
  const start = new Date(asOf - (clean.length - 1) * 86_400_000);
  const end = new Date(asOf);
  const dateLabel = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;

  return (
    <Svg width="100%" height={CH} viewBox={`0 0 ${CW} ${CH}`}>
      <Defs>
        <LinearGradient id="detail-fill" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={color} stopOpacity="0.26" />
          <Stop offset="1" stopColor={color} stopOpacity="0" />
        </LinearGradient>
      </Defs>

      {/* 가로 기준선 */}
      {[0.25, 0.5, 0.75].map((f) => (
        <Line
          key={f}
          x1={PAD_L}
          x2={PAD_L + PLOT_W}
          y1={PAD_T + PLOT_H * f}
          y2={PAD_T + PLOT_H * f}
          stroke="rgba(255,255,255,0.05)"
          strokeWidth={1}
        />
      ))}

      <Path d={area} fill="url(#detail-fill)" />
      <Path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

      {/* 200일선 점선 */}
      {ma200 > 0 && ma200 >= min && ma200 <= max ? (
        <>
          <Line
            x1={PAD_L}
            x2={PAD_L + PLOT_W}
            y1={y(ma200)}
            y2={y(ma200)}
            stroke={C.blue}
            strokeWidth={1}
            strokeDasharray="5 4"
            opacity={0.9}
          />
          <SvgText x={PAD_L + PLOT_W + 4} y={y(ma200) + 3} fontSize="8" fill={C.blue}>
            200MA
          </SvgText>
        </>
      ) : null}

      {/* 보유 진입가 점선 */}
      {entry > 0 && entry >= min && entry <= max ? (
        <>
          <Line
            x1={PAD_L}
            x2={PAD_L + PLOT_W}
            y1={y(entry)}
            y2={y(entry)}
            stroke={C.gold}
            strokeWidth={1}
            strokeDasharray="2 3"
            opacity={0.95}
          />
          <SvgText x={PAD_L + PLOT_W + 4} y={y(entry) + 3} fontSize="8" fill={C.gold}>
            {`E ${Math.round(entry)}`}
          </SvgText>
        </>
      ) : null}

      {/* 현재가 */}
      <Circle cx={x(clean.length - 1)} cy={y(clean[clean.length - 1])} r={3.2} fill={color} />
      <Circle cx={x(clean.length - 1)} cy={y(clean[clean.length - 1])} r={6.5} fill={color} opacity={0.18} />

      {/* 가격 눈금(위/아래) */}
      <SvgText x={PAD_L + PLOT_W + 4} y={PAD_T + 8} fontSize="8" fill={C.textFaint}>
        {`$${Math.round(maxRaw)}`}
      </SvgText>
      <SvgText x={PAD_L + PLOT_W + 4} y={PAD_T + PLOT_H} fontSize="8" fill={C.textFaint}>
        {`$${Math.round(minRaw)}`}
      </SvgText>

      {/* 날짜 */}
      <SvgText x={PAD_L} y={CH - 8} fontSize="8.5" fill={C.textFaint}>
        {dateLabel(start)}
      </SvgText>
      <SvgText x={PAD_L + PLOT_W} y={CH - 8} fontSize="8.5" fill={C.textFaint} textAnchor="end">
        {dateLabel(end)}
      </SvgText>
      {prevHigh > 0 ? (
        <SvgText x={PAD_L + PLOT_W / 2} y={CH - 8} fontSize="8" fill={C.textFaint} textAnchor="middle">
          {`${clean.length}d`}
        </SvgText>
      ) : null}
    </Svg>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: C.scrim },
  sheet: {
    backgroundColor: C.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: C.borderStrong,
    paddingTop: 8,
    paddingHorizontal: S.screenX,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  grabber: { width: 38, height: 4, borderRadius: 2, backgroundColor: C.surfaceHi, alignSelf: 'center', marginBottom: 10 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.surfaceAlt,
    borderWidth: 1,
    borderColor: C.border,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  chartCard: {
    marginTop: 12,
    padding: 11,
    borderRadius: S.radiusSm,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
  },
  rangeRow: { flexDirection: 'row', gap: 3, backgroundColor: C.surfaceAlt, borderRadius: S.pill, padding: 2 },
  rangeBtn: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: S.pill },
  rangeBtnOn: { backgroundColor: C.surfaceHi },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 6, flexWrap: 'wrap' },
  legendLine: { width: 12, height: 1.5, borderRadius: 1 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  metric: {
    width: '31.5%',
    flexGrow: 1,
    minWidth: 92,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  gateBox: {
    marginTop: 12,
    padding: 11,
    borderRadius: S.radiusSm,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
  },
  gateDot: { width: 6, height: 6, borderRadius: 3, marginTop: 4 },
});
