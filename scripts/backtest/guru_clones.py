#!/usr/bin/env python3
"""ApexQuant — 구루별 13F 클론 백테스트 (현재 공시 고정 종목 기준).

■ 무엇을 계산하나
  각 구루의 최신 13F 상위 종목을 **지금 비중 그대로** 2015-01-02 ~ 오늘까지 매달 리밸런싱하며
  보유했을 때의 CAGR · MDD · 샤프 · 연도별 수익률. 방어 슬리브 0%(순수 추종)와 30%(SGOV 24 + GLD 6)를
  둘 다 계산한다. '구루 컨센서스'(여러 구루가 같이 담은 상위 10종목)도 같은 방식으로 계산한다.

■ 정직하게 밝히는 한계 — **사후 편향(look-ahead) · 생존 편향**
  종목은 지금(최신 13F) 기준이다. 2016년에 \"2026년의 13F 를 미리 알고\" 샀다고 가정하므로
  실제 그 구루의 과거 성과가 아니다. 상장 전 구간은 그 몫을 단기채(BIL/SGOV)로 대기시켰다.
  비용은 거래대금 0.05%, 세금·슬리피지 없음. 이 숫자는 '규칙이 어떻게 움직이는가'를 보는 참고값이고,
  앱 카드에서도 같은 문장을 함께 띄운다.

사용법
  python3 scripts/backtest/guru_clones.py                # 네트워크(Yahoo) → JSON 생성
  python3 scripts/backtest/guru_clones.py --offline      # 캐시된 가격만 사용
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
from datetime import datetime, date

import numpy as np
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
GURUS_JSON = os.path.join(ROOT, "src", "data", "gurus.generated.json")
DEFAULT_OUT = os.path.join(ROOT, "src", "data", "guruBacktests.generated.json")
PX_CACHE = os.path.join(ROOT, "scripts", "backtest", ".cache", "guru_px.pkl")

START = "2015-01-02"
COST = 0.0005
RF = 0.035
DEFENSE_MIXES = {"pure": 0.0, "def30": 0.30}
DEFENSE_INNER = {"SGOV": 0.8, "GLD": 0.2}


def fetch(symbol: str) -> pd.Series | None:
    p1 = int(datetime(2014, 1, 1).timestamp())
    p2 = int(time.time())
    url = (
        "https://query1.finance.yahoo.com/v8/finance/chart/"
        + urllib.parse.quote(symbol)
        + f"?period1={p1}&period2={p2}&interval=1d"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                d = json.load(r)
            res = d["chart"]["result"][0]
            ts = res["timestamp"]
            adj = res["indicators"]["adjclose"][0]["adjclose"]
            idx = pd.to_datetime([datetime.utcfromtimestamp(t).date() for t in ts])
            s = pd.Series(adj, index=idx).dropna()
            return s[~s.index.duplicated(keep="last")].sort_index()
        except Exception as e:  # noqa: BLE001
            print("  retry", symbol, e)
            time.sleep(1.5 + attempt * 2)
    return None


def load_prices(tickers: list[str], *, offline: bool) -> dict[str, pd.Series]:
    os.makedirs(os.path.dirname(PX_CACHE), exist_ok=True)
    cached: dict[str, pd.Series] = {}
    if os.path.exists(PX_CACHE):
        with open(PX_CACHE, "rb") as f:
            cached = pickle.load(f)
    missing = [t for t in tickers if t not in cached]
    if offline:
        missing = []
    for t in missing:
        s = fetch(t)
        if s is not None and len(s) > 50:
            cached[t] = s
            print(f"  px {t:6s} {s.index[0].date()} ~ {s.index[-1].date()} ({len(s)})")
        else:
            print(f"  px {t:6s} MISSING")
        time.sleep(0.05)
    if missing:
        with open(PX_CACHE, "wb") as f:
            pickle.dump(cached, f)
    return cached


def normalize(holdings: list[dict]) -> dict[str, float]:
    tot = sum(h["weightPct"] for h in holdings)
    if tot <= 0:
        return {}
    return {h["ticker"]: h["weightPct"] / tot for h in holdings}


def consensus_book(gurus: dict, top: int = 10, min_gurus: int = 3) -> dict[str, float]:
    """여러 구루가 동시에 담은 종목 — 많이 담은 순, 동률이면 평균 비중 높은 순. 동일가중."""
    tally: dict[str, dict] = {}
    for g in gurus.values():
        for h in g.get("holdings") or []:
            cur = tally.setdefault(h["ticker"], {"n": 0, "w": 0.0, "issuer": h["issuer"]})
            cur["n"] += 1
            cur["w"] += h["weightPct"]
    picks = [(t, v) for t, v in tally.items() if v["n"] >= min_gurus]
    picks.sort(key=lambda kv: (-kv[1]["n"], -(kv[1]["w"] / kv[1]["n"]), -kv[1]["w"]))
    picks = picks[:top]
    if not picks:
        return {}
    return {t: 1.0 / len(picks) for t, _ in picks}


def run_book(weights: dict[str, float], px: pd.DataFrame, defense: float) -> dict | None:
    """월 1회 리밸런싱 · 방어 슬리브(defense) · 비용 0.05% 의 일간 NAV 시뮬레이션."""
    if not weights:
        return None
    target_total = {t: w * (1 - defense) for t, w in weights.items()}
    for t, w in DEFENSE_INNER.items():
        if defense > 0:
            target_total[t] = target_total.get(t, 0) + defense * w
    # 단기채는 SGOV 상장(2020-06) 전에는 BIL 로 대신한다.
    dates = px.index
    nav = 100_000.0
    cash = 100_000.0
    shares: dict[str, float] = {}
    navs: list[float] = []
    month = None
    for i, day in enumerate(dates):
        # 리밸런싱: 매월 첫 거래일
        if month != (day.year, day.month):
            month = (day.year, day.month)
            vals: dict[str, float] = {}
            for t in set(list(target_total) + list(shares)):
                p = px[t].iloc[i] if t in px.columns else np.nan
                vals[t] = (shares.get(t, 0.0) * float(p)) if pd.notna(p) else 0.0
            total_now = cash + sum(vals.values())
            # 상장 전(가격 없음) 몫은 BIL/SGOV 로 간다.
            for t, w in target_total.items():
                p = px[t].iloc[i] if t in px.columns else np.nan
                target_val = total_now * w
                if pd.isna(p):
                    # 가격이 없으면 매수하지 않고 현금으로 남긴다(다음 달 재시도)
                    if shares.get(t, 0) > 0:
                        continue
                    continue
                cur_val = vals.get(t, 0.0)
                delta = target_val - cur_val
                if abs(delta) < total_now * 0.005:
                    continue
                price = float(p)
                if delta > 0:
                    spend = min(delta, cash)
                    if spend <= 0:
                        continue
                    shares[t] = shares.get(t, 0.0) + spend * (1 - COST) / price
                    cash -= spend
                else:
                    sell_shares = min(shares.get(t, 0.0), (-delta) / price)
                    proceeds = sell_shares * price * (1 - COST)
                    shares[t] = shares.get(t, 0.0) - sell_shares
                    cash += proceeds
        # 일간 평가
        v = cash
        for t, sh in shares.items():
            if sh <= 0 or t not in px.columns:
                continue
            p = px[t].iloc[i]
            if pd.notna(p):
                v += sh * float(p)
        navs.append(v)
    navs_s = pd.Series(navs, index=dates)
    years = (dates[-1] - dates[0]).days / 365.25
    cagr = (navs_s.iloc[-1] / navs_s.iloc[0]) ** (1 / years) - 1 if years > 0 else 0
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
        finalUsd=round(float(navs_s.iloc[-1])),
        years=round(years, 2),
        annual=yearly,
        weights={k: round(v, 4) for k, v in target_total.items()},
    )


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true")
    ap.add_argument("--out", default=DEFAULT_OUT)
    args = ap.parse_args()

    with open(GURUS_JSON) as f:
        data = json.load(f)
    gurus = data["gurus"]

    books: dict[str, dict[str, float]] = {}
    for gid, g in gurus.items():
        w = normalize(g.get("holdings") or [])
        if w:
            books[gid] = w
    cons = consensus_book(gurus)
    if cons:
        books["consensus"] = cons

    tickers = sorted({t for w in books.values() for t in w} | {"SGOV", "BIL", "GLD", "SPY"})
    print(f"{len(books)} books · {len(tickers)} tickers")
    series = load_prices(tickers, offline=args.offline)
    px = pd.DataFrame(series).sort_index()
    px = px[px.index >= pd.Timestamp(START)].ffill()
    # SGOV 가 없던 시절은 BIL 로 대신한다.
    if "BIL" in px.columns:
        if "SGOV" not in px.columns:
            px["SGOV"] = px["BIL"]
        else:
            px["SGOV"] = px["SGOV"].fillna(px["BIL"])
    print(f"prices {px.index[0].date()} ~ {px.index[-1].date()} · {px.shape[1]} cols")

    spy = None
    if "SPY" in px.columns:
        s = px["SPY"].dropna()
        yrs = (s.index[-1] - s.index[0]).days / 365.25
        spy = dict(cagrPct=round(((s.iloc[-1] / s.iloc[0]) ** (1 / yrs) - 1) * 100, 2),
                   mddPct=round(float((s / s.cummax() - 1).min()) * 100, 2))

    out_books: dict[str, dict] = {}
    for gid, w in books.items():
        out_books[gid] = {}
        for key, defense in DEFENSE_MIXES.items():
            r = run_book(w, px, defense)
            if r:
                out_books[gid][key] = r
        a = (out_books[gid].get("def30") or {}).get("cagrPct")
        b = (out_books[gid].get("pure") or {}).get("cagrPct")
        print(f"  {gid:14s} pure {b} def30 {a}")

    result = dict(
        generatedAt=datetime.now().strftime("%Y-%m-%d"),
        start=str(px.index[0].date()),
        end=str(px.index[-1].date()),
        costPerTrade=COST,
        rebalance="monthly",
        riskFreePct=RF * 100,
        defenseMixes=DEFENSE_MIXES,
        spy=spy,
        books=out_books,
        note=("현재 13F 고정 종목·비중으로 과거를 재현 — 사후 편향(look-ahead)과 생존 편향이 들어간다. "
              "상장 전 구간은 단기채 대기, 비용 0.05%, 세금·슬리피지 미반영. 구루 펀드의 실제 과거 성과가 아니다."),
    )
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w") as f:
        json.dump(result, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"wrote {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
