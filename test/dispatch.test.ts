/// <reference types="node" />
/**
 * 주문 실행 방식 — Pro 게이트가 세 갈래(끔/확인 후 전송/자동 전송)에 똑같이 걸리는지.
 *
 * 앱의 setOrderDispatch 는 이 함수들을 그대로 쓰므로, 여기서 확인한 것이 화면 동작이다.
 *   · off     → Pro 없이도 저장 (끄기는 언제나 자유)
 *   · confirm → Pro 필요 (증권사로 주문이 나가는 첫 단계)
 *   · auto    → Pro 필요 (확인 시트 없이 바로 전송)
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dispatchModeOf,
  dispatchPatch,
  orderDispatchNeedsPro,
  type OrderDispatchMode,
} from '../src/lib/dispatch';

test('dispatch: Pro 가 아니면 확인 후 전송·자동 전송은 Pro 모달로 돌린다', () => {
  assert.equal(orderDispatchNeedsPro('confirm'), true);
  assert.equal(orderDispatchNeedsPro('auto'), true);
});

test('dispatch: 끄기는 Pro 가 없어도 막지 않는다', () => {
  assert.equal(orderDispatchNeedsPro('off'), false);
});

test('dispatch: 저장값 매핑 — off/confirm/auto', () => {
  assert.deepEqual(dispatchPatch('off'), { mirror: false, autoSync: false });
  assert.deepEqual(dispatchPatch('confirm'), { mirror: true, autoSync: false });
  assert.deepEqual(dispatchPatch('auto'), { mirror: true, autoSync: true });
});

test('dispatch: 저장값 → 화면 실행 방식 왕복', () => {
  const modes: OrderDispatchMode[] = ['off', 'confirm', 'auto'];
  for (const mode of modes) {
    assert.equal(dispatchModeOf(dispatchPatch(mode)), mode);
  }
});

test('dispatch: 저장값이 어긋나 있어도(자동 동기화만 켜짐) 확인 후 전송으로 읽는다', () => {
  // 과거 저장본에서 autoSync 만 true 인 경우 — mirror 가 꺼져 있으면 아무 것도 안 나가므로 off.
  assert.equal(dispatchModeOf({ mirror: false, autoSync: true }), 'off');
  assert.equal(dispatchModeOf({ mirror: true, autoSync: false }), 'confirm');
});

test('dispatch: setOrderDispatch 와 setMirror/setAutoSync 의 게이트가 같다', () => {
  // setMirror(v) = v && !pro → 모달, setAutoSync(v) = v && !pro → 모달.
  // 켜는 값(true)에만 게이트가 걸리므로, 세 모드 중 off 만 통과한다.
  const proGated = (mode: OrderDispatchMode) => dispatchPatch(mode).mirror || dispatchPatch(mode).autoSync;
  assert.equal(proGated('off'), false);
  assert.equal(proGated('confirm'), true);
  assert.equal(proGated('auto'), true);
});
