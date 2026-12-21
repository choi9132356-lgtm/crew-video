import test from 'node:test';
import assert from 'node:assert/strict';
import { compose, customerNotifications, sender } from '../src/customer-mail.js';
import { gmailSender } from '../src/gmail.js';
import { createLivePayments } from '../src/portone.js';

const order = { email:'buyer@example.com', orderId:'CDE-001', paymentId:'crew'+'a'.repeat(32),
  paymentVerifiedAt:'2026-12-21',priceKrw:4000, paymentStatus:'paid',status:'접수' };
const config = {livePayment:{storeId:'store',channelKey:'live'},portoneWebhookSecret:'fake'};
const hook = {type:'Transaction.Cancelled',data:{storeId:'store',paymentId:order.paymentId,cancellationId:'c1'}};
const tick = () => new Promise(resolve=>setImmediate(resolve));

test('주문 확인 후 서명 및 원거래가 확인된 취소에 한 번만 발송',async()=>{
  const sent = [];
  let saved;
  const drive = {
    async notificationFiles(){return [{id:'file'}];},
    async readText(){return saved;},
    async updateText(id,type,text){saved=text;},
  };
  const payments = createLivePayments(config.livePayment,async()=>Response.json({
    id:order.paymentId,storeId:'store',currency:'KRW',status:'CANCELLED',
    channel:{type:'LIVE',key:'live',pgMerchantId:'IM000451'},method:{type:'PaymentMethodCard'},
    amount:{total:4000,cancelled:4000},cancellations:[{status:'SUCCEEDED',id:'c1',totalAmount:4000}],
  }));
  const deps = {drive,config,payments,send:async msg=>sent.push(msg)};
  assert.equal(await customerNotifications(deps).webhook('{}',{}),401);
  const notices = customerNotifications({...deps,verify:async()=>hook});
  await notices.accepted('file',{...order});
  await tick();
  assert.equal(sent.length,1);
  assert.match(sent[0].subject,/주문 접수/);
  assert.equal(sent[0].to,order.email);
  assert.equal(await notices.webhook('',{}),204);
  await tick();
  await notices.webhook('',{});
  await tick();
  assert.equal(sent.length,2);
  assert.match(sent[1].text,/이번 취소 금액  4,000원/);
  assert.equal(JSON.parse(saved).paymentStatus,'cancelled');
  assert.equal(await payments.cancellation(order,'other'),null);
});

test('네이버 발신 인증 실패 시 발송 차단, 인증 완료 시에만 발신 주소 적용',async()=>{
  const env={ORDER_MAIL_ENABLED:'true',ORDER_GMAIL_CLIENT_ID:'client',ORDER_GMAIL_CLIENT_SECRET:'secret',ORDER_GMAIL_REFRESH_TOKEN:'refresh'};
  let verified=false;
  let mail;
  const send=gmailSender(env, async (url,opts)=>{
    if(url.endsWith('/token')) return Response.json({access_token:'dummy'});
    if(url.includes('/settings/')) return Response.json({sendAsEmail:sender,verificationStatus:verified?'accepted':'pending'});
    mail=Buffer.from(JSON.parse(opts.body).raw,'base64url').toString();
    return Response.json({id:'1'});
  });
  const msg=compose(order,{kind:'receipt'});
  await assert.rejects(send(msg));
  assert.equal(mail,undefined);
  verified=true;
  await send(msg);
  assert.ok(mail.includes('From: CREW DA ERA <'+sender+'>'));
  assert.throws(()=>compose({...order,email:'a@a.com,b@b.com'},{}));
  assert.equal(gmailSender({}),null);
});
