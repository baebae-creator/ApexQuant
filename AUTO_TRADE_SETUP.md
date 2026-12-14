# ApexQuant 무인 자동매매 — 설정 가이드

미국장이 열리는 평일에 GitHub Actions 가 자동으로 TripleEngine 을 돌리고,
Alpaca 또는 한국투자증권(KIS) 계좌로 주문을 냅니다.
**처음 상태는 `DRY_RUN`** 이고, 실제 주문은 **두 개의 잠금장치**를 모두 열어야 나갑니다 —
`TRADE_MODE=LIVE` **그리고** `LIVE_CONFIRM=1`(2026-12-14 리스크 계층). 실계좌(`*_live`)에만 적용되고,
모의계좌(`*_paper`)는 `LIVE` 여도 확인 없이 돕니다.

---

## 1. 무엇이 도는가

> **먼저 워크플로를 저장소에 넣어야 합니다.** 이 저장소에 연결된 GitHub 앱에는 `workflows` 권한이
> 없어 워크플로 파일을 자동으로 푸시할 수 없습니다. `docs/auto-trade.workflow.yml` 을 열어
> 전체 복사 → GitHub 웹에서 **Add file → Create new file** → 이름 `.github/workflows/auto-trade.yml`
> → 붙여넣고 **Commit**. (예전에 build-apk 워크플로를 웹 에디터로 넣었던 것과 같은 방법입니다.)
> 그다음 Actions 탭에 **auto-trade** 가 나타납니다.

| 항목 | 내용 |
|---|---|
| 실행 파일 | `scripts/auto_trade.ts` (`npx tsx`) |
| 워크플로 | `.github/workflows/auto-trade.yml` |
| 실행 시각 | 13:35 / 14:35 UTC (개장 슬롯), 19:45 / 20:45 UTC (마감 슬롯), 월~금 |
| 실제 판정 | **미국 동부시간(ET)** 으로 09:30–12:00 = 개장 슬롯, 14:30–16:00 = 마감 슬롯. 슬롯당 하루 1회 |
| 휴장 | 주말 + NYSE 휴장일 + 13:00 조기폐장일(마감 슬롯 생략) |
| 유니버스 | 앱과 같은 12섹터 37종목 (`src/data/universe.ts`) |
| 전략 | 앱과 같은 `GuruPickTripleEngine` — 5x Long(65%), 급락 반등(15%), 팬데믹 백신(15%), BTC 4년 주기 게이트, 현금/금 워터폴 |
| 기록 | GitHub Actions **Step Summary** 표 + `.state/auto_trade.json`(캐시) |

> GitHub 의 cron 은 UTC 라 서머타임 때 1시간 밀립니다. 그래서 두 시각을 모두 예약해 두고,
> 스크립트가 ET 로 슬롯을 판정합니다(여름 13:35/19:45 UTC, 겨울 14:35/20:45 UTC).
> GitHub cron 은 수 분~수십 분 늦게 시작할 수 있습니다.

---

## 2. 준비물

1. 이 저장소의 **Actions 가 켜져 있어야** 합니다(Settings → Actions → Allow all actions).
2. 브로커 계좌 하나:
   - **Alpaca** — Paper 계좌는 가입만 하면 무료. Live 는 별도 신청·입금.
   - **KIS** — `KIS Developers`(https://apiportal.koreainvestment.com) 에서 앱 등록, 해외주식 서비스 신청,
     모의투자 계좌면 모의투자 앱키를 따로 발급. **미국 주문은 달러 예수금으로만** 나가므로
     KIS 앱/HTS 에서 원화 → 달러 환전을 미리 해 두세요.
3. 키는 절대 코드·커밋·이슈에 쓰지 마세요. 아래 Secrets 에만 넣습니다.

### Alpaca 키
- Paper: https://app.alpaca.markets/paper/dashboard/overview → **API Keys** → Generate
- Live: https://app.alpaca.markets/live/dashboard/overview → **API Keys**
- `Key ID` → `ALPACA_KEY_ID`, `Secret` → `ALPACA_SECRET_KEY`

### KIS 키
- https://apiportal.koreainvestment.com → 내 앱 → **APP KEY / APP SECRET**
- 계좌번호는 `12345678-01` 형식(앞 8자리 + 상품코드 2자리). `KIS_ACCOUNT_NO` 에 그대로 넣으면
  상품코드도 자동으로 나뉩니다. `KIS_PRODUCT_CODE` 는 비워도 됩니다(기본 `01`).

---

## 3. GitHub Secrets

저장소 → **Settings → Secrets and variables → Actions → New repository secret**.

| Secret | 필수 | 값 | 설명 |
|---|---|---|---|
| `BROKER_PROVIDER` | ✅ | `alpaca_paper` / `alpaca_live` / `kis_paper` / `kis_live` | 어느 계좌로 보낼지 |
| `TRADE_MODE` | ✅ | `DRY_RUN` / `LIVE` | **기본 DRY_RUN.** LIVE 로 바꿔야 실제 주문 |
| `LIVE_CONFIRM` | 실계좌 | `1` | **실계좌(`kis_live`/`alpaca_live`)는 TRADE_MODE=LIVE 와 이 값이 모두 있어야 주문이 나갑니다.** 없으면 실행이 실패합니다 |
| `RISK_KILL_SWITCH` | — | `1` | 긴급 정지 — 모든 주문을 만들지 않음 |
| `MAX_DAILY_ORDERS` | — | `20` | 하루 최대 주문 건수(기본 20). 넘으면 `DAILY_ORDER_LIMIT` |
| `MAX_DAILY_NOTIONAL_USD` | — | 없음 | 하루 최대 주문 금액. 0/없음이면 상한 없음 |
| `MAX_ORDER_QTY` | — | 없음 | 1회 최대 수량(주). 0/없음이면 상한 없음 |
| `MAX_SYMBOL_WEIGHT` | — | `0` | 종목 비중 상한(0.25 = 25%). 기본 0 = 검사 안 함 |
| `MAX_PRICE_BAND_PCT` | — | `0.05` | 기준가 대비 지정가 허용 폭(±5%). 오타·급등락 방어 |
| `REQUIRE_ORDERABLE` | — | `1` | 실계좌에서 주문가능수량(psamount) 확인 실패 시 주문 차단 |
| `TICK_ROUNDING` | — | `snap` / `reject` | 호가단위 반올림(`snap`, 기본) 또는 거부(`reject`) |
| `KIS_PAPER_SELL_TR` | — | `VTTT1001U` | KIS 모의계좌 미국 매도 TR 덮어쓰기(공식 샘플 표기가 엇갈리는 지점 대비) |
| `ALPACA_KEY_ID` | Alpaca | — | Paper/Live 키 |
| `ALPACA_SECRET_KEY` | Alpaca | — | |
| `KIS_APP_KEY` | KIS | — | |
| `KIS_APP_SECRET` | KIS | — | |
| `KIS_ACCOUNT_NO` | KIS | `12345678-01` | |
| `KIS_PRODUCT_CODE` | — | `01` | 비우면 01 |
| `TRADE_CAPITAL` | — | `100000` | 상태 파일이 없을 때 첫 자본(USD). 없으면 브로커 현금 |
| `MAX_ORDER_USD` | — | `25000` | 1회 주문 상한(USD). 0/없음이면 엔진 상한만 |
| `MIN_ORDER_USD` | — | `10` | 이보다 작은 주문은 버림 |
| `STATE_SECRET` | 권장 | 긴 임의 문자열 | 상태 파일 암호화(AES-256-GCM). **공개 저장소면 필수 권장** |
| `SUMMARY_DETAIL` | — | `full` / `minimal` | `minimal` 이면 요약에 금액·티커를 남기지 않음 |

CLI 로 한 번에 넣으려면(값은 각자):

```bash
gh secret set BROKER_PROVIDER -R baebae-creator/ApexQuant -b "alpaca_paper"
gh secret set TRADE_MODE       -R baebae-creator/ApexQuant -b "DRY_RUN"
gh secret set ALPACA_KEY_ID    -R baebae-creator/ApexQuant
gh secret set ALPACA_SECRET_KEY -R baebae-creator/ApexQuant
```

> **공개 저장소 주의** — 이 저장소는 현재 PUBLIC 입니다. Actions 로그·Step Summary·캐시는
> 읽기 권한이 있는 사람이 볼 수 있습니다. 실제 금액·보유를 남기지 않으려면
> ① 저장소를 Private 으로 바꾸거나 ② `STATE_SECRET`(상태 암호화) + `SUMMARY_DETAIL=minimal` 을 쓰세요.

---

## 4. 첫 실행 (DRY_RUN)

1. Actions 탭 → **auto-trade** → **Run workflow**
2. `provider` = `alpaca_paper`, `mode` = `DRY_RUN`, `force` = **체크하지 않음**(장중이 아니면 건너뜀)
3. 실행 후 **Summary** 에서 확인:
   - `Regime`, `Sector leader`, `BTC cycle`
   - 포지션 표(수량·평가·손익)
   - 주문 표 — `SIMULATED` 면 실제 전송 없음

장외 시간에 동작만 확인하려면 `force` 를 체크하세요(시세가 마지막 종가라 실제 판단과 다를 수 있음).

---

## 5. LIVE 전환

1. `TRADE_MODE` Secret 을 `LIVE` 로 변경
2. `BROKER_PROVIDER` 가 실제 계좌인지 확인 (`alpaca_live` / `kis_live`)
3. `MAX_ORDER_USD` 로 1회 주문 상한을 꼭 두는 것을 권장
4. Actions → auto-trade → Run workflow (`DRY_RUN` 으로 한 번 더 확인 후 `LIVE`)

### 안전장치
- 매도 주문을 먼저 보내고, 매수는 **브로커 현금 한도** 안에서만 보냅니다.
- 매도 대금은 같은 실행의 매수 재원으로 쓰지 않습니다(보수적).
- LIVE 시작 시 브로커 잔고를 읽어 상태와 화해합니다. 상태에 없던 보유는
  `LONG_400X`(백신 섹터는 `PANDEMIC_VACCINE`)로 편입하고 **경고**를 남깁니다 — 한 번은 직접 확인하세요.
- 상태 파일이 없는데 브로커에 보유가 있으면 **주문하지 않고 실패**합니다(트랙을 모르므로).
- 키가 없거나 시세가 일부라도 비면 주문하지 않습니다.
- 2026년은 BTC 4년 주기 `STRICT_NO_HOLD` — IBIT/크립토 신규 진입이 막힙니다.
- 개인 계좌이므로 분기 성과보수(HWM) 정산은 돌리지 않습니다.

---

## 6. 주문 방식 차이

| | Alpaca | KIS |
|---|---|---|
| 주문 유형 | 시장가(notional 또는 qty) | **지정가 ±0.4%**(현재가 기준) |
| 소수점 | 가능 종목은 notional, 불가 종목은 정수 주 자동 폴백 | 불가 — 항상 정수 주 |
| 전량 매도 | 보유 수량 그대로 | 보유 정수 주 |
| 체결 확인 | 주문 후 최대 6초 상태 조회 | 미체결 가능 — 다음 실행에서 잔고로 화해 |

KIS 는 미국 **매수 시장가를 지원하지 않습니다**(지정가·LOO/LOC 등만). 그래서 현재가보다
0.4% 높은(매도는 0.4% 낮은) 지정가로 시장가에 가깝게 보냅니다. 급한 청산은 체결이 안 될 수 있습니다.

---

## 7. 상태와 복구

- 상태 파일: `.state/auto_trade.json` (또는 `STATE_SECRET` 사용 시 `.state/auto_trade.json.enc`)
- GitHub Actions **캐시**에 실행마다 저장/복원합니다(7일 이상 안 돌면 사라질 수 있음).
- **DRY_RUN 의 모의 포지션과 실제 계좌는 별개입니다.** `LIVE` 로 바꾸면 시작 시 브로커 잔고로
  화해하므로 모의 포지션은 사라지고 실제 보유만 남습니다.
- 캐시가 사라져 상태가 없어지면:
  - 브로커에 보유가 없으면 현재 현금으로 새로 시작
  - 보유가 있으면 안전하게 **실행을 멈추고 실패** → 앱에서 보유를 정리하거나 DRY_RUN 으로 상태를 만든 뒤 재개
- 주문 이력은 상태 파일의 `orders` 에 최근 200건 남습니다.

---

## 8. 멈추기

- 즉시: `TRADE_MODE` 를 `DRY_RUN` 으로 변경 (다음 실행부터 주문 없음)
- 예약 자체를 끄기: Actions → auto-trade → `···` → **Disable workflow**
- GitHub 은 저장소에 60일간 커밋 활동이 없으면 예약 워크플로를 자동 비활성화합니다.
  Actions 탭에서 다시 켜면 됩니다.

---

## 9. 한계와 주의

- GitHub cron 은 정시가 아니고, 장 시작 직후 급변동에는 시세가 몇 분 늦을 수 있습니다.
- KIS 미체결 지정가는 그날 장 마감까지 남을 수 있습니다. 다음 실행은 잔고 기준으로 다시 판단합니다.
- 배당·세금·환전 비용·수수료는 엔진 계산에 없습니다(KIS 환전은 직접).
- 이 도구는 투자 조언이 아닙니다. 규칙은 본인이 정하고, 모든 주문은 본인 책임입니다.

---

## 10. 파일

```
.github/workflows/auto-trade.yml   예약·수동 실행
scripts/auto_trade.ts              CLI (env 읽기, 시세·브로커 연결, 상태 파일)
src/lib/autoTrade/runner.ts        세션 판정·주문 계획·화해 (단위 테스트 대상)
src/lib/broker/kis.ts              KIS 국내/미국 잔고·주문·해시키
src/lib/broker/alpaca.ts           Alpaca 계좌·포지션·소수점/정수 주문
test/autoTrade.test.ts             DRY_RUN·슬롯·상한 테스트
test/kisOverseas.test.ts           KIS 미국 라우팅·payload 테스트
test/alpacaFractional.test.ts      Alpaca 소수점 폴백 테스트
```

## 올빵 전략으로 돌리기 (STRATEGY=ALLIN)

> **실험·레거시 경로입니다.** 앱과 기본 무인 자동매매(Secret `STRATEGY` 미지정 = `TRIPLE`)는
> `src/engine/tripleEngine.ts` + `src/lib/autoTrade/runner.ts` 로 돌아가고, 이 절의 올빵 규칙은
> 그 전략과 별개입니다. `STRATEGY=ALLIN` 을 넣었을 때만 `src/engine/allIn.ts` +
> `src/lib/autoTrade/allInRunner.ts` 가 쓰입니다(출시 전략·백테스트 카드 수치는 바뀌지 않음).

규칙(판단 코드는 `src/engine/allIn.ts`, 백테스트와 같은 코드):

- 현금 0 — 쉬는 돈은 전부 SPY
- 주식 매집 — 2015년에 이미 대형주였던 인프라 24종목 중, 1년 고점 대비 -50/-60/-70% 이면서
  과잉하락 지수(실적 변화 − 주가 변화) 50점 이상·매출 증가·흑자인 종목을 3번 나눠 매집(종목당 자금 25%까지).
  +400% 면 전부 매도하고 다시 50% 떨어질 때까지 대기
- 비트코인 20% — 하락한 해(2026·2030…) 다음 1월에 IBIT 로 한 번에 매수, 4년 주기 마지막 해(2029…) 12월 20일 이후 매도
- 팬데믹 — `PANDEMIC_DECLARED` 를 넣으면 30일 안에 SPY 에 쉬던 돈 전부를 백신 후보(`VACCINE_TICKERS`)에 균등 매수, +1000% 매도

설정(Secrets):

| 이름 | 값 |
|---|---|
| `STRATEGY` | `ALLIN` |
| `SEC_USER_AGENT` | `영문이름 이메일` (SEC 공시 재무 요청용) |
| `TRADE_MODE` | 처음엔 `DRY_RUN` 으로 몇 주 확인 후 `LIVE` |
| `PANDEMIC_DECLARED` | (선택) WHO 선언일 `YYYY-MM-DD` |
| `VACCINE_TICKERS` | (선택) 쉼표 목록 |

개장 슬롯에서 하루 한 번, 전 거래일 종가로 판단해 집행한다. 상태는 `.state/auto_trade_allin.json` 에 따로 저장한다.
