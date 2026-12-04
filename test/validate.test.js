import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMITS } from '../src/config.js';
import { validateOrder } from '../src/validate.js';

function payload(overrides = {}) {
  return {
    artistName: '블루필드',
    songTitle: '밤공기',
    email: 'blue@example.com',
    videoType: 'full',
    notes: '',
    lyrics: '한 소절',
    audio: { name: 'night.mp3', mimeType: 'audio/mpeg', size: 1200 },
    cover: { name: 'cover.jpg', mimeType: 'image/jpeg', size: 800 },
    ...overrides,
  };
}

test('둘 다는 편당 가격의 두 배다', () => {
  const order = validateOrder(payload({ videoType: 'both' }), 3000);
  assert.equal(order.priceKrw, 6000);
  assert.equal(order.videoTypeLabel.includes('둘 다'), true);
  assert.equal(order.audio.mimeType, 'audio/mpeg');
});

test('wav와 png 확장자로 형식을 맞춘다', () => {
  const order = validateOrder(payload({
    audio: { name: 'vocal.wav', mimeType: '', size: 10 },
    cover: { name: 'art.png', mimeType: 'application/octet-stream', size: 10 },
  }), 3000);
  assert.equal(order.audio.mimeType, 'audio/wav');
  assert.equal(order.cover.mimeType, 'image/png');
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
