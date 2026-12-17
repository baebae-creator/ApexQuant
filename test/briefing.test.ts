/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { briefingTone, buildBriefing, signedPct } from '../src/lib/briefing';

test('briefingTone: 국면·200일선·VIX 조합', () => {
  // 정상 국면 + 200일선 위 + VIX 20 미만 → 위험 선호
  assert.equal(briefingTone('NORMAL', 12.4, 16.4), 'riskOn');
  assert.equal(briefingTone('NORMAL', 0, 19.9), 'riskOn', '200일선과 같으면(0%) 위험 선호');
  // VIX 20 이상이면 중립
  assert.equal(briefingTone('NORMAL', 12.4, 20), 'neutral');
  // 200일선 아래면 중립 (패닉은 아님)
  assert.equal(briefingTone('NORMAL', -4.2, 17), 'neutral');
  // 과열은 VIX 가 낮아도 과열 주의
  assert.equal(briefingTone('OVERHEAT', 31, 11), 'caution');
  // 패닉은 무엇보다 우선
  assert.equal(briefingTone('PANIC', -18, 34), 'riskOff');
  // 숫자가 없으면 중립
  assert.equal(briefingTone('NORMAL', Number.NaN, 16), 'neutral');
  assert.equal(briefingTone('NORMAL', 5, Number.NaN), 'neutral');
});

test('buildBriefing: 문장 키·파라미터·배지 (구루 전용)', () => {
  const b = buildBriefing({ regime: 'NORMAL', spxVsMa200Pct: 24.13, vix: 16.44 });
  assert.equal(b.tone, 'riskOn');
  assert.equal(b.lineKey, 'briefing.guru.riskOn');
  assert.equal(b.verdictKey, 'briefing.verdict.riskOn');
  assert.equal(b.params.spx, '+24.1%');
  assert.equal(b.params.vix, '16.4');
});

test('buildBriefing: 패닉 문장도 같은 방식으로 만들어진다', () => {
  const b = buildBriefing({ regime: 'PANIC', spxVsMa200Pct: -18.2, vix: 34.1 });
  assert.equal(b.tone, 'riskOff');
  assert.equal(b.lineKey, 'briefing.guru.riskOff');
  assert.equal(b.params.spx, '-18.2%');
  assert.equal(b.params.vix, '34.1');
});

test('signedPct: 부호·자릿수', () => {
  assert.equal(signedPct(24.13), '+24.1%');
  assert.equal(signedPct(-8.25), '-8.3%');
  assert.equal(signedPct(0), '0.0%');
  assert.equal(signedPct(Number.NaN), '—');
});
