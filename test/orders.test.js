import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { FOLDERS } from '../src/config.js';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDrive } from '../src/drive/index.js';
import { createOrderService } from '../src/orders.js';
import { seoulStamp } from '../src/seoul.js';

function testConfig(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cde-'));
  return loadConfig({
    NODE_ENV: 'test',
    GOOGLE_AUTH_MODE: 'mock',
    MOCK_DRIVE_DIR: dir,
    DAILY_ORDER_CAP: '5',
    PRICE_KRW: '3500',
    ADDON_SQUARE_KRW: '1500',
    ORDER_RATE_LIMIT: '100',
    ...overrides,
  });
}

async function boot(overrides = {}, payments) {
  const config = testConfig(overrides);
  const drive = createDrive(config);
  const orders = createOrderService({ config, drive, payments });
  const app = createApp({ config, drive, orders });
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    config,
    drive,
    base,
    async close() {
      await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    },
  };
}

function orderBody(overrides = {}) {
  return {
    artistName: '블루필드',
    songTitle: '밤공기',
    email: 'blue@example.com',
    video_type: 'player',
    addon_square: false,
    price_total: 1,
    lyrics: '밤공기가 식기 전에\n한 소절만 더',
    fax_number: '',
    refundPolicyAgreed: true,
    termsAgreed: true,
    customWithdrawalAgreed: true,
    policyVersion: '2026-12-07',
    audio: { name: 'my song.mp3', mimeType: 'audio/mpeg', size: 32 },
    cover: { name: 'cover.png', mimeType: 'image/png', size: 16 },
    ...overrides,
  };
}

async function postOrder(base, body = orderBody(), origin) {
  return fetch(`${base}/api/orders`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: origin || base,
    },
    body: JSON.stringify(body),
  });
}

async function putBytes(url, size, mime) {
  const response = await fetch(url, {
    method: 'PUT',
    redirect: 'manual',
    headers: {
      'content-type': mime,
      'content-range': `bytes 0-${size - 1}/${size}`,
    },
    body: Buffer.alloc(size, 7),
  });
  return response;
}

async function placeOrder(ctx, body = orderBody()) {
  const started = await postOrder(ctx.base, body);
  const created = await started.json();
  assert.equal(started.status, 201, JSON.stringify(created));
  const audio = await putBytes(new URL(created.uploads.audio.url, ctx.base), body.audio.size, created.uploads.audio.mimeType);
  const cover = await putBytes(new URL(created.uploads.cover.url, ctx.base), body.cover.size, created.uploads.cover.mimeType);
  assert.equal(audio.status, 200);
  assert.equal(cover.status, 200);
  const done = await fetch(`${ctx.base}/api/orders/complete`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ orderId: created.orderId, folderId: created.folderId }),
  });
  const receipt = await done.json();
  assert.equal(done.status, 200, JSON.stringify(receipt));
  return { created, receipt };
}

test('건강 확인과 주문 한 건이 order.json 규격으로 저장된다', async () => {
  const ctx = await boot();
  try {
    const health = await fetch(`${ctx.base}/api/health`);
    assert.equal((await health.json()).ok, true);
    const { created, receipt } = await placeOrder(ctx);
    assert.equal(receipt.priceKrw, 3500);
    assert.equal(receipt.paymentMethod, 'preview');
    assert.equal(receipt.paymentStatus, 'not_required');
    assert.equal(receipt.price_total, 3500);
    assert.equal(receipt.price_base, 3500);
    assert.equal(receipt.price_addon, 0);
    assert.equal(receipt.addon_square, false);
    assert.equal(receipt.video_type, 'player');
    assert.equal(receipt.bank, undefined);
    assert.equal(receipt.videoType, 'full');
    assert.equal(receipt.videoTypeLabel, '플레이어형 · 16:9 풀버전');
    assert.equal(created.uploads.audio.name, 'my song.mp3');

    const layout = await ctx.drive.ensureLayout(FOLDERS.root, FOLDERS.inbox, FOLDERS.working, FOLDERS.done);
    assert.ok(layout.workingId);
    assert.ok(layout.doneId);
    const children = await ctx.drive.listChildren(created.folderId);
    const names = children.map((item) => item.name).sort();
    assert.deepEqual(names, ['cover.png', 'lyrics.txt', 'my song.mp3', 'order.json']);
    const order = JSON.parse(await ctx.drive.readText(children.find((item) => item.name === 'order.json').id));
    assert.equal(order.schemaVersion, 1);
    assert.equal(order.status, '접수');
    assert.equal(order.paymentMethod, 'preview');
    assert.equal(order.timezone, 'Asia/Seoul');
    assert.equal(order.currency, 'KRW');
    assert.equal(order.files.audio.name, 'my song.mp3');
    assert.equal(order.files.audio.mimeType, 'audio/mpeg');
    assert.equal(order.videoType, 'full');
    assert.equal(order.videoTypeLabel, '플레이어형 · 16:9 풀버전');
    assert.equal(order.video_type, 'player');
    assert.equal(order.addon_square, false);
    assert.equal(order.price_base, 3500);
    assert.equal(order.price_addon, 0);
    assert.equal(order.price_total, 3500);
    assert.equal(order.priceKrw, 3500);
    assert.equal(order.orderCategory, 'general');
    assert.equal(order.orderCategoryLabel, '일반주문');
    assert.equal(order.refundPolicyAgreed, true);
    assert.match(order.refundPolicyAgreedAt, /\+09:00$/);
    assert.equal(order.termsAgreed, true);
    assert.equal(order.customWithdrawalAgreed, true);
    assert.equal(order.policyVersion, '2026-12-07');
    assert.equal(order.termsAgreedAt, order.createdAt);
    assert.equal(order.customWithdrawalAgreedAt, order.createdAt);
    assert.equal(Object.hasOwn(order, 'notes'), false);
    assert.ok(order.files.audio.driveFileId);
    assert.ok(order.files.lyrics.driveFileId);
    assert.match(order.createdAt, /\+09:00$/);
    assert.equal(await ctx.drive.readText(children.find((item) => item.name === 'lyrics.txt').id), '밤공기가 식기 전에\n한 소절만 더\n');

    const again = await fetch(`${ctx.base}/api/orders/complete`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderId: created.orderId, folderId: created.folderId }),
    });
    assert.equal(again.status, 200);
  } finally {
    await ctx.close();
  }
});

test('청크가 나뉘어도 파일이 이어진다', async () => {
  const ctx = await boot();
  try {
    const body = orderBody({ audio: { name: 'chunk.mp3', mimeType: 'audio/mpeg', size: 10 } });
    const started = await postOrder(ctx.base, body);
    const created = await started.json();
    assert.equal(started.status, 201);
    const first = await fetch(new URL(created.uploads.audio.url, ctx.base), {
      method: 'PUT',
      redirect: 'manual',
      headers: {
        'content-type': 'audio/mpeg',
        'content-range': 'bytes 0-5/10',
      },
      body: Buffer.alloc(6, 1),
    });
    assert.equal(first.status, 308);
    assert.match(first.headers.get('range') || '', /bytes=0-5/);
    const second = await fetch(new URL(created.uploads.audio.url, ctx.base), {
      method: 'PUT',
      redirect: 'manual',
      headers: {
        'content-type': 'audio/mpeg',
        'content-range': 'bytes 6-9/10',
      },
      body: Buffer.alloc(4, 2),
    });
    assert.equal(second.status, 200);
  } finally {
    await ctx.close();
  }
});

test('잘못된 입력, 허니팟, 다른 사이트 주소는 폴더를 만들지 않는다', async () => {
  const ctx = await boot();
  try {
    const bad = await postOrder(ctx.base, orderBody({ email: 'nope', audio: { name: 'a.flac', mimeType: 'audio/flac', size: 10 } }));
    const badBody = await bad.json();
    assert.equal(bad.status, 400);
    assert.equal(badBody.fields.email.includes('이메일'), true);
    assert.equal(badBody.fields.audio.includes('형식'), true);

    const spam = await postOrder(ctx.base, orderBody({ fax_number: 'https://spam.example' }));
    assert.equal(spam.status, 400);

    const foreign = await postOrder(ctx.base, orderBody(), 'https://evil.example');
    assert.equal(foreign.status, 403);

    const status = await (await fetch(`${ctx.base}/api/status`)).json();
    assert.equal(status.used, 0);
    assert.equal(status.open, true);
  } finally {
    await ctx.close();
  }
});

test('기존 일일 한도 설정이 있어도 11번째 카드 주문을 받는다', async () => {
  const ctx = await boot({ DAILY_ORDER_CAP: '3', CARD_PAYMENT_ENABLED: 'true' }, { start: () => ({}), check: async () => 'paid' });
  try {
    const layout = await ctx.drive.ensureLayout(FOLDERS.root, FOLDERS.inbox, FOLDERS.working, FOLDERS.done);
    const datePrefix = seoulStamp().date;
    await ctx.drive.createFolder(layout.workingId, `${datePrefix}_이미_제작중`);
    const general = await ctx.drive.createFolder(layout.doneId, '일반주문');
    await ctx.drive.createFolder(general.id, `${datePrefix}_완성한_주문`);
    await ctx.drive.createFolder(general.id, '20200101_지난_주문');
    const free = await ctx.drive.createFolder(layout.doneId, '크루다에라_무료');
    await ctx.drive.createFolder(free.id, `${datePrefix}_무료_주문`);
    const status = await (await fetch(`${ctx.base}/api/status`)).json();
    assert.equal(status.used, 2);
    assert.equal(status.remaining, undefined);
    for (let i=0; i<11; i++) {
      const started = await postOrder(ctx.base, orderBody({songTitle: '곡' + i, paymentMethod:'card'}));
      assert.equal(started.status, 201);
    }
    const after = await (await fetch(ctx.base+'/api/status')).json();
    assert.equal(after.open,true);
    assert.equal(after.cap,undefined);
    const bank = await postOrder(ctx.base, orderBody({paymentMethod:'bank_transfer'}));
    assert.equal(bank.status,400);
    const page = await (await fetch(ctx.base+'/')).text();
    assert.doesNotMatch(page,/오늘은 접수가 마감|data-remaining/);
    assert.match(page,/id="order-busy"/);
    assert.match(page,/id="payment-options"[^>]*hidden disabled/);
    assert.equal(after.bankTransferEnabled, false);
  } finally {
    await ctx.close();
  }
});

test('업로드 전 취소는 오늘 개수에서 빠진다', async () => {
  const ctx = await boot({ DAILY_ORDER_CAP: '1' });
  try {
    const started = await postOrder(ctx.base);
    const created = await started.json();
    assert.equal(started.status, 201);
    const aborted = await fetch(`${ctx.base}/api/orders/abort`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderId: created.orderId, folderId: created.folderId }),
    });
    assert.equal(aborted.status, 200);
    const status = await (await fetch(`${ctx.base}/api/status`)).json();
    assert.equal(status.used, 0);
    const again = await postOrder(ctx.base, orderBody({ songTitle: '다시' }));
    assert.equal(again.status, 201);
  } finally {
    await ctx.close();
  }
});

test('정책 페이지가 열리고 주문 화면에서 연결된다', async () => {
  const ctx = await boot();
  try {
    const privacy = await fetch(`${ctx.base}/privacy`);
    assert.equal(privacy.status, 200);
    assert.match(privacy.headers.get('content-type') || '', /html/);
    const html = await privacy.text();
    assert.match(html, /개인정보처리방침/);
    assert.match(html, /아티스트명/);
    assert.match(html, /crewdaera@naver.com/);
    assert.match(html, /CREW DA ERA/);
    assert.match(html, /구글 드라이브/);
    const home = await (await fetch(`${ctx.base}/`)).text();
    assert.match(home, /href="\/privacy"/);
    assert.match(home, /id="lyrics-notice"/);
    assert.match(home, /실제 노래에 나오는 가사 외에 다른 글씨/);
    assert.match(home, /가사 외 다른 글씨를 입력해 싱크가 맞지 않는 경우 환불이 불가합니다/);
    assert.match(home, /226-34-01829/);
    assert.match(home, /name="policyVersion" value="2026-12-07"/);
    for (const [route, title] of [['/terms', '서비스 이용약관'], ['/refund', '환불 정책']]) {
      assert.ok(home.includes(`href="${route}"`));
      const page = await fetch(`${ctx.base}${route}`);
      assert.equal(page.status, 200);
      assert.equal(page.headers.get('cache-control'), 'no-store');
      assert.match(await page.text(), new RegExp(`<h1>${title}</h1>`));
    }
  } finally {
    await ctx.close();
  }
});

test('정책 동의 누락과 이전 문서 버전을 주문 생성 전에 거절한다', async () => {
  const ctx = await boot();
  try {
    for (const [key, value] of [
      ['termsAgreed', undefined],
      ['customWithdrawalAgreed', 'true'],
      ['refundPolicyAgreed', false],
      ['policyVersion', '2026-12-04'],
    ]) {
      const response = await postOrder(ctx.base, orderBody({ [key]: value }));
      assert.equal(response.status, 400);
      assert.ok((await response.json()).fields[key]);
    }
    const status = await (await fetch(`${ctx.base}/api/status`)).json();
    assert.equal(status.used, 0);
  } finally {
    await ctx.close();
  }
});

test('카드 주문은 업로드 후 같은 결제 ID로 재시도하고 서버 승인 확인 후에만 접수한다', async () => {
  let state = 'retry';
  let checks = 0;
  const payments = {
    start: (paymentId, totalAmount) => ({ paymentId, totalAmount }),
    async check() {
      checks += 1;
      return state;
    },
  };
  const ctx = await boot({ CARD_PAYMENT_ENABLED: 'true' }, payments);
  try {
    const { created, receipt: prepared } = await placeOrder(ctx, orderBody({ paymentMethod: 'card', addon_square: true }));
    const orderApi = (action) => fetch(`${ctx.base}/api/orders/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderId: created.orderId, folderId: created.folderId }),
    });
    const readOrder = async () => {
      const files = await ctx.drive.listChildren(created.folderId);
      return JSON.parse(await ctx.drive.readText(files.find((file) => file.name === 'order.json').id));
    };
    assert.equal(prepared.checkout.totalAmount, 5000);
    assert.equal((await readOrder()).status, '카드 결제 대기');
    assert.equal((await orderApi('abort')).status, 400);
    assert.deepEqual(await (await orderApi('complete')).json(), prepared);
    state = 'mismatch';
    assert.equal((await orderApi('complete')).status, 409);
    assert.equal((await readOrder()).paymentStatus, 'awaiting_card');
    state = 'paid';
    const approved = await (await orderApi('complete')).json();
    assert.equal(approved.paymentStatus, 'paid');
    assert.equal(approved.paymentMethod, 'card');
    assert.equal(approved.bank, undefined);
    assert.equal((await readOrder()).paymentId, prepared.checkout.paymentId);
    assert.equal((await readOrder()).status, '접수');
    assert.deepEqual(await (await orderApi('complete')).json(), approved);
    assert.equal(checks, 3);
  } finally {
    await ctx.close();
  }
});

test('카드 설정이 없으면 서버가 카드 주문 생성을 거절한다', async () => {
  const ctx = await boot();
  try {
    const denied = await postOrder(ctx.base, orderBody({ paymentMethod: 'card' }));
    assert.equal(denied.status, 400);
    assert.ok((await denied.json()).fields.paymentMethod);
    const status = await (await fetch(`${ctx.base}/api/status`)).json();
    assert.equal(status.used, 0);
  } finally {
    await ctx.close();
  }
});

test('프로모 키가 맞을 때만 무료 홍보 주문으로 기록한다', async () => {
  const ctx = await boot({ PROMO_ORDER_KEY: 'owner-secret' });
  try {
    assert.equal((await (await fetch(`${ctx.base}/api/promo?key=owner-secret`)).json()).promo, true);
    assert.equal((await (await fetch(`${ctx.base}/api/promo?key=nope`)).json()).promo, false);
    assert.equal((await (await fetch(`${ctx.base}/api/promo`)).json()).promo, false);

    const spoofed = await placeOrder(ctx, orderBody({ orderCategory: 'free_promo', promo: 'nope' }));
    let saved = JSON.parse(await ctx.drive.readText(
      (await ctx.drive.listChildren(spoofed.created.folderId)).find((item) => item.name === 'order.json').id,
    ));
    assert.equal(saved.orderCategory, 'general');
    assert.equal(saved.orderCategoryLabel, '일반주문');
    assert.equal(Object.hasOwn(saved, 'promo'), false);
    assert.equal(Object.hasOwn(saved, 'orderCategory'), true);

    const promo = await placeOrder(ctx, orderBody({
      orderCategory: 'general',
      promo: 'owner-secret',
      songTitle: '홍보곡',
    }));
    saved = JSON.parse(await ctx.drive.readText(
      (await ctx.drive.listChildren(promo.created.folderId)).find((item) => item.name === 'order.json').id,
    ));
    assert.equal(saved.orderCategory, 'free_promo');
    assert.equal(saved.orderCategoryLabel, '크루다에라_무료');
    assert.equal(saved.priceKrw, 3500);
    assert.equal(Object.hasOwn(saved, 'promo'), false);
  } finally {
    await ctx.close();
  }
});

test('이퀄라이저형 주문의 키와 1:1 옵션 가격을 그대로 저장한다', async () => {
  const ctx = await boot();
  try {
    const { created, receipt } = await placeOrder(ctx, orderBody({ video_type: 'equalizer', addon_square: true }));
    assert.equal(receipt.video_type, 'equalizer');
    assert.equal(receipt.price_total, 5000);
    const files = await ctx.drive.listChildren(created.folderId);
    const order = JSON.parse(await ctx.drive.readText(files.find((file) => file.name === 'order.json').id));
    assert.equal(order.video_type, 'equalizer');
    assert.equal(order.price_base, 3500);
    assert.equal(order.price_addon, 1500);
  } finally {
    await ctx.close();
  }
});

test('이지페이 심사용 채널은 완전한 설정으로 활성화할 때만 노출한다', async () => {
  const settings = {
    PORTONE_KICC_REVIEW_STORE_ID: 'store-example',
    PORTONE_KICC_REVIEW_CHANNEL_KEY: 'channel-key-example',
  };
  assert.equal(loadConfig(settings).kiccReview, null);
  assert.equal(loadConfig({ PORTONE_KICC_REVIEW_ENABLED: 'true' }).kiccReview, null);
  const ctx = await boot({ ...settings, PORTONE_KICC_REVIEW_ENABLED: 'true' });
  try {
    const status = await (await fetch(`${ctx.base}/api/status`)).json();
    assert.equal(status.testPayment, false);
    assert.deepEqual(status.kiccReview, { storeId: 'store-example', channelKey: 'channel-key-example' });
    assert.equal((await postOrder(ctx.base, orderBody({ paymentMethod: 'card' }))).status, 400);
  } finally {
    await ctx.close();
  }
});

test('운영 환경의 mock 모드는 주문을 받지 않는다', async () => {
  const ctx = await boot({ NODE_ENV: 'production', GOOGLE_AUTH_MODE: 'mock' });
  try {
    const status = await (await fetch(`${ctx.base}/api/status`)).json();
    assert.equal(status.configured, false);
    assert.match(status.message, /mock/);
    const health = await fetch(`${ctx.base}/api/health`);
    assert.equal(health.status, 200);
    const denied = await postOrder(ctx.base);
    assert.equal(denied.status, 503);
  } finally {
    await ctx.close();
  }
});

test('계좌이체는 명시적으로 켜고 계좌 정보가 모두 있을 때만 복원된다', async () => {
  const ctx = await boot({CARD_PAYMENT_ENABLED:'true', BANK_TRANSFER_ENABLED:'true', BANK_NAME:'은행', BANK_ACCOUNT:'123', BANK_HOLDER:'예금주'});
  try {
    const {receipt} = await placeOrder(ctx, orderBody({paymentMethod:'bank_transfer'}));
    assert.equal(receipt.bank.account, '123');
    assert.equal(receipt.paymentStatus, 'awaiting_transfer');
    assert.equal(testConfig({CARD_PAYMENT_ENABLED:'true', BANK_TRANSFER_ENABLED:'true'}).bankTransferEnabled, false);
    assert.equal(testConfig({CARD_PAYMENT_ENABLED:'true', BANK_NAME:'은행', BANK_ACCOUNT:'123', BANK_HOLDER:'예금주'}).bankTransferEnabled, false);
  } finally { await ctx.close(); }
});

test('오픈베타 기본값은 계좌이체 전용이고 카드 주문은 서버에서 거절한다', async () => {
  const bank = { BANK_NAME: '은행', BANK_ACCOUNT: '123', BANK_HOLDER: '예금주' };
  const payments = { live: true, start: () => ({}), check: async () => 'paid' };
  const ctx = await boot(bank, payments);
  try {
    const status = await (await fetch(ctx.base + '/api/status')).json();
    assert.equal(status.betaBankTransferOnly, true);
    assert.equal(status.bankTransferEnabled, true);
    const page = await (await fetch(ctx.base + '/')).text();
    assert.match(page, /베타 운영 중 · 현재 계좌이체만 가능 · 입금 확인 후 제작/);
    const { receipt } = await placeOrder(ctx, orderBody({ paymentMethod: 'bank_transfer' }));
    assert.equal(receipt.paymentMethod, 'bank_transfer');
    assert.equal(receipt.paymentStatus, 'awaiting_transfer');
    assert.equal(receipt.bank.account, '123');
    const omitted = await placeOrder(ctx, orderBody({ songTitle: '다른 곡' }));
    assert.equal(omitted.receipt.paymentMethod, 'bank_transfer');
    const card = await postOrder(ctx.base, orderBody({ paymentMethod: 'card' }));
    assert.equal(card.status, 400);
    assert.ok((await card.json()).fields.paymentMethod);
    assert.equal(testConfig({ CARD_PAYMENT_ENABLED: 'true', ...bank }).betaBankTransferOnly, false);
  } finally { await ctx.close(); }
});

test('오픈베타에서는 계좌 정보가 없으면 계좌이체 주문을 받지 않는다', async () => {
  const ctx = await boot({}, { live: true, start: () => ({}), check: async () => 'paid' });
  try {
    const status = await (await fetch(ctx.base + '/api/status')).json();
    assert.equal(status.bankTransferEnabled, false);
    assert.equal((await postOrder(ctx.base, orderBody({ paymentMethod: 'bank_transfer' }))).status, 503);
  } finally { await ctx.close(); }
});
