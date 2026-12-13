import yfinance as yf
import pandas as pd
import numpy as np

# Historical + modern universe by era (each joins after 252 trading days)
TECH_POOL = [
    # 1970s mainframe / early semi
    'IBM', 'TXN', 'GE', 'HON',
    # 1980s-1990s PC / Semi / Internet / Networking
    'AAPL', 'MSFT', 'INTC', 'AMAT', 'MU', 'LRCX', 'ORCL', 'CSCO', 'QCOM', 'ADBE',
    # 1997-2010s Cloud / Mobile / Consumer Tech / AI / Bio / Energy-SMR
    'AMZN', 'NVDA', 'NFLX', 'GOOGL', 'META', 'TSLA', 'AVGO', 'AMD', 'ISRG', 'LLY', 'CEG', 'PLTR',
]
DEFENSIVE_INFRA = ['XOM', 'CVX', 'CAT', 'PG', 'JNJ', 'MRK', 'UNP', 'EMR', 'NEE', 'AEP']
ALL_STOCKS = list(dict.fromkeys(TECH_POOL + DEFENSIVE_INFRA))
VACCINES = ['PFE', 'JNJ', 'MRK', 'MRNA', 'BNTX']

tickers = list(dict.fromkeys(ALL_STOCKS + VACCINES + ['^GSPC', 'SPY', 'GLD', 'BTC-USD']))
print("Downloading 1969-2026 market data...")
raw = yf.download(tickers, start='1969-01-01', end='2026-12-12', auto_adjust=True, progress=False, threads=True)
close_df = raw['Close']
high_df = raw['High']

gspc = close_df['^GSPC'].dropna()
spy = close_df['SPY'].dropna()
first_spy = spy.index[0]
spy_ratio = spy.loc[first_spy] / gspc.loc[first_spy]
spy_series = pd.concat([gspc.loc[:first_spy].iloc[:-1] * spy_ratio, spy]).sort_index()

START_CAP = 100_000.0
FEE = 0.0025
COIN_FEE = 0.0005
MMF_DAILY = (1 + 0.035) ** (1 / 252) - 1

BTC_DOWN_YEARS = {2014, 2018, 2022, 2026, 2030}
BTC_CYCLE_END_YEARS = {2017, 2021, 2025, 2029}

def run_triple_forever(start_date='1970-01-02', use_forever_tech=True, use_btc=True):
    dates = spy_series.loc[start_date:].index
    
    # Precompute 252d rolling high & 126d/252d momentum for tech leader scoring
    roll_high_252 = {t: high_df[t].rolling(252, min_periods=252).max() for t in ALL_STOCKS}
    ret_6m = {t: close_df[t] / close_df[t].shift(126) - 1 for t in TECH_POOL}
    ret_12m = {t: close_df[t] / close_df[t].shift(252) - 1 for t in TECH_POOL}
    
    # Initial defense: 80% MMF cash, 20% Gold (GLD from 2004-11-18; before that 100% MMF)
    cash = START_CAP
    gld_shares = 0.0
    if 'GLD' in close_df.columns and pd.notna(close_df.loc[dates[0], 'GLD'] if dates[0] in close_df.index else np.nan):
        gp = float(close_df.loc[dates[0], 'GLD'])
        gld_amt = cash * 0.20
        gld_shares = (gld_amt * (1 - FEE)) / gp
        cash -= gld_amt

    # Holdings
    long_pos = {}      # ticker -> {shares, cost, peak_wait}
    crash_pos = {}     # ticker -> {shares, cost}
    forever_pos = {}   # ticker -> {shares, cost}
    waiting_peak = {}  # ticker -> high since +400% sell
    btc_pos = None     # {shares, cost, bought_at}
    done = set()
    
    year_start_nav = START_CAP
    current_year = dates[0].year
    forever_done_year = set()
    forever_log = []
    
    last_p = {}
    nav_list = []
    
    def get_c(t, d):
        if t in close_df.columns and d in close_df.index:
            v = close_df.loc[d, t]
            if pd.notna(v): return float(v)
        return None

    def get_h(t, d):
        if t in high_df.columns and d in high_df.index:
            v = high_df.loc[d, t]
            if pd.notna(v): return float(v)
        return None

    for idx, d in enumerate(dates):
        cash *= (1 + MMF_DAILY)
        
        for t in ALL_STOCKS + ['GLD', 'BTC-USD']:
            c = get_c(t, d)
            if c is not None:
                last_p[t] = c
                
        # Init GLD when GLD lists in Nov 2004
        if gld_shares == 0.0 and 'GLD' in last_p and cash > 1000:
            # Put 20% of current cash into GLD as defense anchor
            gld_amt = cash * 0.20
            gld_shares = (gld_amt * (1 - FEE)) / last_p['GLD']
            cash -= gld_amt
            
        def calc_nav():
            n = cash + gld_shares * last_p.get('GLD', 0.0)
            for t, h in long_pos.items():
                n += h['shares'] * last_p.get(t, h['cost'] / max(h['shares'], 1e-12))
            for t, h in crash_pos.items():
                n += h['shares'] * last_p.get(t, h['cost'] / max(h['shares'], 1e-12))
            for t, h in forever_pos.items():
                n += h['shares'] * last_p.get(t, h['cost'] / max(h['shares'], 1e-12))
            if btc_pos is not None:
                n += btc_pos['shares'] * last_p.get('BTC-USD', btc_pos['cost'] / max(btc_pos['shares'], 1e-12))
            return n
            
        nav = calc_nav()
        
        # Year rollover -> Forever Tech 25% of annual profit on last/first day
        if d.year != current_year:
            annual_profit = nav - year_start_nav
            if use_forever_tech and annual_profit > 0 and current_year not in forever_done_year:
                forever_done_year.add(current_year)
                seed_amt = annual_profit * 0.25
                # Find #1 tech leader available on date d (6m + 12m momentum)
                best_t, best_score = None, -1e9
                for t in TECH_POOL:
                    if d in ret_6m[t].index and d in ret_12m[t].index:
                        r6 = ret_6m[t].loc[d]
                        r12 = ret_12m[t].loc[d]
                        if pd.notna(r6) and pd.notna(r12):
                            sc = 0.4 * float(r6) + 0.6 * float(r12)
                            if sc > best_score:
                                best_score = sc
                                best_t = t
                if best_t and best_t in last_p and cash >= seed_amt and seed_amt >= 10:
                    cash -= seed_amt
                    sh = (seed_amt * (1 - FEE)) / last_p[best_t]
                    if best_t in forever_pos:
                        forever_pos[best_t]['shares'] += sh
                        forever_pos[best_t]['cost'] += seed_amt
                    else:
                        forever_pos[best_t] = {'shares': sh, 'cost': seed_amt}
                    forever_log.append((current_year, best_t, seed_amt))
            current_year = d.year
            year_start_nav = nav
            
        nav_list.append((d, nav))
        
        # Helper to draw defense cash (cash first, then GLD if needed)
        def draw_cash(amt):
            nonlocal cash, gld_shares
            if cash >= amt:
                cash -= amt
                return amt
            got = cash
            cash = 0.0
            need = amt - got
            if gld_shares > 0 and 'GLD' in last_p:
                gld_val = gld_shares * last_p['GLD']
                sell_val = min(need / (1 - FEE), gld_val)
                gld_shares -= sell_val / last_p['GLD']
                got += sell_val * (1 - FEE)
            return got

        # 1) LONG_400X & CRASH_BOUNCE
        for t in ALL_STOCKS:
            c = get_c(t, d)
            hi = get_h(t, d)
            if c is None or hi is None:
                continue
            pk = roll_high_252[t].loc[d] if d in roll_high_252[t].index else np.nan
            if pd.isna(pk) or pk <= 0:
                continue
            dd = c / pk - 1.0
            
            # LONG_400X exit (+400% = 5x)
            if t in long_pos:
                val = long_pos[t]['shares'] * c
                if val >= long_pos[t]['cost'] * 5.0:
                    cash += val * (1 - FEE)
                    del long_pos[t]
                    waiting_peak[t] = hi
                    continue
                    
            if t in waiting_peak:
                waiting_peak[t] = max(waiting_peak[t], hi)
                if c <= waiting_peak[t] * 0.50:
                    del waiting_peak[t]
                    
            # LONG_400X entry (15% discount from 1y peak -> buy up to 10% NAV per stock, max 65% total equity)
            if t not in long_pos and t not in waiting_peak and dd <= -0.15:
                eq_val = sum(h['shares'] * last_p.get(tk, 0) for tk, h in long_pos.items())
                if eq_val < nav * 0.65:
                    amt = min(nav * 0.08, cash + gld_shares * last_p.get('GLD', 0))
                    if amt >= 200:
                        spent = draw_cash(amt)
                        long_pos[t] = {'shares': (spent * (1 - FEE)) / c, 'cost': spent}
                        
            # CRASH_BOUNCE (-50% -> +20% bounce)
            if t in crash_pos:
                val = crash_pos[t]['shares'] * c
                if val >= crash_pos[t]['cost'] * 1.20:
                    cash += val * (1 - FEE)
                    del crash_pos[t]
            elif dd <= -0.50:
                amt = min(nav * 0.05, cash + gld_shares * last_p.get('GLD', 0))
                if amt >= 200:
                    spent = draw_cash(amt)
                    crash_pos[t] = {'shares': (spent * (1 - FEE)) / c, 'cost': spent}
                    
        # 2) BTC 4-Year Cycle (20% cap)
        if use_btc and 'BTC-USD' in last_p and get_c('BTC-USD', d) is not None:
            bc = get_c('BTC-USD', d)
            if btc_pos is not None:
                yr = d.year
                if yr in BTC_CYCLE_END_YEARS and d >= pd.Timestamp(f"{yr}-12-20"):
                    cash += btc_pos['shares'] * bc * (1 - COIN_FEE)
                    btc_pos = None
                elif yr in BTC_DOWN_YEARS:
                    cash += btc_pos['shares'] * bc * (1 - COIN_FEE)
                    btc_pos = None
            else:
                yr = d.year
                bkey = f"btc:{yr}"
                if d.month == 1 and (yr - 1) in BTC_DOWN_YEARS and bkey not in done:
                    done.add(bkey)
                    amt = min(nav * 0.20, cash + gld_shares * last_p.get('GLD', 0))
                    if amt >= 200:
                        spent = draw_cash(amt)
                        btc_pos = {'shares': (spent * (1 - COIN_FEE)) / bc, 'cost': spent, 'bought_at': d}

    s = pd.Series([x[1] for x in nav_list], index=[x[0] for x in nav_list])
    return s, forever_log, forever_pos, last_p

s_full, flog, fpos, lp = run_triple_forever('1970-01-02', use_forever_tech=True, use_btc=True)
s_nofor, _, _, _ = run_triple_forever('1970-01-02', use_forever_tech=False, use_btc=True)
s_2015, flog15, _, _ = run_triple_forever('2015-01-02', use_forever_tech=True, use_btc=True)
s_spy_70 = (spy_series.loc['1970-01-02':] / spy_series.loc['1970-01-02':].iloc[0]) * START_CAP
s_spy_15 = (spy_series.loc['2015-01-02':] / spy_series.loc['2015-01-02':].iloc[0]) * START_CAP

def st(s):
    yrs = (s.index[-1] - s.index[0]).days / 365.25
    cagr = ((s.iloc[-1] / s.iloc[0]) ** (1 / yrs) - 1) * 100
    mdd = ((s / s.cummax() - 1).min()) * 100
    return s.iloc[-1], cagr, mdd

for nm, s in [
    ("1970~2026 원래3중엔진+BTC+신기술25%영구", s_full),
    ("1970~2026 원래3중엔진+BTC(영구25%제외)", s_nofor),
    ("1970~2026 SPY(^GSPC) 단순보유", s_spy_70),
    ("2015~2026 원래3중엔진+BTC+신기술25%영구", s_2015),
    ("2015~2026 SPY 단순보유", s_spy_15),
]:
    fin, c, m = st(s)
    print(f"{nm}: 최종 ${fin:,.0f} ({fin/START_CAP:.1f}배) | CAGR {c:+.2f}% | MDD {m:.2f}%")

print("\nFOREVER_TECH_SAMPLE_LEADERS:")
for y, tk, amt in flog:
    if y in (1971, 1975, 1980, 1985, 1991, 1995, 1999, 2003, 2009, 2013, 2017, 2020, 2023, 2024, 2025):
        print(f"  {y}: {tk} (${amt:,.0f})")

print("\nYEARLY_1970_2026 (3중+BTC+영구25% vs 영구제외 vs SPY):")
p1, p2, p3 = START_CAP, START_CAP, START_CAP
for y in sorted(s_full.index.year.unique()):
    v1 = s_full[s_full.index.year == y].iloc[-1]
    v2 = s_nofor[s_nofor.index.year == y].iloc[-1]
    v3 = s_spy_70[s_spy_70.index.year == y].iloc[-1]
    print(f"{y}: {(v1/p1-1)*100:+5.1f}% / {(v2/p2-1)*100:+5.1f}% / {(v3/p3-1)*100:+5.1f}%")
    p1, p2, p3 = v1, v2, v3
