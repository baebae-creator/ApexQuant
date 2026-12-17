# ApexQuant

A **self-directed quant automation and paper-trading tool** for Android (Expo / React Native).
The main strategy is **13F clone 70% + defense / dip 30%** (default): a fixed 13F clone book
(Duquesne 35% · Renaissance 35%), a T-bill + gold standby sleeve (SGOV 24% · GLD 6%) and a dip rule
(−12% close entry, +5% / −7% / 10-day exits). The earlier `GuruPickTripleEngine` strategy — three
tracks, a cash/gold waterfall, a Bitcoin 4-year cycle and dynamic sector leadership — stays in the
app as a selectable secondary mode. A $100,000 paper account and bring-your-own broker API keys.

> **Not investment advice.** ApexQuant does not manage assets, does not place discretionary
> trades and does not recommend securities. You configure the rules, you connect your own
> broker account, and every order is submitted on your instruction. Markets can lose money —
> including all of it. See the in-app disclaimer.

---

## What is in the app

### 1. Home — Portfolio, AI briefing & rotation
- **AI one-line briefing** at the top: one sentence built from live Yahoo data by the rule engine
  (S&P vs 200-day, VIX, leading sector, BTC cycle) with a risk-on / neutral / caution / risk-off
  verdict. No server call; generated in EN and KO from the i18n dictionary.
- Total paper NAV, today's P&L, total return, NAV sparkline.
- Market regime (NORMAL / OVERHEAT / PANIC) from S&P 500 vs its 200-day MA and VIX.
- **BTC 4-year cycle badge** — `2026 · STRICT NO HOLD`.
- **Asset allocation gauge** — Stock (`5x Long` + crash bounce + vaccine) vs Gold (`GLD`, 15% target)
  vs Cash/MMF (3.5%), current weight against the target tick and drift in points.
- 3+1 track allocation: `LONG_400X`, `CRASH_BOUNCE`, `PANDEMIC_VACCINE`, `CASH/GOLD`.
- **12-sector US theme heatmap** (3×4) — day change as colour intensity, live RS rank per tile;
  tap a tile for its constituent tickers, tap a ticker for the detail sheet.
- Waterfall reserve: cash / MMF first, then gold, with the gold-only-for-deep-discount rule.
- Live watchlist (NVDA, MSFT, AAPL, PFE, IBIT, GLD) with per-symbol sparkline and daily change.
- Open positions with track, shares, average price and P&L.
- **Position-weight donut** above the position rows: one slice per ticker (across tracks), thin gaps
  between slices, the selected ticker's weight / market value in the middle and a two-column
  legend (top 7 tickers + `Other`). Tap a slice or a legend row to switch the centre. Built with
  the `react-native-svg` that is already in the app.
- Same ticker on the same track is **one row**: `Paper buy · $1,000` adds shares and recomputes the
  weighted-average entry price instead of pushing a duplicate, and duplicates already saved on the
  phone are merged when the book loads (`mergeDuplicatePositions`).
- Empty-state actions: run a scan or load a sample paper book.

### 2. Engine & Signals
- **Strategy mode** (top of the tab): `13F clone + defense / dip (70 : 30)` is the default, with
  `Triple engine (3 engines + BTC + Buffett exits)` as the secondary preset. Switching keeps each
  mode's own settings; scans, paper execution, the weight donut and the backtest card all follow
  the selected mode.
- **13F mode card** — Duquesne 35% (NTRA 25 · STX 20 · AMZN 20 · TSM 20 · TEVA 15), Renaissance 35%
  (MU 25 · AMD 20 · GOOGL 20 · PLTR 20 · CRWD 15), SGOV 24% + GLD 6% standby, dip rule −12% / +5% /
  −7% / 10 days, and the honest label **“latest 13F holdings, fixed today — look-ahead bias”**.
- **13F backtest card** — 2015-01 ~ 2026-12: **+25.46% CAGR / −40.80% MDD** (S&P 500 +12.58%),
  2020-06 ~ 2026: +34.79%, 1,409 dip trades (58% win), and the comparison with the dip rule off
  (+23.59% / −33.30%) so the trade-off is visible. Holdings are today’s filings → look-ahead and
  survivorship bias are stated on the card.
- **Strategy & rules** (triple mode): three presets —
  `Triple Engine Default` (5x Long 65% · Discount 20% · Bounce −50% · TP +400% · SL −15% · BTC 4Y ON),
  `Aggressive Growth` (80% · 15% · −35% · +400% · −20%), `Defensive Cash / Gold`
  (45% · 25% · −55% · +200% · −12%) — plus custom rules: take-profit +200/+400/+700%,
  crash-bounce entry −30/−50/−60%, stop-loss protection ON (−15% / −18%) / OFF, BTC 4-year gate
  ON / OFF, and execution mode (signal alert only / paper auto / BYO-API with confirmation).
  Touching any custom rule flips the badge to **Custom**. The values are written straight into
  `StrategyConfig`, so scans and the scenario lab change with them.
- **Strict selection · 4 lines** — the four gates the engine actually applies, checked with live
  numbers on the top-ranked candidate: liquidity & size, trend or deep discount, cashflow & moat,
  BTC 4-year gate.
- **Live quotes** — Yahoo Finance on app start, on returning to the foreground, and every 60s while
  active; the Home and Engine headers show `LIVE · HH:MM:SS` or `OFFLINE DATA`.
- **BTC 4-year cycle card** (2026–2029) and forced-exit rule.
- Today's active signals from the engine, with one-tap paper execution, dismiss, and
  "execute all". Auto-execute toggle for scans.
- **Sector leadership (live RS)** — 1m 25% · 3m 45% · 6m 30% blended relative strength across
  12 rotation sectors: SEMICONDUCTOR, AI_SOFTWARE, SMR_FOUNDRY_POWER, ROBOTICS, GENETICS_BIO, BCI,
  FINTECH, CONSUMER_TECH plus ENERGY_MATERIALS (XOM/CVX/FCX), DEFENSE_SPACE (LMT/RTX/NOC),
  FINANCIALS (JPM/BRK-B/GS) and HEALTHCARE_STAPLES (LLY/COST/PG). Leader +10, runner-up +5 bonus.
- **LeadStockScorer leaderboard** with momentum, quality, cash runway, moat and sector bonus.
- **Scenario lab** — replay Pandemic 12.5y, Long −20%, Crash −55%, Overheat lock, BTC no-hold
  in isolation, without touching the paper book.
- **Backtest summary** — verified CAGR / MDD and annual returns (see below).

### 3. Broker connect (BYO-API)
- **Alpaca Markets** (`ALPACA_PAPER` / `ALPACA_LIVE`) — `/v2/account`, `/v2/positions`,
  `/v2/orders`, `/v2/assets` and `/v2/clock`. Fractionable symbols use notional market orders;
  non-fractionable ones fall back to a whole-share `qty` order at the latest trade price (and a
  rejected notional is retried once as qty). Sells use the full position quantity when the engine
  is exiting the whole position.
- **Korea Investment & Securities** (`KIS_PAPER` / `KIS_LIVE`) — OAuth `/oauth2/tokenP`,
  domestic balance `inquire-balance`, domestic `order-cash` (TTTC0012U buy / TTTC0011U sell),
  **US overseas balance** `overseas-stock/v1/trading/inquire-balance` (TTTS3012R / VTTS3012R,
  `NASD`/`NYSE`/`AMEX`, `TR_CRCY_CD=USD`), **US present balance** for USD cash and the KIS FX rate
  (CTRP6504R / VTRP6504R), and **US orders** (TTTT1002U buy / TTTT1006U sell live,
  VTTT1002U / VTTT1001U virtual) with a `/uapi/hashkey` header. KIS has no US market order for buys
  and no fractional shares, so US orders are sent as **limit orders ±0.4%** around the live price and
  quantities round down to whole shares. `BRK-B` ↔ `BRK.B` is normalised; the exchange is looked up
  through the KIS quote API (NAS → NYS → AMS).
- The KIS card shows **KRW cash, USD cash, US equity in USD, the KIS FX rate, US/KR holding counts**
  and up to 12 positions in both currencies.
- Keys live only in **expo-secure-store** on the device. There is no backend that receives them.
- Order dispatch is a three-way switch — **Off / Confirm / Auto** — plus a confirmation sheet before
  any live order.

### 4. Stock detail sheet
- Tap any row — Home watchlist, Home holdings, Engine signals, LeadStockScorer leaderboard — to open
  a dark bottom sheet with ticker, name, sector, live price and daily change.
- **Interactive SVG price chart** from the fetched daily closes with a 1M / 3M / 1Y switcher and
  dashed 200MA and held-entry lines.
- Engine metrics: 52-week high, drawdown from high, RSI 14, 200MA, fair value, LeadStockScorer
  momentum/quality, and the live 5x-Long / crash-bounce eligibility gates (plus the BTC cycle gate
  for BTC/IBIT).
- Quick action: `Execute pending signal` when one exists for that ticker, otherwise a $1,000 paper buy.

### 5. Settings & Pro
- EN / KR language, USD / KRW display currency.
- Strategy parameters: long max %, crash-bounce max %, vaccine max %, long entry discount,
  cash/MMF rate. Applied to the next scan only.
- Paper account reset; engine / data / security info; risk & non-advisory disclaimer.
- Pro paywall: **$4.99/mo · $29.99/yr (50% OFF) · $59.99 lifetime · 7-day trial**.
  This demo build never charges a card; store billing is connected in the release build.

### 6. Unattended auto-trading (GitHub Actions)
- `.github/workflows/auto-trade.yml` runs `scripts/auto_trade.ts` on US market days — four UTC crons
  (13:35 / 14:35 / 19:45 / 20:45) that the script resolves against **America/New_York** into an
  open slot (09:30–12:00 ET) and a close slot (14:30–16:00 ET), once per slot per day. Weekends,
  NYSE holidays and 13:00 early-close days are skipped.
- The runner fetches live Yahoo data for the 12-sector universe, refuses to trade on partial or
  fallback quotes, restores the engine book from `.state/`, runs the **same TripleEngine rules**
  (no quarterly HWM fee for a personal account), and writes a full audit table to the
  **GitHub Step Summary**.
- `TRADE_MODE=DRY_RUN` (default) logs simulated intents only. `TRADE_MODE=LIVE` submits through
  `AlpacaByoAdapter` or `KisByoAdapter`. Sells are sent first; buys are capped by broker cash and
  an optional `MAX_ORDER_USD`.
- State lives in an Actions cache (optionally **encrypted** with `STATE_SECRET`) and is reconciled
  against the broker at the start of every live run. A missing state with open broker positions
  stops the run instead of guessing track assignment.
- Full setup: **[AUTO_TRADE_SETUP.md](./AUTO_TRADE_SETUP.md)** — the exact Secrets are
  `BROKER_PROVIDER`, `TRADE_MODE`, `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY`, `KIS_APP_KEY`,
  `KIS_APP_SECRET`, `KIS_ACCOUNT_NO` (plus optional `KIS_PRODUCT_CODE`, `TRADE_CAPITAL`,
  `MAX_ORDER_USD`, `MIN_ORDER_USD`, `STATE_SECRET`, `SUMMARY_DETAIL`).

---

## Engine (`src/engine/tripleEngine.ts`)

Faithful TypeScript port of the final Python `GuruPickTripleEngine`
(`attachments/2026-12-12/Pasted text-ddc0d34bbe7545b3b41c3380ba56658c.txt`, English-default
USD paper config in `Pasted text-873834a96dba41db82c1f7d14f0fa54b.txt`).

| Rule | Value |
|---|---|
| Paper capital | **$100,000** |
| Universe hard gate | market cap ≥ **$500M**, avg daily $ volume ≥ **$5M**, cash runway ≥ 1y |
| Momentum score | 0.35 RS + 0.35 growth + 0.15 runway + 0.15 scale + sector bonus |
| LONG_400X (5x Long, +400%) | max 65% of NAV, tranche 25%, entry at ≥20% discount to fair value, take profit **+400%** |
| CRASH_BOUNCE | max 15%, tranche 50%, drawdown ≤ −50%, quality ≥ 70, runway ≥ 1.5y, moat intact, recent-low defended, rebound confirmed, take profit +25% / stop −15% / stop below recent low |
| PANDEMIC_VACCINE | max 15%, three tranches 30/35/35%, 11–15 years after the last pandemic, take profit **8× (+700%)**, stop −18% |
| DEFENSE_PARKING | CASH_MMF at 3.5%/yr (252 days), withdrawal order **cash/MMF → gold**, gold tapped only at ≥35% discount and max 25% per entry |
| Market overheat | S&P 500 ≥ +30% vs 200MA **or** VIX < 12.5 → new long/bounce entries locked (vaccine pre-accumulation still allowed) |
| BTC 4-year cycle | 2023 HOLD · 2024 HOLD · 2025 SELL_EXIT · **2026 STRICT_NO_HOLD**; later years follow `(year-2023) mod 4`: 1–2 HOLD, 3 SELL_EXIT, 4 STRICT_NO_HOLD. BTC/IBIT entries only in HOLD years; existing positions are force-exited otherwise. |
| HWM fee | Quarterly high-water-mark performance fee 15% |

Deltas from the Python reference are documented at the top of the engine file:
currency defaults are USD, the minimum order notional is $10 (Python's ₩10,000), events carry
structured reason codes/params instead of Korean sentences, and positions carry an `id` for UI keys.

### Experimental — NOT active: `StagedBreakoutScaler`

`StagedBreakoutScaler` (35% scout on breakout → 35% trend add → 30% final scale, with a rising
`invalidStopPrice`) is ported and unit-tested, but **deliberately not connected to the active
engine**. A 2015–2026/1970–2026 experiment showed its tight invalid stop causes 22/26 whipsaw
stop-outs: CAGR 30.93% → **12.93%**, and 1970–2026 MDD −45.33% → **−57.84%**. The active engine
stays `LONG_400X` + `CRASH_BOUNCE` + `VACCINE_BIO` + `BitcoinCyclePolicy` + `DynamicSectorLeaderTracker`.
Do not wire it into `step()` / scans without a new backtest that beats the proven engine.

### Backtest (verified)

App card data — **3중 엔진 + BTC 4년 주기 + 버핏 매도(영구 보유 폐지)** (2026-12-13,
`scratch/run_buffett_pinned2.py`; same rules as `src/engine/tripleEngine.ts`),
$100,000 start, 0.25% equity / 0.05% crypto fees, MMF 3.5%/yr, pre-tax:

| Period | CAGR | Max drawdown | S&P 500 hold | Final |
|---|---|---|---|---|
| 1970–2026 (57 yrs) | **23.11%** | −51.11% | +9.04% (−55.19%) | $13,823,737,878 |
| 2015–2026 (11 yrs) | **41.86%** | −27.38% | +12.70% (−33.72%) | $6,498,676 |

The user removed the never-sell bucket on 2026-12-13 (“평생 안파는거를 빼자”) and asked for
Buffett-style exits on the 5x Long track: +400% full take-profit, a one-time 50% trim once a
position is up 2× and above 1.8× its 200-day average, and a full exit after a year or more when
it is 25% below cost, under 0.85× the 200-day and down more than 15% over 12 months (tested with
crashed former leaders HPQ · NOK · BB · PTON · ZM). Same data, 5x take-profit only: 2015–2026
41.98% / −33.39% — the Buffett exits cut the 11-year MDD to −27.38%, below the S&P 500 hold.
Annual returns 2015–2026: +29.0, +48.3, +537.3, −5.9, +47.8, +86.2, +20.3, −12.2, +24.3, +16.0,
+14.2, +18.3 (%). These are the numbers rendered in the Engine tab’s backtest card
(`src/data/backtest.ts`, guarded by `test/backtestCard.test.ts`).

Yahoo adjusted-price pulls drift slightly between runs; the sim is chaotic, so two pulls can
differ by 1–2pp of CAGR. The numbers above come from one pinned snapshot saved at
`scratch/buffett_prices2.pkl` — recompute from that frame if you need to reproduce them.

Earlier run from the in-repo simulator (`scripts/backtest/run.ts`, 1억 원 start, after tax):
2015–2026 **30.87%** / −31.32% (44 long entries / 31 exits, 5W·4L bounce), 1970–2026
**12.18%** / −56.70% (221 / 183, 26W·20L); annual 2016–2026: +15.72, +37.80, −3.39, +71.14,
+68.79, +40.94, +64.86, −4.93, +11.22, +18.50, +45.06 (%).

Both are hypothetical. Survivorship bias (today's large caps are the universe) and the 2017
bitcoin spike (+565%) inflate the raw 2015–2026 number — after tax and slippage a realistic
live expectation is 15–25% a year. Past performance does not predict future results.

---

### Guru strategy modes (2026-12-17)

`Guru strategy modes (21)` follows a real manager's SEC book at a tap:

- **19 managers** parsed from 13F-HR information tables — Buffett, Klarman, Marks, Li Lu,
  Druckenmiller, Soros, Tudor, Dalio, Simons (Renaissance), AQR, Citadel, Ackman, Icahn, Third Point,
  Cathie Wood, Burry (Scion), Tepper, TCI, Tiger Global — plus two rule books:
  **guru consensus** (names held by three or more gurus at once, equal weight top 10) and
  **insider Form 4** (open-market purchases, code P, of eight founders/CEOs within 730 days).
- Each card shows the filing date, the real 13F weights and **book coverage** — the share of the
  manager's assets the shown top names represent (Renaissance top 10 ≈ 12%, Li Lu ≈ 100%). The clone
  renormalizes those names to 100%, and the card says so when that makes it more concentrated than
  the fund. 13Fs older than six months are flagged.
- **Defense sleeve**: pure 100% follow, park 20% or 30% (SGOV 80 / GLD 20 inside the sleeve).
- **Library**: category chips (value / macro / quant / activist / growth / insider / consensus),
  search over guru, fund, ticker and issuer, three sorts, 2–3 guru compare (filing date, position
  count, coverage, clone CAGR/MDD, overlapping tickers), expandable holdings table with 13F values,
  SC 13D event for activists, and the manager's reported fund return with its period and basis.
- **Clone backtest** per book (2015-01-02 → today, monthly rebalance, 0.05% cost) shown next to the
  look-ahead warning: the run uses today's filings, so it is a read on how the rules behave, not an
  expected return. The $100,000 paper account is the forward test.
- **Engine** (`src/engine/guruClone.ts`): targets = renormalized holdings × (1 − defense%), rebalance
  when a target drifts 1% of NAV (sells first, buys after), fund buys from the defense sleeve, and
  sell the previous guru's names on a switch (`GURU_SWITCH_EXIT`). Nothing is sent to a broker unless
  one is connected.

Data pipeline (SEC EDGAR only, no paid feed):

- `scripts/sec/guru_sync.py` → `src/data/gurus.generated.json` — submissions API + 13F information
  tables, CUSIP→ticker via OpenFIGI (with a committed fallback map), SC 13D cover pages, Form 4 XML.
  A missing mapping is recorded as a warning, never filled with a guessed ticker.
- `scripts/backtest/guru_clones.py` → `src/data/guruBacktests.generated.json` — Yahoo adjusted daily
  prices for every clone book (pure and 30% parked).
- `.github/workflows/guru-sync.yml` — weekly (Tue 07:00 KST) and manual: regenerate both files, run
  `npx tsc --noEmit` and `npm test`, and commit only when the data changed and the tests pass.

## Development

```bash
npm install
npm test                 # 163 unit tests: engine + presets/rules + broker + indicators + scaler
                         # + briefing / allocation / 12-sector heatmap / backtest card / position merge
npx tsc --noEmit         # 0 errors
npm run web              # web preview
npx expo run:android     # local Android build (needs SDK)
```

### Verification artifacts
- `test/tripleEngine.test.ts` — BTC cycle, sector RS, scorer, vaccine pool, all three tracks,
  waterfall, HWM, regime, signal application.
- `test/briefing.test.ts` / `allocation.test.ts` / `sectors.test.ts` — one-line briefing tones,
  allocation targets & drift, and the 12-sector heatmap (ranks, day-change averaging, colours).
- `test/kisOverseas.test.ts` — KIS US routing (6-digit vs ticker), live/virtual TR IDs, limit price,
  hashkey header, exchange lookup, `BRK-B`↔`BRK.B`, and the merged KRW/USD balance.
- `test/alpacaFractional.test.ts` — notional vs whole-share fallback, sub-one-share rejection,
  full-position sells and the one-time notional→qty retry.
- `test/autoTrade.test.ts` — ET session/DST/holiday/early-close logic, DRY_RUN intents, slot dedupe,
  order caps, sell-before-buy ordering and broker reconciliation.
- `test/positionMerge.test.ts` — same `(ticker, track)` merged into one row (summed shares,
  weighted-average entry, cost preserved), distinct tracks kept apart, `trimmed` / earliest
  `openedAt` / max `stopLow`·`trancheStep` preserved, and `applyPaperBuy` not adding a row on the
  second `Paper buy · $1,000`.
- `shots/home/` — the position-weight donut and merged rows at 360×800 (KO/EN, 5 and 10 tickers)
  and 320×700 (KO), captured by `scripts/shoot_home.py` with the same Playwright + fixture setup.
- `shots/apk3/412x915_*.png` — EN/KO home briefing, allocation gauge, 12-sector heatmap,
  sector drill sheet, strategy portfolio cards and the 4-line criteria card.
- `shots/412x915_*.png`, `shots/360x800_*.png` — onboarding, Home, Engine (scanned, sectors,
  backtest, scenario), Broker, Settings, Pro at 412×915 and 360×800.
- `scripts/shoot.py` — Playwright capture script; `scripts/quote_proxy.py` + `qa/fixtures/`
  serve real 1-year Yahoo daily bars for web QA (CORS).

### Quotes
`src/lib/quotes.ts` calls the Yahoo Finance chart API on-device, computes MA20/MA200, RSI14,
52-week peak, 10-day low, previous high and 1/3/6/12-month returns, caches for 5 minutes and
falls back to deterministic sample prices when offline or rate-limited. Set
`EXPO_PUBLIC_QUOTE_BASE` to a proxy for web QA.

### Android APK
1. Create a GitHub repository and push this folder.
2. Actions → **build-apk** → Run workflow (or push to `main`).
3. The workflow runs `tsc`, engine tests, `expo prebuild`, Gradle `assembleRelease` (arm64-v8a)
   and attaches `apexquant.apk` to a GitHub Release.

No signing keystore, API key or secret is committed (`.gitignore` covers `*.jks`, `*.keystore`,
`.env`, `.secrets/`).

---

## Privacy & security

- Paper book, settings, signals and NAV history: AsyncStorage on the phone.
- Broker API keys: expo-secure-store (encrypted), never AsyncStorage, never a server.
- Web build (QA only) falls back to localStorage for keys because SecureStore is native-only.
- No analytics, no tracking, no third-party SDK beyond Expo and Yahoo quotes.

## Known limits (MVP)

- Yahoo's chart endpoint is unofficial and rate-limited; the app degrades to labelled cached data,
  and the auto-trader refuses to trade when any universe quote is missing.
- Pro billing is a local demo; wire Google Play Billing / RevenueCat before release.
- KIS supports **no US market order for buys and no fractional shares**; orders are limit ±0.4% and
  whole shares. An unfilled limit can stay open until the US close — the next run reconciles from
  the broker and may see a different book.
- The auto-trader's Actions cache can be evicted after 7 idle days; if state disappears while the
  broker holds positions the run stops safely and asks for a reconcile.
- GitHub cron is not punctual (minutes to tens of minutes) and is paused after 60 days without repo
  activity.
- No push notifications yet (signals update on scan / app open).

---

## 한국어 요약

2026-12-17 추가 — **구루별 전략 모드(21)**: 버핏·클라만·막스·리루·드러켄밀러·소로스·튜더·달리오·사이먼스·
AQR·시타델·애크먼·아이칸·서드포인트·캐시우드·버리·테퍼·TCI·타이거글로벌 19명의 최신 13F 북과
**구루 컨센서스**(3명 이상 겹친 상위 10), **내부자 Form 4**(창업자·CEO 장내 매수)를 탭 한 번으로 따라갑니다.
방어 슬리브는 순수 100% / 20% / 30%(SGOV 80·GLD 20) 중에서 고르고, 카드에 13F 기준일·원래 비중
(coverage)·클론 백테스트(사후 편향 고지)를 함께 띄웁니다. 데이터는 SEC EDGAR만 쓰고
(`scripts/sec/guru_sync.py` → `src/data/gurus.generated.json`), `guru-sync` 워크플로가 주 1회 갱신합니다.

ApexQuant는 용따 님의 `GuruPickTripleEngine`을 그대로 옮긴 **본인 운용형 퀀트 자동화·모의투자 앱**입니다.
$100,000 모의 계좌로 시작하고, Alpaca/한국투자증권 API 키를 직접 넣어 연결하면 엔진 시그널을
증권사로 보낼 수 있습니다. 한국투자증권은 **미국 해외주식 잔고(달러 예수금·환율)** 와
**미국 지정가 주문(±0.4%)** 까지 지원하고, GitHub Actions 크론으로 **미국장 무인 자동매매**
(기본 `DRY_RUN`)를 돌릴 수 있습니다. 투자 조언·자산 운용이 아니며, BTC 4년 주기
(`2026 STRICT_NO_HOLD`), 동적 섹터 RS 리더, 장기 +400%·급락 반등·팬데믹 백신 8배·현금/금
워터폴 규칙을 그대로 구현했습니다. API 키는 기기의 암호화 저장소에만 보관합니다.

## 정직한 백테스트 (`scripts/backtest`)

앱의 실제 엔진을 과거 일봉으로 돌려 S&P500(SPY) 보유와 비교한다.

- ① 앱 방식 그대로 · ② 다음날 시가 체결 + 수수료 0.25% + 슬리피지 0.05% + 양도세 22%(연 250만 원 공제) + 그때 단기금리 · ③ ②에 더해 2015년 당시 대형주 30개(결과를 모르고 고른 종목)
- 기간: 전체 2015~, 앞 2015~2020, 뒤 2021~
- 실행: GitHub → Actions → **backtest** → Run workflow. 결과는 실행 요약과 `backtest-results` 아티팩트.
- 로컬: `npx tsx scripts/backtest/run.ts fetch && npx tsx scripts/backtest/run.ts run`

### 올빵 전략 백테스트 (`run.ts allin`)

> 실험·레거시 경로 — 앱과 기본 자동매매는 `src/engine/tripleEngine.ts` 를 쓴다. 아래 올빵 규칙(`src/engine/allIn.ts`)은 서로 다른 엔진이다.

현금 0 · 과잉하락 지수 매집 · 비트코인 4년 주기 · 팬데믹 규칙을 `src/engine/allIn.ts`(자동매매와 같은 코드)로 돌린다.
2026-12-13 결과(세후, 2015년 당시 인프라 대형주): 전체 2015~ 연 62.1% / 최대 낙폭 -40.9%, 뒤 구간 2021~ 연 27.3% / -24.6%.
같은 조건 SPY 보유: 10.9% / -33.7%, 10.4% / -24.5%. 비트코인·팬데믹 규칙은 과거를 보고 만든 규칙이라 앞 구간이 부풀어 있다.
재무는 SEC 공시(무료, `SEC_USER_AGENT` 필요)를 공시일 기준으로만 쓴다.
