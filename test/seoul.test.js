import assert from 'node:assert/strict';
import test from 'node:test';
import { seoulStamp } from '../src/seoul.js';

test('서울 날짜는 자정을 기준으로 바뀐다', () => {
  assert.equal(seoulStamp(new Date('2026-12-03T14:59:59.000Z')).date, '20261203');
  assert.equal(seoulStamp(new Date('2026-12-03T15:00:00.000Z')).date, '20261204');
  assert.equal(seoulStamp(new Date('2026-12-03T15:00:00.000Z')).iso, '2026-12-04T00:00:00+09:00');
  assert.equal(seoulStamp(new Date('2026-12-04T14:59:59.000Z')).date, '20261204');
  assert.equal(seoulStamp(new Date('2026-12-04T15:00:00.000Z')).date, '20261205');
});
