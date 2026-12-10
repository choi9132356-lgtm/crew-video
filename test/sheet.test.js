import assert from 'node:assert/strict';
import test from 'node:test';
import { appendOrderToSheet, buildOrderSheetRow, sheetText } from '../src/sheet.js';

const order = {
  submittedAt: '2026-12-06T21:05:11+09:00',
  orderId: 'CDE-20261206-AB23CD',
  artistName: '=블루',
  songTitle: '밤공기',
  email: 'blue@example.com',
  video_type: 'player',
  addon_square: true,
  price_base: 3500,
  price_addon: 1500,
  price_total: 5000,
  priceKrw: 5000,
  paymentMethod: 'bank_transfer',
  paymentStatus: 'awaiting_transfer',
  refundPolicyAgreed: true,
  lyrics: '@가사\n두 줄',
  folderName: '폴더 "이름"',
  files: { audio: { name: '+song.mp3' }, cover: { name: 'cover.png' } },
};

test('시트는 기존 열을 보존하고 T열에 영상 유형 키를 기록한다', () => {
  const row = buildOrderSheetRow(order, 'folder"id');
  assert.equal(row.length, 20);
  assert.equal(row[0], '2026-12-06 21:05');
  assert.equal(row[1], 'CDE-20261206-AB23CD');
  assert.equal(row[2], "'=블루");
  assert.equal(row[3], '밤공기');
  assert.equal(row[5], '플레이어형');
  assert.equal(row[6], 'Y');
  assert.equal(row[7], 3500);
  assert.equal(row[8], 1500);
  assert.equal(row[9], 5000);
  assert.equal(typeof row[9], 'number');
  assert.equal(row[10], '계좌이체');
  assert.equal(row[11], '입금 대기');
  assert.equal(row[12], 'Y');
  assert.equal(row[13], "'+song.mp3");
  assert.equal(row[15], "'@가사\n두 줄");
  assert.equal(row[16], '=HYPERLINK("https://drive.google.com/drive/folders/folder""id","폴더 ""이름""")');
  assert.equal(row[17], '');
  assert.equal(row[18], '일반주문');
  assert.equal(row[19], 'player');
  const equalizer = buildOrderSheetRow({ ...order, video_type: 'equalizer' }, 'folder');
  assert.equal(equalizer[5], '이퀄라이저형');
  assert.equal(equalizer[19], 'equalizer');
  assert.equal(sheetText('-메모'), "'-메모");
});

test('카드 결제와 알 수 없는 값은 그대로 적되 수식은 막는다', () => {
  const row = buildOrderSheetRow({
    ...order,
    video_type: 'typography',
    addon_square: false,
    paymentMethod: 'card',
    paymentStatus: 'paid',
    refundPolicyAgreed: false,
    artistName: '이름',
    lyrics: '가사',
    files: { audio: { name: 'a.mp3' }, cover: { name: 'c.png' } },
    folderName: '폴더',
    orderCategory: 'free_promo',
    orderCategoryLabel: '크루다에라_무료',
  }, 'abc');
  assert.equal(row[5], '타이포그래피형');
  assert.equal(row[6], 'N');
  assert.equal(row[10], '카드결제');
  assert.equal(row[11], '결제 완료');
  assert.equal(row[12], 'N');
  assert.equal(row[18], '크루다에라_무료');

  const custom = buildOrderSheetRow({
    ...order,
    paymentMethod: '=hack',
    paymentStatus: 'custom',
  }, 'abc');
  assert.equal(custom[10], "'=hack");
  assert.equal(custom[11], 'custom');
});

test('시트 ID가 없으면 요청하지 않고, 403이어도 예외를 던지지 않는다', async () => {
  let calls = 0;
  appendOrderToSheet({
    config: { orderSheetId: '' },
    order,
    folderId: 'abc',
    getAccessToken: async () => 'token',
    fetchImpl: async () => {
      calls += 1;
      return new Response('no', { status: 500 });
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls, 0);

  let seen;
  appendOrderToSheet({
    config: { orderSheetId: 'sheet id' },
    order,
    folderId: 'abc',
    getAccessToken: async () => 'drive-token',
    fetchImpl: async (url, options) => {
      seen = { url: String(url), options };
      return new Response('forbidden', { status: 403 });
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.match(seen.url, /spreadsheets\/sheet%20id\/values\//);
  assert.match(decodeURIComponent(seen.url), /주문!A:T:append/);
  assert.match(seen.url, /valueInputOption=USER_ENTERED/);
  assert.match(seen.url, /insertDataOption=INSERT_ROWS/);
  assert.equal(seen.options.headers.Authorization, 'Bearer drive-token');
  const body = JSON.parse(seen.options.body);
  assert.equal(body.values[0].length, 20);
  assert.equal(body.values[0][9], 5000);
});
