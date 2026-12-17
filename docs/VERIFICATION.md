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
$ npm test            # tsx --test test/*.test.ts
# tests 52
# pass 52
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

### apk-2 (`scripts/shoot_apk2.py`, 412×915 and 360×800)
- `apk2_*_01_home_top.png` — Home hero with `LIVE · HH:MM:SS`
- `apk2_*_03_detail_nvda.png` — stock detail sheet (chart, metrics, eligibility, paper buy)
- `apk2_*_04_detail_1y.png` — 1Y timeframe
- `apk2_*_05_detail_metrics.png` — scrolled metrics / gates
- `apk2_*_06_engine_rules_top.png` — Strategy & rules card at the top of Engine
- `apk2_*_07_engine_rules_custom.png` — custom rules + BTC cycle card below
- `apk2_*_08_engine_leaderboard.png` — leaderboard rows are tappable
- `apk2_*_09_settings_rules.png` — same card in Settings
- `apk2_412x915_10-11_*_ko.png` — Korean rules card on Settings and Engine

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

## 5-B. apk-2 additions (2026-12-12 23:5x KST)

- **Strategy & rules** (`src/engine/presets.ts`, `src/components/StrategyRules.tsx`): three presets
  and custom rules — take profit 200/400/700%, crash-bounce −30/−50/−60%, stop-loss ON/OFF,
  BTC 4-year gate ON/OFF, execution mode. Values are applied to `StrategyConfig`
  (`long400xMaxAllocRatio`, `longDiscountThreshold`, `crashDrawdownThreshold`, `longTakeProfitPct`,
  `stopLossEnabled`, `bounceStopLossPct`, `btcCycleGateEnabled`) so `step()` changes behaviour;
  badge is derived (`matchPreset`) and flips to Custom on any deviation.
- **Live quotes**: full Yahoo refresh on mount and on foreground return, light refresh
  (watchlist + ^GSPC + ^VIX) every 60s while active; `LIVE · HH:MM:SS` / `OFFLINE DATA` in the
  Home hero and Engine status row. `loadQuote` now keeps the last good live quote instead of
  swapping in a synthetic one when Yahoo rate-limits.
- **Stock detail sheet** (`src/components/StockDetail.tsx`): tapped from Home watchlist, Home
  holdings, Engine signals and the LeadStockScorer leaderboard. SVG chart with 1M/3M/1Y and dashed
  200MA / entry lines, metrics, eligibility gates, and execute-signal-or-$1,000-paper-buy action.
- **Status bar**: a solid `#0B0E14` backdrop (`insets.top` tall, `pointerEvents="none"`,
  `zIndex: 40`) sits above the shell so scrolled cards never show through the system clock.
- Unit tests added in `test/rules.test.ts` (12): preset values/badge, discount entry by preset,
  allocation cap, bounce threshold, take-profit per preset and +700% custom, stop-loss OFF for
  bounce and vaccine, BTC gate OFF for entry and forced exit, and `step()` differences.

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

---

## 8. 2026-12-15 — main strategy switched to `13F clone 70% + defense / dip 30%` (0.1.9 · vc11)

User decision: "이거로 싹 바꾸자" — the 13F mode becomes the **default (main)** strategy and the
triple engine is kept as a selectable secondary preset.

- New `src/data/thirteenF.ts`: Duquesne 35% (NTRA 25 · STX 20 · AMZN 20 · TSM 20 · TEVA 15),
  Renaissance 35% (MU 25 · AMD 20 · GOOGL 20 · PLTR 20 · CRWD 15), SGOV 24% + GLD 6% standby,
  dip rule −12% / +5% / −7% / 10 days, 8% of NAV per dip, max 3 concurrent.
- New `src/engine/thirteenF.ts`: `planThirteenF()` (dip exits → dip entries → 1%-of-NAV band
  rebalance, sells before buys) and `applyTfSignal()` (SGOV standby funds dips, $50 minimum order,
  same-ticker position merge). Dip positions sit inside the 30% defense sleeve, so the 13F clone
  weights are never sold to fund a dip.
- Store: `tuning.mode` (`THIRTEEN_F` default, `TRIPLE` secondary), TF scan path, TF signal execution,
  TF rows in the track allocation, mode-aware quote loading (TF tickers fetched in 13F mode).
- UI: strategy-mode selector, 13F mode card (weights + dip rules + look-ahead label), 13F backtest
  card, Home 13F sleeve card, 13F watchlist, gauge targets 70/6/24, briefing lines for the 13F mode.
- Backtest (`scratch/tf_backtest.py`, Yahoo adjusted daily bars 2015-01-02 ~ 2026-12-14,
  0.05% per trade, before tax):
  - **+25.46% CAGR / −40.80% MDD / Sharpe 0.99** (S&P 500 +12.58% / −33.72%), $100,000 → $1,502,904
  - 2020-06 ~ 2026-12: +34.79% CAGR, S&P 500 +15.02%
  - dip rule off, same account: +23.59% CAGR / −33.30% MDD — the dip overlay raised return **and**
    drawdown; both numbers are on the card.
  - 1,409 dip trades, 57.6% win (655 take-profit · 398 stop · 356 ten-day exits).
  - **Holdings are the latest 13F filings, fixed today → look-ahead + survivorship bias.** Names
    enter at their listing date (NTRA 2015-07, CRWD 2019-06, PLTR 2020-09) and their weight waits
    in T-bills before that (SGOV from 2020-06, BIL before). The card states this.

Verification for this build:

```
$ npx tsc --noEmit
(no output, exit 0)

$ npm test
# tests 183
# pass 183
# fail 0
```

- The dip trigger is **close-based**: `Quote.peakClose1y` (52-week closing high) is compared with
  today's close, matching the wording "−12% on a closing basis" and the backtest (which used daily
  closes). `peak1y` (intraday high) is still used for the triple engine's 52-week high display.

- `test/thirteenF.test.ts` (20): weight table (sleeves 35/35, inner 100, targets 8.75% … 24% / 6%,
  sum 1.0), first build of $100,000 into 12 targets, 1%-band rebalance (sell → buy), drift below the
  band ignored, dip entry at −12.1% but not −11.9%, 8%-of-NAV sizing, no dip without standby,
  +5% / −7% / 10-day exits, one position per ticker & max 3 concurrent, SGOV funding, $50 minimum,
  partial/full sells, same-ticker merge, `tfNav` isolation, dip open does not sell the clone book,
  close-based vs intraday-high dip basis, backtest-card numbers and annual-bar compounding.
- Existing 163 tests unchanged and passing (triple engine, presets, BTC cycle, Buffett exits,
  position merge, broker contracts, allocation, briefing).

## 9. 2026-12-17 — 주문 큐 · 13F 규모순 · 손절/MDD 리스크 가드 · 무인 엔진 연동 (0.2.3 · vc15)

다섯 가지 구조적 결함/개선을 한 번에 고친 판이다.

| # | 무엇 | 확인 방법 |
|---|---|---|
| 1 | 실계좌 주문 큐(`pendingOrders`) — 확인 대기 주문이 단건 덮어쓰기로 사라지던 버그 | `test/orderQueue.test.ts` 5건 · `shots/v023/queue_1of14_ko.png`(1/14 → 건너뛰기 → 1/13) |
| 2 | 구루 라이브러리 기본 정렬 `13F 규모`(SIZE) + 사후 편향 고지 | `shots/v023/library_sort_size_ko.png`, `library_sort_cagr_notice_ko.png` |
| 3 | 손절선(기본 −15%, 30일 쿨다운) · 계좌 MDD 서킷브레이커(기본 −20%) | `test/risk.test.ts` 11건 · `test/autoTrade.test.ts` 리스크 3건 · `shots/v023/engine_risk_ko.png`, `settings_risk_ko.png` |
| 4 | 무인 엔진이 앱과 같은 구루·비중·리스크 설정을 읽고, 앱에서 설정 JSON 내보내기 | `auto-trade.config.json` · `src/lib/autoTradeConfig.ts` · `shots/v023/settings_autotrade_ko.png` |
| 5 | `guru-sync.yml` 이 앱이 읽는 `gurus13f.generated.json`·`form4.generated.json` 을 갱신, 보유 변경이 있을 때만 커밋 | `scripts/sec/fetch_sec_13f.py`·`guru_form4_sync.py`·`holdings_changed.py` 스모크 실행 |

```
$ npx tsc --noEmit
(no output, exit 0)

$ npm test
# tests 129
# pass 129
# fail 0

$ python3 scripts/sec/fetch_sec_13f.py --only buffett,wood --out /tmp/x.json
구루 2명 / 13F 보유 2명 … 저장 (/tmp/x.json, 5s)     # SEC·Yahoo 실데이터, 캐시 사용

$ python3 scripts/sec/holdings_changed.py      # 시세만 바뀐 상태
HOLDINGS_CHANGED=0
$ (shares 한 줄 변경 후) python3 scripts/sec/holdings_changed.py
HOLDINGS_CHANGED=1
```

- 리스크 가드는 앱 스캔(`planGuruClone`)·무인 러너(`runAutoTrade`)·리포트가 **같은 순수 함수**(`src/lib/strategy.ts`)를 쓴다.
- 실계좌 주문은 확인 후 전송이 성공한 뒤에만 모의 계좌에 반영된다 → 건너뛰기/닫기로 두 계좌가 어긋나지 않는다.
- 화면 촬영 스크립트: `scripts/shoot_v023.py` (`EXPO_PUBLIC_QA_OFFLINE=1 EXPO_PUBLIC_QA_QUEUE=1` 로 export 한 `dist` 사용).
