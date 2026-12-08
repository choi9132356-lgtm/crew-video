import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDrive } from '../src/drive/index.js';
import { signOrderWebhook } from '../src/webhook.js';

test('서명은 t.본문 의 HMAC-SHA256 hex다', () => {
  const body = '{"orderId":"CDE-20261204-AB23CD"}';
  const signed = signOrderWebhook(body, 'top-secret', 1700000000);
  const expected = crypto.createHmac('sha256', Buffer.from('top-secret', 'utf8'))
    .update(`1700000000.${body}`)
    .digest('hex');
  assert.equal(signed.header, `t=1700000000,v1=${expected}`);
});

function orderBody(overrides = {}) {
  return {
    artistName: '블루필드',
    songTitle: '밤공기',
    email: 'blue@example.com',
    lyrics: '한 소절',
    video_type: 'typography',
    addon_square: true,
    price_total: 1,
    fax_number: '',
    refundPolicyAgreed: true,
    termsAgreed: true,
    customWithdrawalAgreed: true,
    policyVersion: '2026-12-07',
    audio: { name: 'song.mp3', mimeType: 'audio/mpeg', size: 8 },
    cover: { name: 'cover.png', mimeType: 'image/png', size: 4 },
    ...overrides,
  };
}

async function boot(overrides) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cde-hook-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    GOOGLE_AUTH_MODE: 'mock',
    MOCK_DRIVE_DIR: dir,
    DAILY_ORDER_CAP: '5',
    PRICE_KRW: '3500',
    ADDON_SQUARE_KRW: '1500',
    BANK_NAME: '카카오뱅크',
    BANK_ACCOUNT: '3333-00-0000000',
    BANK_HOLDER: '크루다에라',
    ORDER_RATE_LIMIT: '100',
    ...overrides,
  });
  const drive = createDrive(config);
  const app = createApp({ config, drive });
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    async close() {
      await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    },
  };
}

async function place(base, body = orderBody()) {
  const started = await fetch(`${base}/api/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify(body),
  });
  const created = await started.json();
  assert.equal(started.status, 201, JSON.stringify(created));
  for (const file of [created.uploads.audio, created.uploads.cover]) {
    const put = await fetch(new URL(file.url, base), {
      method: 'PUT',
      redirect: 'manual',
      headers: {
        'content-type': file.mimeType,
        'content-range': `bytes 0-${file.size - 1}/${file.size}`,
      },
      body: Buffer.alloc(file.size, 3),
    });
    assert.equal(put.status, 200);
  }
  const done = await fetch(`${base}/api/orders/complete`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ orderId: created.orderId, folderId: created.folderId }),
  });
  const receipt = await done.json();
  return { status: done.status, receipt, created };
}

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function readRaw(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

test('접수 완료만 서명된 웹훅을 보내고 실패해도 고객 응답은 성공이다', async () => {
  const hits = [];
  const hook = await listen(async (req, res) => {
    const raw = await readRaw(req);
    hits.push({
      raw,
      type: req.headers['content-type'],
      signature: req.headers['x-order-signature'],
      authorization: req.headers.authorization,
    });
    res.writeHead(hits.length === 1 ? 500 : 204);
    res.end();
  });
  const port = hook.address().port;
  const ctx = await boot({
    ORDER_WEBHOOK_URL: `http://127.0.0.1:${port}/hook`,
    ORDER_WEBHOOK_SECRET: 'hook-secret',
  });
  try {
    const first = await place(ctx.base);
    assert.equal(first.status, 200);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('웹훅이 오지 않았습니다')), 2000);
      const check = () => {
        if (hits.length) {
          clearTimeout(timer);
          resolve();
          return;
        }
        setTimeout(check, 15);
      };
      check();
    });
    assert.equal(hits.length, 1);
    const hit = hits[0];
    assert.equal(hit.authorization, undefined);
    assert.match(hit.type, /^application\/json/);
    const payload = JSON.parse(hit.raw);
    assert.equal(payload.orderId, first.receipt.orderId);
    assert.equal(payload.artistName, '블루필드');
    assert.equal(payload.songTitle, '밤공기');
    assert.equal(payload.email, 'blue@example.com');
    assert.equal(payload.priceKrw, 5000);
    assert.equal(payload.videoTypeLabel, '타이포그래피형 · 16:9 풀버전 + 1:1 정사각형');
    assert.equal(payload.video_type, 'typography');
    assert.equal(payload.addon_square, true);
    assert.equal(payload.price_base, 3500);
    assert.equal(payload.price_addon, 1500);
    assert.equal(payload.price_total, 5000);
    assert.equal(payload.folderName, first.receipt.folderName);
    assert.equal(payload.folderId, first.created.folderId);
    assert.match(payload.createdAt, /\+09:00$/);
    assert.deepEqual(Object.keys(payload), [
      'orderId', 'artistName', 'songTitle', 'email', 'priceKrw', 'videoTypeLabel', 'folderName', 'folderId', 'createdAt',
      'video_type', 'addon_square', 'price_base', 'price_addon', 'price_total',
      'orderCategory', 'orderCategoryLabel',
    ]);
    assert.equal(payload.orderCategory, 'general');
    assert.equal(payload.orderCategoryLabel, '일반주문');
    const match = /^t=(\d+),v1=([0-9a-f]+)$/.exec(hit.signature || '');
    assert.ok(match, hit.signature);
    const expected = signOrderWebhook(hit.raw, 'hook-secret', Number(match[1]));
    assert.equal(hit.signature, expected.header);

    const again = await fetch(`${ctx.base}/api/orders/complete`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderId: first.created.orderId, folderId: first.created.folderId }),
    });
    assert.equal(again.status, 200);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(hits.length, 1);

    const open = await fetch(`${ctx.base}/api/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ctx.base },
      body: JSON.stringify(orderBody({ songTitle: '취소곡' })),
    });
    const created = await open.json();
    assert.equal(open.status, 201);
    const aborted = await fetch(`${ctx.base}/api/orders/abort`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderId: created.orderId, folderId: created.folderId }),
    });
    assert.equal(aborted.status, 200);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(hits.length, 1);
  } finally {
    await ctx.close();
    await new Promise((resolve) => hook.close(resolve));
  }
});

test('응답하지 않는 웹훅도 접수 응답을 기다리지 않게 한다', async () => {
  let arrived = false;
  const hook = await listen(async (req) => {
    await readRaw(req);
    arrived = true;
  });
  const ctx = await boot({
    ORDER_WEBHOOK_URL: `http://127.0.0.1:${hook.address().port}/slow`,
    ORDER_WEBHOOK_SECRET: 'slow-secret',
  });
  try {
    const started = await fetch(`${ctx.base}/api/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ctx.base },
      body: JSON.stringify(orderBody({ songTitle: '느린알림' })),
    });
    const created = await started.json();
    assert.equal(started.status, 201);
    for (const file of [created.uploads.audio, created.uploads.cover]) {
      const put = await fetch(new URL(file.url, ctx.base), {
        method: 'PUT',
        redirect: 'manual',
        headers: {
          'content-type': file.mimeType,
          'content-range': `bytes 0-${file.size - 1}/${file.size}`,
        },
        body: Buffer.alloc(file.size, 1),
      });
      assert.equal(put.status, 200);
    }
    const before = Date.now();
    const done = await fetch(`${ctx.base}/api/orders/complete`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderId: created.orderId, folderId: created.folderId }),
    });
    const elapsed = Date.now() - before;
    assert.equal(done.status, 200);
    assert.ok(elapsed < 1000, `접수 응답이 ${elapsed}ms 걸렸습니다`);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('웹훅 요청이 시작되지 않았습니다')), 2000);
      const check = () => {
        if (arrived) {
          clearTimeout(timer);
          resolve();
          return;
        }
        setTimeout(check, 15);
      };
      check();
    });
  } finally {
    await ctx.close();
    hook.closeAllConnections?.();
    await new Promise((resolve) => hook.close(resolve));
  }
});
