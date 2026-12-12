# ApexQuant

A **self-directed quant automation and paper-trading tool** for Android (Expo / React Native).
It ports the user's `GuruPickTripleEngine` strategy — three tracks, a cash/gold waterfall,
a Bitcoin 4-year cycle policy and dynamic sector relative-strength leadership — into an
on-device app with a $100,000 paper account and bring-your-own broker API keys.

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
- Empty-state actions: run a scan or load a sample paper book.

### 2. Engine & Signals
- **Strategy & rules** (top of the tab, mirrored in Settings): three presets —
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
  `/v2/orders` (notional market orders).
- **Korea Investment & Securities** (`KIS_PAPER` / `KIS_LIVE`) — OAuth `/oauth2/tokenP`,
  domestic balance `/uapi/domestic-stock/v1/trading/inquire-balance`, market order
  `/uapi/domestic-stock/v1/trading/order-cash`.
- Keys live only in **expo-secure-store** on the device. There is no backend that receives them.
- Mirror engine signals to the broker (Pro), auto-sync new signals (Pro), and a confirmation
  sheet before any live order.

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

| Period | CAGR | Max drawdown | Long entries / +400% exits | Bounce |
|---|---|---|---|---|
| 2015–2026 | **30.87%** | −31.32% | 44 / 31 | 5W · 4L |
| 1970–2026 | **12.18%** | −56.70% | 221 / 183 | 26W · 20L |

Annual returns 2016–2026: +15.72, +37.80, −3.39, +71.14, +68.79, +40.94, +64.86, −4.93,
+11.22, +18.50, +45.06 (%).

Backtests are hypothetical and include survivorship bias (today's winners were in the universe);
they exclude taxes, slippage and fees. Past performance does not predict future results.

---

## Development

```bash
npm install
npm test                 # 71 unit tests: engine + presets/rules + broker + indicators + scaler
                         # + briefing / allocation / 12-sector heatmap (node:test + tsx)
npx tsc --noEmit         # 0 errors
npm run web              # web preview
npx expo run:android     # local Android build (needs SDK)
```

### Verification artifacts
- `test/tripleEngine.test.ts` — BTC cycle, sector RS, scorer, vaccine pool, all three tracks,
  waterfall, HWM, regime, signal application.
- `test/briefing.test.ts` / `allocation.test.ts` / `sectors.test.ts` — one-line briefing tones,
  allocation targets & drift, and the 12-sector heatmap (ranks, day-change averaging, colours).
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

- Yahoo's chart endpoint is unofficial and rate-limited; the app degrades to labelled cached data.
- Pro billing is a local demo; wire Google Play Billing / RevenueCat before release.
- KIS adapter routes **domestic** 6-digit codes; overseas KIS routing is a later step.
- Alpaca orders use notional market orders; fractional/whole-share controls can be added later.
- No push notifications yet (signals update on scan / app open).

---

## 한국어 요약

ApexQuant는 용따 님의 `GuruPickTripleEngine`을 그대로 옮긴 **본인 운용형 퀀트 자동화·모의투자 앱**입니다.
$100,000 모의 계좌로 시작하고, Alpaca/한국투자증권 API 키를 직접 넣어 연결하면 엔진 시그널을
증권사로 보낼 수 있습니다. 투자 조언·자산 운용이 아니며, BTC 4년 주기(`2026 STRICT_NO_HOLD`),
동적 섹터 RS 리더, 장기 +400%·급락 반등·팬데믹 백신 8배·현금/금 워터폴 규칙을 그대로 구현했습니다.
API 키는 기기의 암호화 저장소에만 보관합니다.
