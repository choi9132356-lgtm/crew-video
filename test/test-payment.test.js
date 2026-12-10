import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createTestPaymentRouter } from '../src/portone-preview.js';

const env = {
  PORTONE_TEST_STORE_ID: 'store-test',
  PORTONE_TEST_CHANNEL_KEY: 'channel-key-test',
  PORTONE_TEST_API_SECRET: 'private-test-secret',
};

async function listen(app, t) {
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('운영 및 Railway에는 테스트 결제 경로가 노출되지 않는다', async (t) => {
  for (const overrides of [{ NODE_ENV: 'production' }, { RAILWAY_PROJECT_ID: 'project' }, {}]) {
    const vars = Object.keys(overrides).length ? { ...env, ...overrides } : {};
    const config = loadConfig(vars);
    assert.equal(config.testPayment, null);
    const base = await listen(createApp({ config, drive: {} }), t);
    assert.equal((await fetch(`${base}/test-payment`)).status, 404);
  }
});

test('서버가 발급한 테스트 요청만 조회하고 포트원 응답을 검증한다', async (t) => {
  const config = loadConfig(env);
  let providerResponse;
  let lookups = 0;
  const app = express().use(express.json()).use('/test-payment', createTestPaymentRouter(config, async (url, options) => {
    lookups += 1;
    assert.equal(url, `https://api.portone.io/payments/${providerResponse.id}`);
    assert.equal(options.headers.Authorization, 'PortOne private-test-secret');
    return Response.json(providerResponse);
  }));
  const base = await listen(app, t);
  const post = (path, body, origin = base) => fetch(`${base}/test-payment/${path}`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.match(await (await fetch(`${base}/test-payment`)).text(), /KG이니시스 카드 결제 테스트/);
  assert.equal((await post('start', {}, 'https://example.com')).status, 403);
  const intent = await (await post('start', { totalAmount: 1 })).json();
  assert.equal(intent.checkout.totalAmount, 4000);
  assert.equal(intent.checkout.payMethod, 'CARD');
  assert.ok(!JSON.stringify(intent).includes(env.PORTONE_TEST_API_SECRET));
  const { paymentId } = intent.checkout;
  assert.equal((await post('verify', { paymentId, proof: '0'.repeat(64) })).status, 400);
  assert.equal(lookups, 0);
  const paid = {
    id: paymentId,
    storeId: env.PORTONE_TEST_STORE_ID,
    channel: { type: 'TEST', key: env.PORTONE_TEST_CHANNEL_KEY },
    currency: 'KRW',
    method: { type: 'PaymentMethodCard' },
    amount: { total: 4000 },
    status: 'PAID',
  };
  const request = { paymentId, proof: intent.proof };
  for (const overrides of [
    { status: 'FAILED' }, { status: 'CANCELLED' }, { amount: { total: 1 } },
    { channel: { ...paid.channel, type: 'LIVE' } }, { channel: { ...paid.channel, key: 'other' } },
    { currency: 'USD' }, { method: { type: 'PaymentMethodEasyPay' } }, { storeId: 'other' },
  ]) {
    providerResponse = { ...paid, ...overrides };
    assert.equal((await post('verify', request)).status, 409);
  }
  providerResponse = paid;
  assert.deepEqual(await (await post('verify', request)).json(), { verified: true });
});
