# 실행·리스크 계층 (2026-12-14)

자동매매 오픈소스 10개를 20년 구간으로 분석한 결과(`reports/autotrading-oss-10-2026-12-14.md`)
엔진 자체는 알파를 만들지 않고, 실제 차이는 **브로커 연결·주문 집행·리스크 통제**에서 났다.
그 결론에 따라 ApexQuant에 세 계층을 넣었다. 이 문서는 그 구조와 남은 일을 적는다.

```
시세 ─→ 전략(src/strategy) ──signal[]──→ 리스크 게이트(src/lib/risk) ──→ 실행(src/execution) ─→ 브로커 REST
          ↑ 백테스트도 같은 전략        ↑ 거부는 사유 코드                 ↑ 드라이런/브로커/LEAN
```

---

## 1. KIS 주문 스펙 정합성

근거: 한국투자증권 공식 샘플 `koreainvestment/open-trading-api`(라이선스 파일 없음 → **코드 복사 없이 스펙만 참고**).

| 항목 | 스펙(공식 샘플 확인) | 이번에 맞춘 것 |
|---|---|---|
| 해외주식 주문 TR | 실전 `TTTT1002U`(매수)/`TTTT1006U`(매도), 모의 `VTTT1002U`/`VTTT1001U` | `KIS_US_ORDER_TR` 상수로 고정, `usOrderTrId()` 하나로 선택 |
| 해외 주문구분 | `ORD_DVSN 00` 지정가(모의는 00만 가능) | 그대로 00, 지정가는 호가단위 반올림 |
| 해외 거래소 | `OVRS_EXCG_CD` = NASD/NYSE/AMEX | 시세(`HHDFS00000300`)에서 찾은 4자리 코드를 그대로 사용 |
| 해외 매도유형 | `SLL_TYPE 00` | 그대로 |
| 국내 주문 | `order-cash` `TTTC0012U`/`TTTC0011U`, `EXCG_ID_DVSN_CD=KRX`, 매도 `SLL_TYPE 01`(일반매도) | **국내 매도 `SLL_TYPE` 00 → 01 수정**(00은 유효 코드가 아님) |
| 주문가능수량(해외) | `GET /trading/inquire-psamount`, `TTTS3007R`/`VTTS3007R` | 신규 구현 — 주문 직전 호출 |
| 주문가능수량(국내) | `GET /trading/inquire-psbl-order`, `TTTC8908R`/`VTTC8908R`, `ORD_DVSN=01` | 신규 구현 |
| 미체결(해외) | `GET /trading/inquire-nccs`, `TTTS3018R`/`VTTS3018R`, `OVRS_EXCG_CD=NASD`(미국 전체) | 신규 구현(중복 주문 검사) |
| 모의/실전 도메인 | `openapivts.koreainvestment.com:29443` / `openapi.koreainvestment.com:9443` | 그대로(맞았음) |

**주문 직전 검증**: KIS 어댑터는 주문 수량을 확정한 뒤 `psamount`로 다시 확인한다.
- 계산 수량 > 브로커 주문가능수량 → 주문하지 않고 `REJECTED` + 사유(가능 수량·근거 필드 포함)
- 실계좌에서 주문가능수량을 못 읽음 → 주문하지 않는다(모의계좌는 통과 — 모의 API가 없을 수 있음)
- 매도는 보유 수량과 비교(`보유수량 초과`)

> **확인 필요(실계좌 없이 검증 불가)**: 모의투자 미국 **매도** TR. 공식 샘플은 본문에서 `VTTT1001U`라고 적고,
> 같은 파일의 코드는 "V 치환"으로 `VTTT1006U`를 만든다(문구 불일치). 기본값은 문서 본문 `VTTT1001U`이고,
> 모의계좌에서 거부되면 Secret `KIS_PAPER_SELL_TR=VTTT1006U` 로 바꾸면 된다(자동 재시도는 이중 주문 위험이 있어 하지 않음).

---

## 2. 주문 전 리스크 사전검사

freqtrade의 "드라이런 기본 + 주문 전 사전검사" 운영 규칙을 ApexQuant 구조로 옮겼다(코드 이식 아님).

`evaluateRisk(order, ctx, limits)` 하나가 순서대로 본다:

1. **모드 확인** — `TRADE_MODE=LIVE` + `LIVE_CONFIRM=1` (실계좌)
2. **킬 스위치** — `RISK_KILL_SWITCH=1`
3. 값 유효성(가격·수량·금액)
4. **호가단위** — 미국 $1↑ 1¢ / $1↓ 0.0001, 한국 통합 사다리. 반올림(`snap`) 또는 거부(`reject`)
5. **가격 밴드** — 기준가 대비 ±5% 넘는 지정가 거부(`PRICE_BAND`)
6. **최소 주문**(기본 $50는 엔진 가드, 게이트는 `MIN_ORDER_USD` 기본 $10) · **1회 상한** · **최대 수량**
7. **종목 비중**(기본 꺼짐, `MAX_SYMBOL_WEIGHT`로 켬)
8. **일일 건수/금액** — 상태 파일(`state.risk`)에 이어짐. 거부된 주문은 카운터를 태우지 않는다
9. **중복 주문** — 같은 종목·같은 방향 미체결이 있으면 `DUPLICATE_OPEN_ORDER`
10. **주문가능수량** — 브로커가 알려 준 값과 비교, 실계좌는 확인 실패도 차단
11. **현금/보유** — 매수 금액 > 현금, 매도 수량 > 보유

거부 사유 코드: `LIVE_NOT_CONFIRMED` `KILL_SWITCH` `INVALID_ORDER` `PRICE_NOT_ON_TICK` `PRICE_BAND`
`BELOW_MIN_NOTIONAL` `ABOVE_MAX_ORDER_NOTIONAL` `ABOVE_MAX_ORDER_QTY` `ABOVE_SYMBOL_WEIGHT`
`DAILY_ORDER_LIMIT` `DAILY_NOTIONAL_LIMIT` `DUPLICATE_OPEN_ORDER` `ORDERABLE_QTY_EXCEEDED`
`ORDERABLE_UNAVAILABLE` `INSUFFICIENT_POSITION` `INSUFFICIENT_CASH`

거부된 주문은 `report.rejectedOrders`(러너) / `report.rejected`(올빵)에 코드·상세와 함께 남고,
Actions Step Summary에 `## 위험 거부` 섹션으로 출력된다.

---

## 3. 백테스트 = 실거래 같은 전략 코드

| | 이전(apk-17) | 지금 |
|---|---|---|
| 판단 | 러너와 백테스트가 각자 엔진을 세워 `step()` 호출 | 둘 다 `TripleStrategy` 통과 |
| 계획 | 러너의 `planOrdersDetailed` | `planFromSignals` 하나(러너 함수는 위임 껍데기) |
| 집행 | 어댑터 직접 호출 | `ExecutionVenue` (드라이런/브로커/LEAN) |

- `TripleStrategy.evaluate({ market, now, year })` — 시세→레코드·스냅샷 조립까지(러너·앱)
- `TripleStrategy.evaluateSnapshots({ snapshots, prices })` — 입력이 이미 있을 때(백테스트 `scripts/backtest/sim.ts`)
- 둘 다 내부 `decide()` 하나를 지난다. 신호는 `src/strategy/types.ts`의 `StrategySignal`.
- 올빵(ALLIN)은 `evaluateAllIn()`으로 러너·백테스트가 같은 `decideAllIn`을 지난다.

**대조 테스트**: `test/strategyParity.test.ts` — apk-17 러너 코드(엔진 직접 + `planOrdersDetailed`)와
새 경로(`TripleStrategy.evaluate` + `planFromSignals`)에 같은 시세·계좌를 넣어 주문 목록이 완전히 같은지 확인한다.
백테스트가 쓰는 `evaluateSnapshots` 경로도 같은 신호를 내는지 함께 본다.

**LEAN 교체 지점**: `src/execution/venue.ts`의 `LeanVenue`. 지금은 호출하면 명확히 실패하고,
붙일 때 필요한 매핑(주문 타입·상태 코드·체결 모델)만 주석으로 남겨 두었다. LEAN 전체 이식은 하지 않았다(과한 작업).

---

## 4. 남은 일 / 사용자가 결정할 것

1. **KIS 모의계좌 실주문 검증** — 모의 앱키로 `kis_paper` + `TRADE_MODE=LIVE` + `LIVE_CONFIRM=1`을 돌려
   실제 주문·체결이 상태 파일에 남는지 확인 필요(저장소 밖 계좌라 이 작업에서 검증 불가).
   모의 매도가 TR 오류로 거부되면 `KIS_PAPER_SELL_TR` 값만 바꾸면 된다.
2. **GitHub Secrets 미설정** — `LIVE_CONFIRM`, `MAX_DAILY_ORDERS`, `RISK_KILL_SWITCH` 등은
   저장소 Actions Secrets에 넣어야 적용된다(이 작업에서 설정하지 않았다).
3. **국내 미체결 조회** — `inquire-nccs`는 해외 전용이라 국내는 아직 미지원(중복 검사만 건너뛰고 경고).
   국내 자동매매를 켤 때 `TTTC0084R`(정정취소가능주문조회)을 붙이면 된다.
4. **APK 빌드** — 네이티브 변경이 없어 이번에 빌드하지 않았다(v0.1.8 유지). 다음 빌드에 들어갈 변경:
   - KIS 어댑터: 국내 매도 `SLL_TYPE` 수정, 주문가능수량(`psamount`/`psbl-order`) 사전 확인,
     미체결 조회, 거래소·시세 10초 캐시
   - 앱에서 주문하면 리스크 검증(주문가능수량·보유수량)이 한 겹 더 붙는다(화면·권한 변경 없음)
   - 그 밖에 앱 UI는 그대로 — 무인 러너(`scripts/auto_trade.ts`)와 백테스트만 경로가 바뀌었다

## 5. 이번 변경의 검증

- 테스트: **163/163 → 200/200 통과** (`npm test`, 새 37건: 리스크 게이트 15, KIS 스펙 10, 전략 대조 4, 러너 리스크 8)
- 타입 체크: `npm run typecheck` 통과
- 백테스트 회귀: 합성 일봉으로 `simulate()` 두 체결 방식(sameClose/nextOpen) 실행해 신호·체결이 정상 발생하는지 확인
- 실제 계좌 주문은 **검증하지 않았다**(계좌·키가 이 환경에 없다)
