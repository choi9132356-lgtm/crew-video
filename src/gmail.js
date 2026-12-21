import { sender } from './customer-mail.js';

const api = 'https://gmail.googleapis.com/gmail/v1/users/me';
const encode = text => Buffer.from(text).toString('base64');

export function gmailSender(env, request = globalThis.fetch) {
  if (env.ORDER_MAIL_ENABLED !== 'true') return null;
  const client_id = env.ORDER_GMAIL_CLIENT_ID;
  const client_secret = env.ORDER_GMAIL_CLIENT_SECRET;
  const refresh_token = env.ORDER_GMAIL_REFRESH_TOKEN;
  if (!client_id || !client_secret || !refresh_token) {
    console.error('주문 메일 인증 설정 누락');
    return null;
  }
  const call = (url, options) => request(url, {
    ...options, redirect:'error', signal:AbortSignal.timeout(12000),
  });
  return async ({ to, subject, text }) => {
    if (/[\r\n<>,;"]/.test(to)) throw new Error('Invalid recipient');
    let headers;
    try {
      const auth = await call('https://oauth2.googleapis.com/token', {
        method:'POST',body:new URLSearchParams({client_id,client_secret,refresh_token,grant_type:'refresh_token'}),
      });
      if (!auth.ok) throw new Error();
      const token = (await auth.json()).access_token;
      if (!token) throw new Error();
      headers = { Authorization:'Bearer ' + token };
      const res = await call(api+'/settings/sendAs/'+encodeURIComponent(sender), {headers});
      if (!res.ok) throw new Error();
      const alias = await res.json();
      if (alias.sendAsEmail !== sender || alias.verificationStatus !== 'accepted') throw new Error();
    } catch {
      throw Object.assign(new Error('Gmail sender unavailable'), {retryable:true});
    }
    const message = [
      'From: CREW DA ERA <'+sender+'>',
      'Reply-To: '+sender,
      'To: '+to,
      'Subject: =?UTF-8?B?'+encode(subject)+'?=',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64','',
      encode(text).match(/.{1,76}/g).join('\r\n'),
    ].join('\r\n');
    const res = await call(api+'/messages/send', {
      method:'POST', headers:{...headers,'Content-Type':'application/json'},
      body:JSON.stringify({ raw:Buffer.from(message).toString('base64url') }),
    });
    if (!res.ok) throw Object.assign(new Error('Gmail delivery rejected'), {retryable:res.status === 429});
  };
}
