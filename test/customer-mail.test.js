import test from 'node:test';
import assert from 'node:assert/strict';
import { compose, customerNotifications, sender } from '../src/customer-mail.js';
import { gmailSender } from '../src/gmail.js';

const order = { email:'buyer@example.com', orderId:'CDE-001', paymentId:'crew'+'a'.repeat(32),
  paymentMethod:'card', paymentVerifiedAt:'2026-12-21',priceKrw:4000, paymentStatus:'paid',status:'접수' };
test('접수된 실결제 주문만 한 번 발송하며 다른 주문은 제외한다',async()=>{
  for(const item of [order,{...order,paymentStatus:'cancelled'},{...order,paymentMethod:'free'},{...order,paymentId:'crewtest'}]){
    const sent = [];
    let saved;
    const drive = {
      async notificationFiles(){return [{id:'file'}];},
      async readText(){return saved;},
      async updateText(id,type,text){saved=text;},
    };
    const notices = customerNotifications({drive,send:async msg=>sent.push(msg)});
    await notices.accepted('file',{...item});
    await new Promise(resolve=>setImmediate(resolve));
    await notices.retry();
    assert.equal(sent.length,item===order ? 1 : 0);
    if (item===order) assert.match(sent[0].subject,/주문 접수/);
  }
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
