import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { C, FONT, T } from '../theme';
import { useI18n } from '../i18n';
import { fmtMoney } from '../lib/format';

/**
 * 보유 비중 도넛 — 종목별 평가액 비중을 한 바퀴로 보여 준다.
 *
 * 구루픽 '섹터 비중' 카드와 같은 구성이다:
 *   · 카드 상단 좌측 제목 · 우측 보조 텍스트(보유 종목 수)
 *   · 조각 사이에 얇은 틈을 둔 멀티컬러 도넛, 가운데는 선택한 종목의 비중 %·평가액
 *   · 아래 2열 레전드 — 점·티커·% (상위 7개 + '기타')
 * 도넛 조각이나 레전드를 누르면 가운데 표시가 그 종목으로 바뀐다.
 * 추가 네이티브 의존성 없이 이미 쓰고 있는 react-native-svg 만 쓴다.
 */

/** 도넛 조각 색 — 어두운 카드 위에서 서로 구분되는 8색(구루픽 팔레트 계열). */
const SLICE_COLORS = ['#A78BFA', '#EF4444', '#F5B731', '#3B82F6', '#EC4899', '#14B8A6', '#22C55E', '#94A3B8'];
const OTHER_COLOR = C.slate;
const MAX_SLICES = 7;
/** 좁은 폰(320pt)에서도 카드 안에 들어오도록 화면 너비에 맞춰 줄인다. */
const DONUT_MAX = 196;
const DONUT_MIN = 148;
const STROKE = 24;
const GAP_PX = 3;

export interface DonutRow {
  position: { ticker: string; shares: number; entryPrice: number };
  price: number;
  value: number;
  pnlPct: number;
}

interface Slice {
  key: string;
  label: string;
  value: number;
  pct: number;
  color: string;
  count: number;
}

export function PositionsDonut({ rows, currency }: { rows: DonutRow[]; currency: 'USD' | 'KRW' }) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<string | null>(null);
  const { width } = useWindowDimensions();
  const SIZE = Math.round(Math.max(DONUT_MIN, Math.min(DONUT_MAX, width * 0.545)));
  const STROKE_PX = Math.round(STROKE * (SIZE / DONUT_MAX));
  const RADIUS = (SIZE - STROKE_PX) / 2 - 2;
  const CIRC = 2 * Math.PI * RADIUS;

  const { slices, tickerCount } = useMemo(() => {
    // 같은 종목이 여러 트랙에 있어도 한 조각으로 합친다.
    const byTicker = new Map<string, { value: number; count: number }>();
    for (const row of rows) {
      if (!(row.value > 0)) continue;
      const ticker = row.position.ticker;
      const prev = byTicker.get(ticker);
      byTicker.set(ticker, { value: (prev?.value ?? 0) + row.value, count: (prev?.count ?? 0) + 1 });
    }
    const sorted = [...byTicker.entries()].sort((a, b) => b[1].value - a[1].value);
    const sum = sorted.reduce((s, [, v]) => s + v.value, 0);
    const head = sorted.slice(0, MAX_SLICES);
    const tail = sorted.slice(MAX_SLICES);
    const out: Slice[] = head.map(([ticker, v], i) => ({
      key: ticker,
      label: ticker,
      value: v.value,
      pct: sum > 0 ? (v.value / sum) * 100 : 0,
      color: SLICE_COLORS[i % SLICE_COLORS.length],
      count: v.count,
    }));
    if (tail.length) {
      const otherValue = tail.reduce((s, [, v]) => s + v.value, 0);
      out.push({
        key: '__other__',
        label: t('home.other'),
        value: otherValue,
        pct: sum > 0 ? (otherValue / sum) * 100 : 0,
        color: OTHER_COLOR,
        count: tail.length,
      });
    }
    return { slices: out, tickerCount: sorted.length };
  }, [rows, t]);

  if (!slices.length) {
    return (
      <View style={styles.emptyWrap}>
        <Text style={[T.bodySm, { color: C.textSub }]}>{t('home.noPositions')}</Text>
      </View>
    );
  }

  const active = slices.find((s) => s.key === picked) ?? slices[0];

  return (
    <View>
      <View style={styles.head}>
        <Text style={[T.h3, { fontSize: 15 }]} numberOfLines={1}>
          {t('home.weightTitle')}
        </Text>
        <Text style={[T.meta, { fontSize: 11, color: C.textSub }]} numberOfLines={1}>
          {t('home.holdingsCount', { n: tickerCount })}
        </Text>
      </View>

      <View style={[styles.donutWrap, { width: SIZE, height: SIZE }]}>
        <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
          <G rotation={-90} originX={SIZE / 2} originY={SIZE / 2}>
            {/* 바탕 링 — 조각 사이 틈이 배경처럼 보이게 */}
            <Circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" stroke={C.surfaceHi} strokeWidth={STROKE_PX} />
            {slices.map((s, i) => {
              const start = slices.slice(0, i).reduce((acc, x) => acc + (x.pct / 100) * CIRC, 0);
              const arc = (s.pct / 100) * CIRC;
              const gap = slices.length > 1 ? Math.min(GAP_PX, arc * 0.4) : 0;
              const dash = Math.max(arc - gap, 0.5);
              const dim = picked !== null && picked !== s.key;
              return (
                <Circle
                  key={s.key}
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={RADIUS}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={STROKE_PX}
                  strokeDasharray={`${dash} ${CIRC - dash}`}
                  strokeDashoffset={-(start + gap / 2)}
                  opacity={dim ? 0.42 : 1}
                  onPress={() => setPicked(s.key)}
                />
              );
            })}
          </G>
        </Svg>

        <View style={[styles.center, { paddingHorizontal: Math.round(SIZE * 0.17) }]} pointerEvents="none">
          <Text style={[T.meta, { fontSize: 12, color: C.textSub }]} numberOfLines={1}>
            {active.label}
          </Text>
          <Text
            style={[styles.centerPct, { fontSize: Math.round(SIZE * 0.153), lineHeight: Math.round(SIZE * 0.184) }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {fmtPct1(active.pct)}
          </Text>
          <Text style={[T.meta, { fontSize: 11.5, color: C.textSub }]} numberOfLines={1}>
            {fmtMoney(active.value, currency)}
          </Text>
        </View>
      </View>

      <View style={styles.legend}>
        {slices.map((s) => {
          const on = s.key === active.key;
          return (
            <Pressable
              key={s.key}
              onPress={() => setPicked(s.key)}
              focusable={false}
              accessibilityLabel={`${s.label} ${fmtPct1(s.pct)}`}
              style={({ pressed }) => [styles.legendItem, pressed ? { opacity: 0.65 } : null]}
            >
              <View style={[styles.legendDot, { backgroundColor: s.color }]} />
              <Text
                style={[T.bodySm, { flex: 1, minWidth: 0, color: on ? C.text : C.textSub, fontWeight: on ? '700' : '500' }]}
                numberOfLines={1}
              >
                {s.label}
              </Text>
              <Text style={[styles.legendPct, { color: on ? C.text : C.textSub }]} numberOfLines={1}>
                {fmtPct1(s.pct)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[T.meta, { fontSize: 10, lineHeight: 15, marginTop: 10, color: C.textFaint }]}>
        {t('home.weightNote')}
      </Text>
    </View>
  );
}

function fmtPct1(pct: number): string {
  if (!Number.isFinite(pct)) return '—';
  const rounded = Math.round(pct * 10) / 10;
  return `${rounded.toFixed(1)}%`;
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  donutWrap: { alignSelf: 'center', marginTop: 10 },
  center: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerPct: {
    fontFamily: FONT.tech,
    fontWeight: '800',
    letterSpacing: -0.6,
    color: C.text,
    marginTop: 1,
    marginBottom: 2,
  },
  legend: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 14, rowGap: 9 },
  legendItem: { flexDirection: 'row', alignItems: 'center', width: '50%', paddingRight: 10, gap: 6 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendPct: { fontFamily: FONT.techSemi, fontSize: 12.5, fontWeight: '700' },
  emptyWrap: { paddingVertical: 10 },
});
