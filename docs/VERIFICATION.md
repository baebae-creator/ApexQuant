# Verification — ApexQuant MVP

Date: 2026-12-12 (Asia/Seoul)
Build: `0.1.0` (Expo SDK 58 · React Native 0.88 · React 19)

## 1. TypeScript

```
$ npx tsc --noEmit
(no output, exit 0)
```

## 2. Engine unit tests

```
$ npm test            # tsx --test test/tripleEngine.test.ts
# tests 40
# pass 40
# fail 0
```

Covered (30 engine + 7 broker contract + 2 indicator + 1 regression guard):
- English-default USD paper config ($100,000 · $500M market cap · $5M dollar volume).
- BTC 4-year cycle (2023–2026 explicit, 2027–2030 formula), entry block, forced exit.
- Dynamic sector RS (1m 25% / 3m 45% / 6m 30%), leader/runner-up margin, sector bonus.
- LeadStockScorer hard gates, formula values, moat bonus, anchor priority.
- Vaccine pool separation and universe protection.
- LONG_400X discount entry, 25% tranche, 65% cap, +400% exit.
- CRASH_BOUNCE all six gates, each failure code, +25% target / −15% / recent-low stop.
- PANDEMIC_VACCINE 12.5-year window, 3 tranches within 15%, 8× (+700%) exit, −18% stop.
- DEFENSE_PARKING daily 3.5%/252 interest; cash → gold waterfall; gold 25% tap cap.
- Quarterly HWM 15% settlement and cash withdrawal.
- Step payload (year, btcCycleRule, sectorLeadership, portfolioSummary, hwmSettlement).
- Market regime guard (+30% / VIX <12.5 overheat; −15% / VIX ≥28 panic).
- `applySignal` buy funding and full-track sell.
- Broker contract: exact `OrderIntent` fields, `ALPACA_PAPER/LIVE` and `KIS_PAPER/LIVE` ids,
  no-key QUEUED path, zero-notional INVALID, KIS non-6-digit INVALID.
- Indicator math: recent low excludes today (low-breach gate), 52-week peak, MA20, RSI.
- `StagedBreakoutScaler` (experimental): 35/35/30 tranche sizing, average price, rising
  invalid stop, trend guards, minimum order, structural-break exit — plus a regression test
  proving the active `step()` never emits `EARLY_BREAKOUT_STAGED`.

## 3. Web export

```
$ EXPO_PUBLIC_QUOTE_BASE=http://127.0.0.1:8099 npx expo export --platform web
Exported: dist
```

- 1 JS bundle, no build errors.
- Browser console: **0 errors** on both viewports.
- Quotes served from `qa/fixtures/` — 29 real Yahoo Finance 1-year daily charts
  (26 universe tickers + ^GSPC + ^VIX + KRW=X), fetched 2026-12-12.

## 4. Screenshots

Captured with Playwright (`scripts/shoot.py`) at DPR 2.

### 412 × 915
- `shots/412x915_00_onboarding_1.png` — language / first-run
- `shots/412x915_00_onboarding_2.png` — keys stay on device
- `shots/412x915_00_onboarding_3.png` — paper first + disclaimer checkbox
- `shots/412x915_01_home.png` — empty paper account
- `shots/412x915_02_home_sample.png` — sample portfolio, NAV / regime / BTC cycle / allocation
- `shots/412x915_03_home_watchlist.png` — watchlist + open positions
- `shots/412x915_04_home_positions.png` — positions detail
- `shots/412x915_05_engine.png` — engine before scan (BTC cycle card)
- `shots/412x915_06_engine_scanned.png` — 3 live signals + auto-execute
- `shots/412x915_07_engine_sectors.png` — dynamic sector leadership + leaderboard
- `shots/412x915_08_engine_backtest.png` — backtest summary + annual returns
- `shots/412x915_09_scenario.png` — crash-bounce scenario result
- `shots/412x915_10_broker.png` — Alpaca + KIS connect
- `shots/412x915_11_broker_security.png` — routing, key storage, disclaimer
- `shots/412x915_12_settings.png` — language, currency, Pro, strategy params
- `shots/412x915_13_settings_bottom.png` — paper book reset, disclaimer, data
- `shots/412x915_15_settings_ko.png` — Korean
- `shots/412x915_16_home_ko.png` — Korean home
- `shots/412x915_17_pro_ko.png` — Pro sheet (Korean)

### 360 × 800
- `shots/360x800_01_home.png` … `360x800_14_pro.png` — same flow, narrow viewport.

## 5. Layout checks

- Android safe-area: `SafeAreaProvider` at root, `src/lib/insets.ts` falls back to
  `StatusBar.currentHeight` when edge-to-edge reports 0; top ≥ 12, bottom ≥ 10.
- Tab bar pads by `max(insets.bottom, 10)`; scroll content pads the same, so nothing sits
  under the navigation bar.
- Width overflow scan (`scrollWidth > clientWidth` + `overflow: hidden`) reports only
  intentional one-line truncations:
  - Home signal summary subtitle (1 line by design)
  - Pro plan perk line (1 line by design)
- No horizontal page overflow at either width.
- All numbers use `numberOfLines={1}` and fixed columns; 100.0% and $111,421.29 fit at 360.

## 6. Deliberately not active

The staged breakout scaler is shipped as an isolated, tested class only. Its tight invalid stop
produced 22/26 whipsaw stop-outs in the 2015–2026 experiment (CAGR 30.93% → 12.93%; 1970–2026
MDD −45.33% → −57.84%), so it is not called by `step()`, `scan` or any track allocation.

## 7. Not verified here

- Real Alpaca / KIS API calls (no account keys in this build; adapters compile and follow
  documented REST shapes).
- Native Android build/install (no repo/CI run yet; workflow is ready and mirrors the
  working GuruPick/VaultGuard pipelines).
- Store billing (Pro is a local demo; no charge).
- Yahoo endpoints from a real device (web QA used fixture proxy; native uses the same chart
  API directly, with cached fallback).
