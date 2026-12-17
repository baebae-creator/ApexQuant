#!/usr/bin/env python3
"""ApexQuant — 구루 전략 라이브러리 **전체 북** 클론 백테스트 (현재 공시 고정 종목 기준).

■ 무엇을 계산하나 (2026-12-17 확장)
  라이브러리의 모든 카드가 장기 성과(CAGR·MDD·샤프)를 바로 보여 줄 수 있도록, 앱이 실제로
  따라가는 북을 그대로 재현해 2015-01-02 ~ 2026-12-16 을 시뮬레이션한다.

    · 13F 구루 81명 (`src/data/gurus13f.generated.json` 의 보유 데이터가 있는 전원)
    · `consensus` — 여러 구루가 같이 담은 상위 10종목 동일가중
    · `activist`  — 최근 SC 13D/13G 공시 종목 10개 동일가중
    · `insider`   — Form 4 코드 P(장내 매수) 종목 동일가중

  각 북은 앱과 같은 규칙을 쓴다: 13F 금액 순 상위 15종목(현금성 상품 제외) → 그 안에서 100%
  재정규화 → 매월 첫 거래일 리밸런싱 → 거래대금 0.05% 비용. 방어 슬리브(SGOV·GLD)는 없다
  (앱에서 제거됐다 — 투자하지 않는 몫은 순수 현금).

  개별 Form 4 내부자 40명은 북이 아니라 '한 사람의 최근 거래'라서 백테스트하지 않는다
  (앱 카드에서 백테스트 없음으로 정직하게 표시).

■ 정직하게 밝히는 한계 — **사후 편향(look-ahead) · 생존 편향**
  종목은 지금(최신 13F) 기준이다. 2016년에 "2026년의 13F 를 미리 알고" 샀다고 가정하므로
  실제 그 구루의 과거 성과가 아니다. 상장 전 구간·시세를 못 받은 종목은 그 몫을 현금(수익 0%)으로
  대기시켰다. 비용은 거래대금 0.05%, 세금·슬리피지 없음. 앱 카드에서도 같은 문장을 함께 띄운다.

■ 시세
  모든 북의 상위 15종목 **합집합**(보통 500여 개)을 한 번에 캐시(`scripts/backtest/.cache/guru_px.pkl`)에
  모은 뒤 메모리에서 계산한다. 두 번째 실행부터는 `--offline` 으로 네트워크 없이 수십 초에 끝난다.

사용법
  python3 scripts/backtest/guru_clones.py                # 네트워크(Yahoo) → JSON 생성
  python3 scripts/backtest/guru_clones.py --offline      # 캐시된 가격만 사용
  python3 scripts/backtest/guru_clones.py --refresh      # 캐시를 무시하고 전부 다시 받기
  python3 scripts/backtest/guru_clones.py --out <path>
"""
from __future__ import annotations

import argparse
import json
import math
import os
import pickle
import time
import urllib.parse
import urllib.request
from datetime import datetime

import numpy as np
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
GURUS_JSON = os.path.join(ROOT, "src", "data", "gurus13f.generated.json")
FORM4_JSON = os.path.join(ROOT, "src", "data", "form4.generated.json")
DEFAULT_OUT = os.path.join(ROOT, "src", "data", "guruBacktests.generated.json")
PX_CACHE = os.path.join(ROOT, "scripts", "backtest", ".cache", "guru_px.pkl")

START = "2015-01-02"
END = "2026-12-16"
COST = 0.0005
RF = 0.035
TOP_N = 15  # 앱의 CLONE_TOP_N 과 같아야 한다 (src/data/gurus.ts)

# 앱이 사지 않는 현금성 상품 — 목표 종목에서 뺀다(src/data/gurus.ts CASH_LIKE).
CASH_LIKE = {"SGOV", "BIL", "SHV", "SHY", "USFR", "TFLO", "JPST", "MINT"}


def _get_chart(url: str) -> pd.Series:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        d = json.load(r)
    res = d["chart"]["result"][0]
    ts = res["timestamp"]
    adj = res["indicators"]["adjclose"][0]["adjclose"]
    idx = pd.to_datetime([datetime.utcfromtimestamp(t).date() for t in ts])
    s = pd.Series(adj, index=idx).dropna()
    return s[~s.index.duplicated(keep="last")].sort_index()


def fetch(symbol: str) -> pd.Series | None:
    p1 = int(datetime(2014, 1, 1).timestamp())
    p2 = int(datetime(2026, 12, 17).timestamp())
    base = "https://query1.finance.yahoo.com/v8/finance/chart/" + urllib.parse.quote(symbol)
    urls = [f"{base}?period1={p1}&period2={p2}&interval=1d", f"{base}?range=max&interval=1d"]
    for attempt in range(3):
        for url in urls:
            try:
                s = _get_chart(url)
                if len(s) > 50:
                    return s[s.index >= pd.Timestamp("2014-01-01")]
            except Exception as e:  # noqa: BLE001
                print("  retry", symbol, e)
        time.sleep(1.0 + attempt * 2)
    return None


def load_prices(tickers: list[str], *, offline: bool, refresh: bool) -> dict[str, pd.Series]:
    os.makedirs(os.path.dirname(PX_CACHE), exist_ok=True)
    cached: dict[str, pd.Series] = {}
    if os.path.exists(PX_CACHE) and not refresh:
        with open(PX_CACHE, "rb") as f:
            cached = pickle.load(f)
    wanted = set(tickers)
    missing = [t for t in tickers if t not in cached]
    if offline:
        missing = []
    print(f"prices: cache {len(cached)} · need {len(wanted)} · download {len(missing)}")
    for i, t in enumerate(missing, 1):
        time.sleep(0.05)
        s = fetch(t)
        if s is not None and len(s) > 50:
            cached[t] = s
        else:
            print(f"  px {t:8s} MISSING")
        if i % 50 == 0:
            print(f"  … {i}/{len(missing)}")
            with open(PX_CACHE, "wb") as f:
                pickle.dump(cached, f)
    if missing:
        with open(PX_CACHE, "wb") as f:
            pickle.dump(cached, f)
    # 필요 없는 티커는 캐시에서 버리지 않는다(다음 실행에 재사용).
    return {t: s for t, s in cached.items() if t in wanted}


def clone_book(holdings: list[dict]) -> dict[str, float]:
    """앱과 같은 규칙 — 현금성 상품 제외 → 13F 금액 큰 순 상위 15 → 100% 재정규화."""
    usable = [h for h in holdings if (h.get("ticker") or "").strip()]
    usable = [h for h in usable if (h["ticker"] or "").upper() not in CASH_LIKE]
    if not usable:
        usable = [h for h in holdings if (h.get("ticker") or "").strip()]
    usable = sorted(usable, key=lambda h: -(h.get("value") or 0))[:TOP_N]
    merged: dict[str, float] = {}
    for h in usable:
        t = h["ticker"].upper()
        merged[t] = merged.get(t, 0.0) + (h.get("weight") or 0.0)
    tot = sum(merged.values())
    if tot <= 0:
        return {}
    return {t: w / tot for t, w in merged.items()}


def consensus_book(data: dict, top: int = 10) -> dict[str, float]:
    """앱과 같은 규칙 — 많이 담은 구루 순 상위 10종목, 동일가중."""
    picks = [c for c in data.get("consensus") or [] if c.get("ticker")]
    picks.sort(key=lambda c: -(c.get("buyerCount") or 0))
    picks = picks[:top]
    if not picks:
        return {}
    w = 1.0 / len(picks)
    out: dict[str, float] = {}
    for c in picks:
        t = c["ticker"].upper()
        out[t] = out.get(t, 0.0) + w
    return out


def activist_book(data: dict, top: int = 10) -> dict[str, float]:
    """앱과 같은 규칙 — 최근 13D/13G 공시 종목(티커 중복 제거) 최신 순 10개, 동일가중."""
    seen: dict[str, str] = {}
    for f in data.get("fresh13d") or []:
        t = (f.get("ticker") or "").upper()
        if not t or t in seen:
            continue
        seen[t] = f.get("filedDate") or ""
    picks = sorted(seen.items(), key=lambda kv: kv[1], reverse=True)[:top]
    if not picks:
        return {}
    w = 1.0 / len(picks)
    return {t: w for t, _ in picks}


def insider_book(form4: dict) -> dict[str, float]:
    """앱과 같은 규칙 — Form 4 코드 P(장내 매수) 종목 전체, 동일가중."""
    last: dict[str, str] = {}
    for g in form4.get("gurus") or []:
        f = g.get("form4") or {}
        t = (f.get("ticker") or "").upper()
        if not t:
            continue
        for x in f.get("transactions") or []:
            if x.get("code") != "P" or x.get("disposed"):
                continue
            d = x.get("date") or ""
            if d > last.get(t, ""):
                last[t] = d
    if not last:
        return {}
    picks = sorted(last.items(), key=lambda kv: kv[1], reverse=True)
    w = 1.0 / len(picks)
    return {t: w for t, _ in picks}


def run_book(weights: dict[str, float], dates: pd.DatetimeIndex, px: pd.DataFrame) -> dict | None:
    """월 1회 리밸런싱 · 100% 순수 추종 · 비용 0.05% 의 일간 NAV 시뮬레이션.

    방어 슬리브(SGOV·GLD)는 없다 — 상장 전이거나 가격이 없는 몫은 현금(수익 0%)으로 남는다.
    """
    if not weights:
        return None
    tickers = [t for t in weights if t in px.columns]
    if not tickers:
        return None
    w = np.array([weights[t] for t in tickers], dtype=float)
    # 시세가 없는 종목의 몫은 처음부터 현금이다(가격 배열에서 NaN 으로 다룬다).
    mat = px.reindex(columns=tickers).to_numpy(dtype=float)
    n = len(dates)
    cash = 100_000.0
    shares = np.zeros(len(tickers))
    navs = np.empty(n)
    month = dates.year * 100 + dates.month
    rebal = np.empty(n, dtype=bool)
    rebal[0] = True
    rebal[1:] = month[1:] != month[:-1]
    for i in range(n):
        p = mat[i]
        valid = ~np.isnan(p)
        if rebal[i]:
            vals = np.where(valid, shares * p, 0.0)
            total = cash + float(vals.sum())
            for j in range(len(tickers)):
                if not valid[j]:
                    continue
                target = total * w[j]
                delta = target - vals[j]
                if abs(delta) < total * 0.005:
                    continue
                price = float(p[j])
                if delta > 0:
                    spend = min(delta, cash)
                    if spend <= 0:
                        continue
                    shares[j] += spend * (1 - COST) / price
                    cash -= spend
                else:
                    sell = min(shares[j], (-delta) / price)
                    cash += sell * price * (1 - COST)
                    shares[j] -= sell
        navs[i] = cash + float(np.where(valid, shares * p, 0.0).sum())
    navs_s = pd.Series(navs, index=dates)
    years = (dates[-1] - dates[0]).days / 365.25
    final = float(navs_s.iloc[-1])
    cagr = (final / navs_s.iloc[0]) ** (1 / years) - 1 if years > 0 and final > 0 else 0
    peak = navs_s.cummax()
    mdd = float((navs_s / peak - 1).min())
    rets = navs_s.pct_change().dropna()
    vol = float(rets.std() * math.sqrt(252)) if len(rets) > 2 else 0
    sharpe = float((rets.mean() * 252 - RF) / vol) if vol > 0 else 0
    annual = navs_s.resample("YE").last()
    annual_ret = annual.pct_change()
    first_year = annual_ret.index[0].year
    yearly = {first_year: round(float(annual.iloc[0] / navs_s.iloc[0] - 1) * 100, 1)}
    for ts, r in annual_ret.items():
        if pd.notna(r) and ts.year != first_year:
            yearly[ts.year] = round(float(r) * 100, 1)
    return dict(
        cagrPct=round(cagr * 100, 2),
        mddPct=round(mdd * 100, 2),
        sharpe=round(sharpe, 2),
        volPct=round(vol * 100, 2),
        finalUsd=round(final),
        years=round(years, 2),
        annual=yearly,
        weights={k: round(v, 4) for k, v in sorted(weights.items(), key=lambda kv: -kv[1])},
    )


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true")
    ap.add_argument("--refresh", action="store_true")
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--start", default=START)
    ap.add_argument("--end", default=END)
    args = ap.parse_args()

    with open(GURUS_JSON) as f:
        data = json.load(f)
    with open(FORM4_JSON) as f:
        form4 = json.load(f)

    books: dict[str, dict[str, float]] = {}
    skipped: list[str] = []
    for g in data["gurus"]:
        w = clone_book(g.get("holdings") or [])
        if w:
            books[g["id"]] = w
        else:
            skipped.append(g["id"])
    for gid, fn in (("consensus", lambda: consensus_book(data)),
                    ("activist", lambda: activist_book(data)),
                    ("insider", lambda: insider_book(form4))):
        w = fn()
        if w:
            books[gid] = w
        else:
            skipped.append(gid)

    tickers = sorted({t for w in books.values() for t in w} | {"SPY"})
    print(f"{len(books)} books ({len(data['gurus'])} 13F 명단, 건너뜀 {skipped or '-'}) · {len(tickers)} tickers")
    series = load_prices(tickers, offline=args.offline, refresh=args.refresh)
    px = pd.DataFrame(series).sort_index()
    px = px[(px.index >= pd.Timestamp(args.start)) & (px.index <= pd.Timestamp(args.end))].ffill()
    print(f"prices {px.index[0].date()} ~ {px.index[-1].date()} · {px.shape[1]} cols")

    spy = None
    if "SPY" in px.columns:
        s = px["SPY"].dropna()
        yrs = (s.index[-1] - s.index[0]).days / 365.25
        spy = dict(cagrPct=round(((s.iloc[-1] / s.iloc[0]) ** (1 / yrs) - 1) * 100, 2),
                   mddPct=round(float((s / s.cummax() - 1).min()) * 100, 2))
        print(f"SPY {spy}")

    out_books: dict[str, dict] = {}
    no_px = 0
    for gid, w in books.items():
        out_books[gid] = {}
        priced = sum(1 for t in w if t in px.columns)
        if priced == 0:
            no_px += 1
        r = run_book(w, px.index, px)
        if r:
            out_books[gid]["pure"] = r
        print(f"  {gid:16s} {priced:2d}/{len(w):2d} px  cagr {(r or {}).get('cagrPct')}")

    result = dict(
        generatedAt=datetime.now().strftime("%Y-%m-%d"),
        start=str(px.index[0].date()),
        end=str(px.index[-1].date()),
        costPerTrade=COST,
        rebalance="monthly",
        riskFreePct=RF * 100,
        spy=spy,
        books=out_books,
        note=("현재 13F 고정 종목·비중으로 과거를 재현 — 사후 편향(look-ahead)과 생존 편향이 들어간다. "
              "상장 전·시세 미확보 구간은 현금(수익 0%) 대기, 비용 0.05%, 세금·슬리피지 미반영. "
              "구루 펀드의 실제 과거 성과가 아니다."),
    )
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w") as f:
        json.dump(result, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"wrote {args.out} · books {len(out_books)} · 시세 0개 북 {no_px}")
    missing = [t for t in tickers if t not in px.columns]
    print(f"시세 없음 {len(missing)}종목: {missing[:40]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
