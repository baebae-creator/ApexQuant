import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { C, S, T } from '../theme';

/** 작은 영역 그래프 — 값 배열을 0~100 좌표로 정규화한다. */
export function Sparkline({
  values,
  color = C.green,
  height = 46,
  strokeWidth = 1.8,
  fill = true,
}: {
  values: number[];
  color?: string;
  height?: number;
  strokeWidth?: number;
  fill?: boolean;
}) {
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length < 2) {
    return <View style={{ height }} />;
  }
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min || 1;
  const pts = clean.map((v, i) => {
    const x = (i / (clean.length - 1)) * 100;
    const y = 34 - ((v - min) / span) * 30;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  const line = `M${pts.join(' L')}`;
  const area = `${line} L100,36 L0,36 Z`;
  const id = `spark-${Math.round(hash(values.join(','))) % 100000}`;
  return (
    <Svg width="100%" height={height} viewBox="0 0 100 36" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={color} stopOpacity="0.28" />
          <Stop offset="1" stopColor={color} stopOpacity="0" />
        </LinearGradient>
      </Defs>
      {fill ? <Path d={area} fill={`url(#${id})`} /> : null}
      <Path d={line} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  );
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

/** 트랙 배분 스택 바. 0 인 트랙은 건너뛴다. */
export function AllocationBar({
  segments,
  height = 12,
}: {
  segments: { value: number; color: string }[];
  height?: number;
}) {
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0) || 1;
  const visible = segments.filter((s) => s.value > 0);
  return (
    <View style={[styles.stack, { height, borderRadius: height / 2 }]}>
      {visible.length === 0 ? (
        <View style={{ flex: 1, backgroundColor: C.surfaceHi }} />
      ) : (
        visible.map((s, i) => (
          <View
            key={i}
            style={{
              flex: Math.max(0.001, s.value / total),
              backgroundColor: s.color,
              marginRight: i === visible.length - 1 ? 0 : 2,
              borderRadius: 4,
            }}
          />
        ))
      )}
    </View>
  );
}

/** 연도별 수익률 막대 — 0 을 가운데 두고 위/아래로. */
export function AnnualBars({
  data,
  height = 96,
}: {
  data: { year: number; pct: number }[];
  height?: number;
}) {
  const maxAbs = Math.max(...data.map((d) => Math.abs(d.pct)), 10);
  return (
    <View>
      <View style={[styles.bars, { height }]}>
        {data.map((d) => {
          const up = d.pct >= 0;
          const h = Math.max(3, (Math.abs(d.pct) / maxAbs) * (height / 2 - 12));
          return (
            <View key={d.year} style={styles.barCol}>
              <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center' }}>
                {up ? (
                  <Text style={[styles.barVal, { color: C.greenBright }]}>{d.pct.toFixed(0)}</Text>
                ) : null}
                <View
                  style={{
                    width: '62%',
                    height: up ? h : 2,
                    backgroundColor: up ? C.green : 'transparent',
                    borderTopLeftRadius: 3,
                    borderTopRightRadius: 3,
                  }}
                />
              </View>
              <View style={{ height: 1, backgroundColor: C.borderStrong, alignSelf: 'stretch' }} />
              <View style={{ flex: 1, justifyContent: 'flex-start', alignItems: 'center' }}>
                <View
                  style={{
                    width: '62%',
                    height: up ? 2 : h,
                    backgroundColor: up ? 'transparent' : C.red,
                    borderBottomLeftRadius: 3,
                    borderBottomRightRadius: 3,
                  }}
                />
                {!up ? <Text style={[styles.barVal, { color: C.redBright }]}>{d.pct.toFixed(0)}</Text> : null}
              </View>
            </View>
          );
        })}
      </View>
      <View style={styles.yearRow}>
        {data.map((d) => (
          <Text key={d.year} style={styles.year}>
            {String(d.year).slice(2)}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** 섹터 RS 점수 가로 막대. 1위/2위 색을 다르게. */
export function SectorBars({
  scores,
  leader,
  runnerUp,
  labelOf,
}: {
  scores: Record<string, number>;
  leader: string | null;
  runnerUp: string | null;
  labelOf: (sector: string) => string;
}) {
  const rows = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const max = rows.length ? Math.max(...rows.map((r) => r[1]), 1) : 1;
  return (
    <View style={{ gap: 7 }}>
      {rows.slice(0, 12).map(([sector, score]) => {
        const on = sector === leader;
        const second = sector === runnerUp;
        const color = on ? C.green : second ? C.blue : C.slate;
        return (
          <View key={sector} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={[T.meta, { width: 104, color: on ? C.text : C.textSub }]} numberOfLines={1}>
              {labelOf(sector)}
            </Text>
            <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: C.surfaceAlt, overflow: 'hidden' }}>
              <View style={{ width: `${Math.max(3, (score / max) * 100)}%`, height: 6, backgroundColor: color }} />
            </View>
            <Text style={[T.numSm, { width: 40, textAlign: 'right', fontSize: 13, color: on ? C.greenBright : C.textSub }]}>
              {score.toFixed(1)}
            </Text>
          </View>
        );
      })}
      {rows.length === 0 ? <Text style={[T.meta, { color: C.textFaint }]}>—</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { flexDirection: 'row', overflow: 'hidden', backgroundColor: C.surfaceAlt },
  bars: { flexDirection: 'row', alignItems: 'stretch', gap: 3 },
  barCol: { flex: 1, minWidth: 0 },
  barVal: { fontSize: 8.5, fontWeight: '700', marginVertical: 1 },
  yearRow: { flexDirection: 'row', gap: 3, marginTop: 4 },
  year: { flex: 1, textAlign: 'center', fontSize: 8, color: C.textFaint },
});
