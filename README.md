# ApexQuant

A **self-directed guru-clone automation and paper-trading tool** for Android (Expo / React Native).

The app does one thing: it follows **one guru's SEC-disclosed book**, at **the share of your money you pick**,
and leaves the rest in plain USD cash. Everything else that used to be here — the triple engine, the
13F-clone 70/30 preset, the SGOV/GLD defense sleeve — is gone (2026-12-17).

> **Not investment advice.** ApexQuant does not manage assets, does not place discretionary trades and
> does not recommend securities. You choose the manager to copy, you connect your own broker account,
> and every order is submitted on your instruction. Markets can lose money — including all of it.
> See the in-app disclaimer.

---

## The model in one paragraph

1. Pick a guru from the library — **124 strategies** built from SEC EDGAR filings: 81 13F funds,
   40 Form 4 insiders, an aggregate *insider open-market buys* book, a *guru consensus* book and a
   *fresh 13D/13G* activist book.
2. The engine renormalizes that guru's **top 15 holdings** to 100% and multiplies by **your allocation**
   (`25 / 50 / 75 / 100%`, adjustable in 5%p steps). The remaining share of the book is **cash** —
   the app never buys SGOV, GLD or any other parking asset for you.
3. When a target drifts 1% of NAV (min $50), the next scan sells the excess / buys the shortfall —
   sells first, buys with cash. Lowering the allocation sells down to cash; raising it buys back.
4. Switching guru sells the previous manager's names (`GURU_SWITCH_EXIT`) so the book never becomes a mix.
5. If a guru has **no targets** (e.g. the insider book in a month with no Form 4 purchases), the whole
   book simply stays in cash.

Every 13F is a quarter-end snapshot filed up to 45 days later. The cards state that, print the filing
date, the original weight of the followed names (`coveragePct`) and the **look-ahead / survivorship bias**
of the clone backtest — on the card, in both languages. Do not remove those sentences.

---

## What is in the app

### 1. Home — portfolio, guru, allocation
- **AI one-line briefing**: one sentence from live Yahoo data (S&P vs 200-day, VIX) plus the guru you
  follow and your allocation %. Rule engine, no server call, EN + KO.
- Total paper NAV, today's P&L, total return, NAV sparkline, paper-book start.
- **Following card** — the guru's face photo, fund, 13F size, filing date, top names, tap to the engine tab.
- **My allocation card** — 25/50/75/100 chips + −/+ stepper (5%p), showing the amount that goes in and
  the amount that stays in cash. Defaults to 100%.
- **Allocation gauge** — stock (guru clone) vs cash, current against target with drift in points.
- Market temperature card (S&P vs 200-day, VIX) — context only, not a rule.
- Signal summary, **open positions** with a weight donut, and the **guru book** list with per-name weight,
  sparkline and daily change.

### 2. Engine — guru card, allocation, backtest, library, signals
- **Guru card**: photo, fund, 13F size/positions/date, coverage, 1Y 13F return, 13D/Form 4 badges, the
  **top-15 target weight table** (original weight and the weight after your allocation), the cash note and
  the look-ahead warning.
- **My allocation** card (same control as Home).
- **Clone backtest**: pure 100% numbers (CAGR/MDD/Sharpe, annual bars, S&P comparison, final equity) next to
  **your allocation** — annual returns scaled by the weight with cash at 0%, labelled as a simple
  proportional estimate. Gurus without a precomputed clone backtest show the precomputed **13F price
  return (1Y / quarter)** instead, so nothing is calculated on the phone at scan time.
- **Guru library (124)** — kind chips (13F · activist 13D · insider Form 4 · consensus), search by name /
  fund / ticker / issuer, sort by 13F size / latest filing / name, **follow / compare / details**.
  Details open the **full portfolio** (weight, 13F value, quarter-over-quarter change, 6-quarter weight
  trend, estimated cost basis and current premium/discount), 6-quarter 13F assets, recent 13D/13G filings,
  Form 4 transactions, the guru's public fund CAGR with its basis, and the limits.
- **Signals**: execute / dismiss, `Execute all` (sells first), executed-today count.
- **Execution mode**: signal only / paper auto / BYO with confirmation.

### 3. Guru data & faces
- `src/data/gurus13f.generated.json` — SEC EDGAR 13F-HR (83 gurus, 81 with holdings), per-holding weight,
  value, change, 6-quarter trend, estimated average cost, current price and premium; `consensus`,
  `overlap`, `fresh13d`, quarter dates.
- `src/data/form4.generated.json` — 40 Form 4 insiders with their transactions.
- `src/data/guruBacktests.generated.json` — precomputed clone backtests (2015-01-02 → latest, monthly
  rebalance, 0.05% cost) for the core books; pure 100% only.
- `assets/gurus/*.jpg` — **64 real 256×256 portraits** (39 shared with GuruPick, the rest from Wikimedia
  Commons: Howard Marks, Cliff Asness, Cathie Wood, Jamie Dimon, Larry Fink, Bob Iger, Sundar Pichai, …).
  Funds and institutions without a portrait (AQR code, D.E. Shaw, Harvard, …) fall back to a clean
  initials avatar; the three synthetic books use an icon avatar (consensus / Form 4 / 13D).

### 4. Broker connect (BYO-API)
- **Alpaca** (`ALPACA_PAPER` / `ALPACA_LIVE`) — account, positions, orders, assets, clock; fractional
  notional orders with a whole-share fallback and a one-time notional→qty retry.
- **Korea Investment & Securities** (`KIS_PAPER` / `KIS_LIVE`) — OAuth, domestic and US balances, US limit
  orders ±0.4% with `/uapi/hashkey`, `BRK-B` ↔ `BRK.B`, exchange lookup (NAS → NYS → AMS).
- Keys live only in **expo-secure-store**. No backend receives them.
- Order dispatch: **Off / Confirm / Auto**, plus a confirmation sheet before any live order, and a
  micro-order guard ($50 or 2% of NAV).

### 5. Stock detail sheet
Live price, 1M/3M/1Y SVG chart with 200MA and your entry line, 52-week high, drawdown, RSI, 200MA,
fair value (200MA + 8%), **your guru weight in this name** (or “not in book”), the guru-book context,
and `Execute pending signal` when one exists.

### 6. Settings
Language (EN/KO), display currency, Pro, the guru card, the allocation control, execution policy,
paper-account reset, version/data/security info, disclaimers.
Pro: **$4.99/mo · $29.99/yr · $59.99 lifetime**.

### 7. Unattended auto-trading (GitHub Actions)
`.github/workflows/auto-trade.yml` runs `scripts/auto_trade.ts` on US market days (four UTC crons resolved
to an open slot 09:30–12:00 ET and a close slot 14:30–16:00 ET, once per slot; weekends, NYSE holidays and
13:00 early closes skipped). The runner uses **the same guru engine** (`planGuruClone`) with
`GURU_ID` + `ALLOC_PCT` and the risk guard (stop-loss / account MDD) from env or `auto-trade.config.json`
(Settings → *Unattended engine config* exports that file), refuses to trade on partial/fallback quotes,
sends sells first, caps buys by cash and `MAX_ORDER_USD`, reconciles against the broker in LIVE mode and
writes the audit table to the **GitHub Step Summary**. `TRADE_MODE=DRY_RUN` by default.
See **[AUTO_TRADE_SETUP.md](./AUTO_TRADE_SETUP.md)**.

---

## Development

```bash
npm install
npx tsc --noEmit         # 0 errors
npm test                 # 100 tests
npm run web              # web preview
npx expo run:android     # local Android build (needs SDK)
```

### What the tests cover
- `gurus.test.ts` — 80+ 13F gurus with valid holdings, 4 kinds, 40 Form 4 insiders, allocation choices and
  clamping, **target sum = allocation and no SGOV/GLD**, top-15 renormalization, quote list capped at the
  followed names, portrait files on disk, backtests vs 13F-return fallback, 6-quarter history and
  estimated-cost consistency, `overlap` holders.
- `guruClone.test.ts` — build, allocation 50% (half cash), lowering (sell to cash), raising (buy with cash),
  1% band, sell-before-buy, cash-only buying, guru switch exit, empty targets = cash, $50 floor, exact sells.
- `autoTrade.test.ts` — ET sessions/DST/holidays/early close, slot dedupe, sell-before-buy planning,
  allocation 50% in DRY_RUN, guru switch sell, broker reconciliation, summary rendering.
- `allocation.test.ts` / `briefing.test.ts` — two-bucket gauge targets & drift, briefing tones.
- `positionMerge.test.ts` / `orderGuard.test.ts` — one row per (ticker, track), micro-order guards.
- `alpacaFractional.test.ts` / `kisOverseas.test.ts` / `broker.test.ts` — broker adapters.

### Verification artifacts
- `shots/guru_v2/*.png` — home with the allocation control (100% / 50%), engine guru card with photo,
  clone backtest (100% vs my weight), library open/search/details with the full portfolio table, signals.
  Captured by `scripts/shoot_guru_v2.py` and `scripts/shoot_library.py` (Playwright + `qa/fixtures/`).

### Quotes
`src/lib/quotes.ts` calls the Yahoo Finance chart API on-device for **only the followed top-15 names plus
holdings**, computes MA20/MA200, RSI14, 52-week peak, 10-day low and 1/3/6/12-month returns, caches for
5 minutes and falls back to deterministic sample prices when offline.

### Android APK
Actions → **build-apk** → Run workflow (or push to `main`). The workflow runs `tsc`, tests,
`expo prebuild`, Gradle `assembleRelease` and attaches `apexquant.apk` to a GitHub Release.
No keystore, API key or secret is committed.

---

## Privacy & security
- Paper book, settings, signals, NAV history: AsyncStorage on the phone.
- Broker API keys: expo-secure-store (encrypted), never AsyncStorage, never a server.
- No analytics, no backend, no account required.

## Known limits
- 13F is a quarter-end snapshot filed up to 45 days late; the book may already have changed.
- The clone renormalizes the top 15 names, so it is more concentrated than the fund (`coveragePct` shows
  how much of the real book those names were).
- Clone backtests assume you already knew today's filings (look-ahead + survivorship bias) — behavior of
  the rules, not expected return. The paper account is the forward test.
- Following a Form 4 insider is a single-stock strategy (their own company); the aggregate insider book
  can be small or empty.
- KIS has no US market orders: US orders are limit orders ±0.4%, whole shares only.

---

## 한국어 요약

아펙스퀀트는 **구루 전략 하나만** 따라가는 모의투자·자동화 도구입니다(2026-12-17 개편).

- **전략**: SEC 공시로 만든 124개 전략 중 하나를 고릅니다 — 13F 펀드 81곳, Form 4 내부자 40명,
  내부자 장내 매수·구루 컨센서스·최근 13D/13G 행동주의 합성 북. 구루픽과 같은 실사 얼굴 사진
  (64명분)이 붙습니다.
- **투자 비중**: 내 자금 중 몇 %를 이 전략에 넣을지 25/50/75/100% 칩과 ±5%p 로 정합니다. 나머지는
  **SGOV·GLD 없이 순수 현금(USD)** 입니다. 비중을 낮추면 다음 스캔에서 초과분을 팔아 현금이 되고,
  높이면 현금으로 더 삽니다. 기본값 100%.
- **추종 범위**: 그 구루의 상위 15종목을 100%로 재정규화한 뒤 투자 비중을 곱합니다. 전체 보유는
  라이브러리 '자세히'에서 비중·13F 금액·분기 증감·6분기 추이·예상 평단가·괴리율까지 볼 수 있습니다.
- **백테스트**: 핵심 북은 2015~2026 클론 백테스트(100% 순수)를, 나머지는 미리 계산된 13F 수익률을
  보여 줍니다 — 앱에서 매번 새로 돌리지 않습니다. 사후 편향 고지는 카드에 그대로 남깁니다.
- **리스크 가드**(0.2.3): 개별 종목 손절선(기본 −15%, 30일 재매수 금지)과 계좌 MDD 서킷브레이커
  (기본 −20%, 신규 매수만 차단)를 켜고 %를 바꿀 수 있습니다. 스캔·러너·백테스트가 같은 규칙을 씁니다.
- **자동매매**: GitHub Actions 가 같은 엔진·같은 리스크 가드로 `GURU_ID`·`ALLOC_PCT`·`risk`
  (또는 `auto-trade.config.json`) 대로 주문합니다. 기본은 DRY_RUN.
