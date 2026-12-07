import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMITS } from '../src/config.js';
import { validateOrder } from '../src/validate.js';

const prices = { priceKrw: 3500, addonSquareKrw: 1500 };

function payload(overrides = {}) {
  return {
    artistName: '블루필드',
    songTitle: '밤공기',
    email: 'blue@example.com',
    video_type: 'player',
    addon_square: false,
    lyrics: '한 소절',
    refundPolicyAgreed: true,
    termsAgreed: true,
    customWithdrawalAgreed: true,
    policyVersion: '2026-12-07',
    audio: { name: 'night.mp3', mimeType: 'audio/mpeg', size: 1200 },
    cover: { name: 'cover.jpg', mimeType: 'image/jpeg', size: 800 },
    ...overrides,
  };
}

test('기본은 3,500원이고 정사각형을 더하면 5,000원이다', () => {
  const plain = validateOrder(payload({ price_total: 1, videoType: 'shorts' }), prices);
  assert.equal(plain.video_type, 'player');
  assert.equal(plain.addon_square, false);
  assert.equal(plain.price_base, 3500);
  assert.equal(plain.price_addon, 0);
  assert.equal(plain.price_total, 3500);
  assert.equal(plain.priceKrw, 3500);
  assert.equal(plain.videoType, 'full');
  assert.equal(plain.videoTypeLabel, '플레이어형 · 16:9 풀버전');

  const extra = validateOrder(payload({ video_type: 'typography', addon_square: true, price_total: 1 }), prices);
  assert.equal(extra.video_type, 'typography');
  assert.equal(extra.addon_square, true);
  assert.equal(extra.price_base, 3500);
  assert.equal(extra.price_addon, 1500);
  assert.equal(extra.price_total, 5000);
  assert.equal(extra.priceKrw, 5000);
  assert.equal(extra.videoTypeLabel, '타이포그래피형 · 16:9 풀버전 + 1:1 정사각형');
});

test('환불 정책 동의가 없으면 거절한다', () => {
  assert.throws(() => validateOrder(payload({ refundPolicyAgreed: false }), prices), (error) => error.fields.refundPolicyAgreed.includes('환불 정책'));
  assert.throws(() => validateOrder(payload({ refundPolicyAgreed: undefined }), prices), (error) => error.fields.refundPolicyAgreed.includes('동의해 주세요'));
});

test('영상 종류가 없으면 거절한다', () => {
  assert.throws(() => validateOrder(payload({ video_type: '' }), prices), (error) => error.fields.video_type.includes('영상 종류'));
});

test('커버 png는 받고 wav 음원은 거절한다', () => {
  const order = validateOrder(payload({
    cover: { name: 'art.png', mimeType: 'application/octet-stream', size: 10 },
  }), prices);
  assert.equal(order.cover.mimeType, 'image/png');
  assert.throws(() => validateOrder(payload({
    audio: { name: 'vocal.wav', mimeType: 'audio/wav', size: 10 },
  }), prices), (error) => error.fields.audio.includes('형식'));
});

test('20MB를 넘거나 MP3가 아닌 확장자는 거절한다', () => {
  assert.equal(LIMITS.audioMaxBytes, 20 * 1024 * 1024);
  assert.throws(() => validateOrder(payload({
    audio: { name: 'inst.mp3', mimeType: 'audio/mpeg', size: LIMITS.audioMaxBytes + 1 },
  }), prices), (error) => error.fields.audio.includes('20MB'));
  assert.throws(() => validateOrder(payload({
    audio: { name: 'beat.flac', mimeType: 'audio/flac', size: 10 },
  }), prices), (error) => error.fields.audio.includes('형식'));
  assert.throws(() => validateOrder(payload({ email: 'nope' }), prices), (error) => error.fields.email.includes('이메일'));
});
