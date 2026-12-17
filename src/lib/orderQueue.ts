/**
 * 실계좌 주문 큐 — 2026-12-17 사용자 신고 수정.
 *
 * ■ 무엇이 잘못돼 있었나
 *   '확인 후 전송(confirm)' 모드에서 실계좌 주문 대기 상태가 **단건**(`pendingOrder`)이었다.
 *   `executeAll()` 이나 구루 전환 직후 리밸런싱처럼 시그널을 루프로 돌면 두 번째 주문이
 *   첫 주문을 덮어써, 화면에는 마지막 1건만 남고 나머지 수십 건은 증권사로 가지 않았다.
 *   (모의 계좌에는 반영됐으니 앱과 증권사 계좌가 어긋났다.)
 *
 * ■ 지금 구조
 *   확인이 필요한 실계좌 주문은 **큐(배열)** 에 순서대로 쌓인다. 확인 시트는 맨 앞 1건을
 *   보여 주고(`주문 확인 1 / 14`), ① 보내기 ② 건너뛰기 ③ 남은 N건 모두 전송 을 고를 수 있다.
 *
 * ■ 계좌 일관성 (중요)
 *   실계좌로 보낼 주문은 **모의 계좌에 먼저 반영하지 않는다**. 증권사가 받은 뒤에 반영한다.
 *   그래서 건너뛰기·취소를 해도 모의 계좌는 그대로이고, 증권사 계좌와 어긋나지 않는다.
 *   (예전처럼 '모의 먼저 반영 → 실주문 확인' 순서로 두면, 건너뛴 주문이 모의 계좌에만 남는다.)
 *
 * 이 파일은 순수 함수만 둔다 — 화면·store 는 여기 결과만 보고 움직이고, 단위 테스트는
 * test/orderQueue.test.ts 가 검사한다.
 */
import type { OrderIntent } from './broker';

export interface PendingOrder {
  /** 큐 안에서 유일한 id. */
  id: string;
  intent: OrderIntent;
  /** 이 주문을 만든 시그널 id — 확인/건너뛰기 때 시그널 상태를 맞춘다. */
  signalId: string;
  /** 주문을 만들 때의 시세(참고·표시용). */
  price: number;
  /** 큐에 들어온 시각(ms). */
  at: number;
}

export interface QueueSummary {
  count: number;
  /** 남은 주문의 금액 합(USD). */
  notional: number;
  /** 매수·매도 건수. */
  buys: number;
  sells: number;
}

let seq = 0;

/** 큐에 넣을 주문을 만든다(id 자동). */
export function makePendingOrder(input: {
  intent: OrderIntent;
  signalId: string;
  price?: number;
  now?: number;
  id?: string;
}): PendingOrder {
  seq += 1;
  const at = input.now ?? Date.now();
  return {
    id: input.id ?? `po_${at.toString(36)}_${seq}`,
    intent: input.intent,
    signalId: input.signalId,
    price: Number(input.price) || 0,
    at,
  };
}

/**
 * 큐 끝에 붙인다. 같은 시그널이 이미 큐에 있으면 그대로 둔다(두 번 누르거나
 * 자동 집행과 수동 집행이 겹쳐도 같은 주문이 두 번 전송되지 않게).
 */
export function enqueueOrder(queue: PendingOrder[], order: PendingOrder): PendingOrder[] {
  if (queue.some((q) => q.signalId === order.signalId)) return queue;
  if (queue.some((q) => q.id === order.id)) return queue;
  return [...queue, order];
}

/** 큐 맨 앞(지금 확인할 주문). 비었으면 null. */
export function queueHead(queue: PendingOrder[]): PendingOrder | null {
  return queue.length ? queue[0] : null;
}

/** 맨 앞을 처리하고 다음으로 넘어간다. */
export function advanceQueue(queue: PendingOrder[]): PendingOrder[] {
  return queue.slice(1);
}

/** 특정 주문만 뺀다(순서 유지). */
export function removeFromQueue(queue: PendingOrder[], id: string): PendingOrder[] {
  return queue.filter((q) => q.id !== id);
}

/** 이 시그널이 이미 확인 대기 중인가. */
export function isQueued(queue: PendingOrder[], signalId: string): boolean {
  return queue.some((q) => q.signalId === signalId);
}

/** 확인 시트 헤더용 요약 — `1 / 14` 같은 표시와 '남은 금액'. */
export function queueSummary(queue: PendingOrder[]): QueueSummary {
  let notional = 0;
  let buys = 0;
  let sells = 0;
  for (const q of queue) {
    notional += Number(q.intent.notionalAmount) || 0;
    if (q.intent.side === 'BUY') buys += 1;
    else sells += 1;
  }
  return { count: queue.length, notional: Math.round(notional * 100) / 100, buys, sells };
}

/**
 * 스캔 결과를 저장할 시그널 목록으로 합친다.
 *
 * · 실행된 시그널은 'executed' 그대로 남는다.
 * · **확인 대기로 넘긴 시그널은 반드시 pending 으로 남긴다** — 시트에서 '보내기'를 누르면 그 시그널로
 *   모의 계좌에 반영해야 하고, '건너뛰기'면 다시 집행할 수 있어야 한다.
 *   (2026-12-17: 이 목록에서 빼 두면 주문은 증권사로 가는데 모의 계좌에는 영영 반영되지 않는다.)
 * · 같은 키(같은 날 같은 행동)의 중복과 같은 id 는 하나만 남긴다.
 */
export function mergeScanSignals<T extends { id: string; key: string }>(
  executed: T[],
  fresh: T[],
  carried: T[],
  limit = 80,
): T[] {
  const executedKeys = new Set(executed.map((e) => e.key));
  return [...executed, ...fresh.filter((f) => !executedKeys.has(f.key)), ...carried]
    .filter((s, i, arr) => arr.findIndex((x) => x.id === s.id) === i)
    .slice(0, limit);
}

/** `주문 확인 3 / 14` — 큐 전체에서 지금 몇 번째인가(1부터). 큐가 비면 0. */
export function queuePosition(queue: PendingOrder[], id?: string): number {
  if (!queue.length) return 0;
  if (!id) return 1;
  const idx = queue.findIndex((q) => q.id === id);
  return idx < 0 ? 1 : idx + 1;
}
