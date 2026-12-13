/** Yahoo 일봉(v8 chart JSON) 읽기·받기. 가격은 분할·배당 조정값으로 바꾼다. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Bars } from './sim';

export function fileFor(dir: string, symbol: string) {
  return join(dir, `${encodeURIComponent(symbol)}.json`);
}

/** v8 chart JSON → 조정 일봉. 값이 비어 있는 날은 건너뛴다. */
export function parseChart(json: any): Bars {
  const r = json?.chart?.result?.[0];
  if (!r?.timestamp) throw new Error('빈 차트 데이터');
  const q = r.indicators.quote[0];
  const adj: (number | null)[] | undefined = r.indicators.adjclose?.[0]?.adjclose;
  const off = Number(r.meta?.gmtoffset ?? -18000);
  const out: Bars = { dates: [], open: [], high: [], low: [], close: [] };
  for (let i = 0; i < r.timestamp.length; i++) {
    const c = q.close[i];
    const o = q.open[i];
    const hi = q.high[i];
    const lo = q.low[i];
    if (c == null || o == null || hi == null || lo == null || c <= 0) continue;
    const f = adj && adj[i] != null ? (adj[i] as number) / c : 1;
    const d = new Date((r.timestamp[i] + off) * 1000).toISOString().slice(0, 10);
    if (out.dates.length && out.dates[out.dates.length - 1] === d) continue;
    out.dates.push(d);
    out.open.push(o * f);
    out.high.push(hi * f);
    out.low.push(lo * f);
    out.close.push(c * f);
  }
  return out;
}

export function loadBars(dir: string, symbol: string): Bars | undefined {
  const p = fileFor(dir, symbol);
  if (!existsSync(p)) return undefined;
  return parseChart(JSON.parse(readFileSync(p, 'utf8')));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 파일 없이 바로 일봉을 받는다(자동매매용). 실패하면 undefined */
export async function fetchBarsLive(symbol: string, from: string): Promise<Bars | undefined> {
  const p1 = Math.floor(Date.parse(from) / 1000);
  const p2 = Math.floor(Date.now() / 1000) + 86_400;
  const qs = `period1=${p1}&period2=${p2}&interval=1d&events=div%2Csplits&includeAdjustedClose=true`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const host = attempt % 2 === 0 ? 'query2' : 'query1';
    try {
      const res = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${qs}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (ApexQuant auto-trade)' },
      });
      if (res.ok) return parseChart(await res.json());
    } catch {
      // 다음 시도
    }
    await sleep(1500 * (attempt + 1));
  }
  return undefined;
}

/** 2013-06 부터 오늘까지 받아 dir 에 저장. 지표 계산용 1년 여유를 둔다. */
export async function fetchSymbol(dir: string, symbol: string, from = '2013-06-01'): Promise<boolean> {
  mkdirSync(dir, { recursive: true });
  const p1 = Math.floor(Date.parse(from) / 1000);
  const p2 = Math.floor(Date.now() / 1000);
  const qs = `period1=${p1}&period2=${p2}&interval=1d&events=div%2Csplits&includeAdjustedClose=true`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const host = attempt % 2 === 0 ? 'query2' : 'query1';
    try {
      const res = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${qs}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (ApexQuant backtest)' },
      });
      if (res.ok) {
        const json = await res.json();
        parseChart(json); // 형식 확인
        writeFileSync(fileFor(dir, symbol), JSON.stringify(json));
        return true;
      }
    } catch {
      // 다음 시도
    }
    await sleep(1500 * (attempt + 1));
  }
  return false;
}
