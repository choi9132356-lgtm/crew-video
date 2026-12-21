import test from 'node:test';
import assert from 'node:assert/strict';
import { createLivePayments, newLivePaymentId } from '../src/portone.js';
import { loadConfig } from '../src/config.js';

const env = { NODE_ENV:'production', GOOGLE_AUTH_MODE:'oauth',
  PORTONE_LIVE_STORE_ID:'store-example', PORTONE_LIVE_CHANNEL_KEY:'channel-key-live',
  PORTONE_LIVE_API_SECRET:'private', PORTONE_KICC_REVIEW_ENABLED:'true',
  PORTONE_KICC_REVIEW_STORE_ID:'store-example', PORTONE_KICC_REVIEW_CHANNEL_KEY:'channel-key-test' };

test('실결제는 운영 환경에서 전용 설정이 모두 있을 때만 노출하고 심사용 채널을 숨긴다', () => {
  const config = loadConfig(env);
  assert.ok(config.livePayment);
  assert.equal(config.kiccReview, null);
  for (const override of [{ NODE_ENV:'development' }, { GOOGLE_AUTH_MODE:'mock' }, { PORTONE_LIVE_API_SECRET:'' }]) {
    assert.equal(loadConfig({...env,...override}).livePayment,null);
  }
});

test('실결제는 동일한 MID, 채널, 주문, 금액의 승인만 인정한다', async () => {
  const config = loadConfig(env).livePayment;
  const id = newLivePaymentId();
  const channel = { type:'LIVE', key:config.channelKey, pgMerchantId:'IM000451' };
  const payment = { status:'PAID', id, channel, currency:'KRW', storeId:config.storeId,
    method:{ type:'PaymentMethodCard' }, amount:{ total:6000, cancelled:0 } };
  let reply = payment;
  const service = createLivePayments(config, async (url, options) => {
    assert.equal(url,'https://api.portone.io/payments/'+id);
    assert.equal(options.headers.Authorization,'PortOne private');
    return Response.json(reply);
  });
  const request = service.start(id,6000);
  assert.equal(request.totalAmount,6000);
  assert.equal(request.customer,undefined);
  assert.ok(!JSON.stringify(request).includes('private'));
  assert.equal(await service.check(id,6000),'paid');
  for (const diff of [{id:'other'}, {storeId:'other'}, {currency:'USD'}, {status:'CANCELLED'},
    {amount:{total:4000,cancelled:0}}, {amount:{total:6000,cancelled:100}},
    ...[{type:'TEST'},{key:'other'},{pgMerchantId:'other'}].map(change=>({channel:{...channel,...change}}))]) {
    reply = {...payment,...diff};
    assert.notEqual(await service.check(id,6000),'paid');
  }
});

import { orderWebhookPayload } from '../src/webhook.js';

test('실결제 접수 알림에 테스트 표시를 하지 않는다', () => {
  const payload = orderWebhookPayload({paymentId:newLivePaymentId(),paymentMethod:'card',paymentStatus:'paid'},'folder',true);
  assert.equal(payload.testPayment,false);
  assert.equal(payload.paymentStatus,'paid');
});

test('웹훅 시크릿 설정 후 영상 주문 전용 알림 주소를 보낸다', () => {
  const config = loadConfig({...env,PORTONE_WEBHOOK_SECRET:'secret'});
  const request = createLivePayments(config.livePayment).start(newLivePaymentId(),4000);
  assert.deepEqual(request.noticeUrls,['https://video.movieday.co.kr/api/portone/webhook']);
  assert.equal(request.apiSecret,undefined);
});
