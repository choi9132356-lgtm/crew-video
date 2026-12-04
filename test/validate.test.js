import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMITS } from '../src/config.js';
import { validateOrder } from '../src/validate.js';

function payload(overrides = {}) {
  return {
    artistName: '블루필드',
    songTitle: '밤공기',
    email: 'blue@example.com',
    lyrics: '한 소절',
    audio: { name: 'night.mp3', mimeType: 'audio/mpeg', size: 1200 },
    cover: { name: 'cover.jpg', mimeType: 'image/jpeg', size: 800 },
    ...overrides,
  };
}

test('주문은 16:9 풀버전 한 편이고 가격은 단가 그대로다', () => {
  const order = validateOrder(payload({ videoType: 'shorts', notes: '무시' }), 3000);
  assert.equal(order.priceKrw, 3000);
  assert.equal(order.videoType, 'full');
  assert.equal(order.videoTypeLabel, '16:9 풀버전');
  assert.equal(order.notes, undefined);
  assert.equal(order.audio.mimeType, 'audio/mpeg');
});

test('커버 png는 받고 wav 음원은 거절한다', () => {
  const order = validateOrder(payload({
    cover: { name: 'art.png', mimeType: 'application/octet-stream', size: 10 },
  }), 3000);
  assert.equal(order.cover.mimeType, 'image/png');
  assert.throws(() => validateOrder(payload({
    audio: { name: 'vocal.wav', mimeType: 'audio/wav', size: 10 },
  }), 3000), (error) => error.fields.audio.includes('형식'));
});

test('100MB를 넘거나 MR이 아닌 다른 확장자는 거절한다', () => {
  assert.throws(() => validateOrder(payload({
    audio: { name: 'inst.mp3', mimeType: 'audio/mpeg', size: LIMITS.audioMaxBytes + 1 },
  }), 3000), (error) => error.fields.audio.includes('100MB'));
  assert.throws(() => validateOrder(payload({
    audio: { name: 'beat.flac', mimeType: 'audio/flac', size: 10 },
  }), 3000), (error) => error.fields.audio.includes('형식'));
  assert.throws(() => validateOrder(payload({ email: 'nope' }), 3000), (error) => error.fields.email.includes('이메일'));
});
