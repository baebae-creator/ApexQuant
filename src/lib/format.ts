/** 숫자·통화·퍼센트 표기. 통화 토글(USD/KRW)은 화면에서 환율을 넘겨 결정한다. */
import { DEFAULT_USD_KRW } from './fx';

export type Currency = 'USD' | 'KRW';

export function fmtMoney(
  usd: number,
  currency: Currency = 'USD',
  opts: { compact?: boolean; digits?: number } = {},
): string {
  const value = currency === 'KRW' ? usd * krwRate : usd;
  if (!Number.isFinite(value)) return currency === 'KRW' ? '₩0' : '$0';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (opts.compact && abs >= 1_000_000) {
    const [div, suffix] = currency === 'KRW' ? [1e8, '억'] : [1e6, 'M'];
    return `${sign}${currency === 'KRW' ? '₩' : '$'}${trim(abs / div)}${suffix}`;
  }
  if (opts.compact && currency === 'USD' && abs >= 10_000) {
    return `${sign}$${trim(abs / 1000)}K`;
  }
  const digits = opts.digits ?? (currency === 'KRW' ? 0 : 2);
  const body = abs.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${sign}${currency === 'KRW' ? '₩' : '$'}${body}`;
}

function trim(n: number): string {
  return n >= 100 ? Math.round(n).toString() : n >= 10 ? n.toFixed(1).replace(/\.0$/, '') : n.toFixed(1).replace(/\.0$/, '');
}

export function fmtPct(v: number, digits = 2, signed = true): string {
  if (!Number.isFinite(v)) return '—';
  const s = signed && v > 0 ? '+' : '';
  return `${s}${v.toFixed(digits)}%`;
}

export function fmtNum(v: number, digits = 0): string {
  if (!Number.isFinite(v)) return '—';
  return v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtUsdPrice(v: number): string {
  if (!Number.isFinite(v)) return '—';
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: v >= 1000 ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** 시총·거래대금 같은 큰 금액 — $4.5T / $42.0B / $500M. */
export function fmtCompactUsd(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '—';
  const units: [number, string][] = [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ];
  for (const [div, suffix] of units) {
    if (v >= div) {
      const n = v / div;
      return `$${n >= 100 ? Math.round(n).toString() : n.toFixed(1)}${suffix}`;
    }
  }
  return `$${Math.round(v)}`;
}

export function fmtTimeAgo(ts: number | null, lang: 'en' | 'ko', now = Date.now()): string {
  if (!ts) return lang === 'ko' ? '없음' : 'never';
  const diff = Math.max(0, now - ts);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return lang === 'ko' ? '방금' : 'just now';
  if (min < 60) return lang === 'ko' ? `${min}분 전` : `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return lang === 'ko' ? `${h}시간 전` : `${h}h ago`;
  const d = Math.floor(h / 24);
  return lang === 'ko' ? `${d}일 전` : `${d}d ago`;
}

/** 화면 표시용 환율. 시세에서 USDKRW=X 를 받아 갱신한다. 초기값은 공용 기본값. */
export let krwRate = DEFAULT_USD_KRW;
export function setKrwRate(rate: number) {
  if (Number.isFinite(rate) && rate > 100) krwRate = rate;
}
