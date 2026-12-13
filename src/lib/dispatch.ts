/**
 * 주문 실행 방식(끔 / 확인 후 전송 / 자동 전송) — 저장값과 Pro 게이트를 한 곳에서 정한다.
 *
 *  · `off`     = mirror OFF                      → 이 기기에만 남는다. Pro 없이도 된다.
 *  · `confirm` = mirror ON · autoSync OFF        → 확인 시트를 거쳐 전송. Pro 필요.
 *  · `auto`    = mirror ON · autoSync ON         → 시그널이 바로 전송된다. Pro 필요.
 *
 * 켜는 쪽은 `setMirror`·`setAutoSync`와 같은 게이트를 쓴다 — Pro 가 아니면 Pro 모달을 열고 값은
 * 그대로 두며, 끄는 것(`off`)은 언제나 자유다. store.tsx 는 이 함수들만 보고 판단하고,
 * 단위 테스트(test/dispatch.test.ts)는 여기를 검사한다.
 */

export type OrderDispatchMode = 'off' | 'confirm' | 'auto';

/** 켜짐/꺼짐 두 플래그만 있으면 된다 — BrokerState 의 부분집합. */
export interface DispatchFlags {
  mirror: boolean;
  autoSync: boolean;
}

/** 저장값 → 화면·토글이 쓰는 실행 방식. */
export function dispatchModeOf(broker: DispatchFlags): OrderDispatchMode {
  return !broker.mirror ? 'off' : broker.autoSync ? 'auto' : 'confirm';
}

/** 실행 방식 → 저장할 값. mirror·autoSync 외의 필드는 건드리지 않는다. */
export function dispatchPatch(mode: OrderDispatchMode): DispatchFlags {
  return { mirror: mode !== 'off', autoSync: mode === 'auto' };
}

/**
 * 이 실행 방식으로 바꾸려면 Pro 가 필요한가.
 * 증권사로 무언가를 보내는 모드(confirm·auto)는 Pro 가 필요하고, 끄기(off)는 언제나 자유다.
 */
export function orderDispatchNeedsPro(mode: OrderDispatchMode): boolean {
  return mode !== 'off';
}
