import { Webhook } from '@portone/server-sdk';

export const sender = 'crewdaera@naver.com';
const won = n => n.toLocaleString('ko-KR') + '원';

export function compose(order, event) {
  if (!/^[^\s@,;<>:"\\]+@[^\s@,;<>:"\\]+\.[^\s@,;<>:"\\]+$/.test(order.email)) {
    throw new Error('Invalid single recipient');
  }
  const cancel = event.kind === 'cancel';
  const title = cancel ? (event.total === order.priceKrw ? '카드 결제 취소' : '카드 부분 취소') : '주문 접수';
  const lines = [
    '안녕하세요. 크루다에라입니다.', '',
    cancel ? '요청하신 카드 결제 취소가 완료되었습니다.' : '가사 영상 제작 주문이 접수되었습니다.',
    '', '주문번호  ' + order.orderId,
    '상품  크루다에라 가사 영상 제작',
    '결제 금액  ' + won(order.priceKrw),
    ...(cancel ? [
      '이번 취소 금액  ' + won(event.amount),
      '남은 결제 금액  ' + won(order.priceKrw - event.total),
      '', '카드사에 따라 취소 내역이 반영되는 시점이 다를 수 있습니다.',
    ] : [
      '결제 수단  카드', '',
      '완성된 영상은 주문하신 이메일로 보내드립니다.',
      '실제 제작에 착수하기 전까지 전액 환불을 요청하실 수 있습니다.',
    ]),
    '', '문의하실 때 이 메일에 주문번호와 함께 회신해 주세요.', '크루다에라 · 무비데이스튜디오', sender,
  ];
  return { from:sender, to:order.email, subject:'[크루다에라] ' + title + ' 완료 · ' + order.orderId, text:lines.join('\n') };
}

export function customerNotifications({drive, config, payments, send, verify = Webhook.verify}) {
  const busy = new Set();
  async function serialize(id, task) {
    if (busy.has(id)) throw new Error('Order notification busy');
    busy.add(id);
    try { return await task(); } finally { busy.delete(id); }
  }
  async function save(id, order) {
    const pending = order.mailEvents?.some(e => e.state === 'pending');
    await drive.updateText(id, 'application/json', JSON.stringify(order,null,2) + '\n', {
      crewPayment:order.paymentId, crewMail:pending ? 'pending' : 'idle',
    });
  }
  async function deliver(id) {
    if (!send) return;
    await serialize(id, async () => {
      const order = JSON.parse(await drive.readText(id));
      if (!/^crew[0-9a-f]{32}$/.test(order.paymentId) || !order.paymentVerifiedAt) return;
      for (const event of order.mailEvents || []) {
        if (event.state !== 'pending' || event.retryAt > Date.now()) continue;
        // Persist the claim before handing off. An ambiguous provider response needs manual review.
        event.state = 'sending';
        event.attempts = (event.attempts || 0) + 1;
        await save(id, order);
        try {
          await send(compose(order,event));
          event.state = 'sent';
          event.sentAt = new Date().toISOString();
        } catch (error) {
          event.state = error.retryable && event.attempts < 5 ? 'pending' : 'review';
          event.retryAt = Date.now() + 60000 * 2 ** (event.attempts - 1);
          console.error('고객 메일 발송 확인 필요', order.orderId, event.kind, event.state);
        }
        await save(id, order);
      }
    });
  }
  function schedule(id) {
    if (send) deliver(id).catch(() => console.error('고객 메일 처리 지연'));
  }
  return {
    async accepted(id, order) {
      if (send) order.mailEvents = [{kind:'receipt',state:'pending'}];
      await save(id,order);
      schedule(id);
    },
    async retry() {
      if (!send) return;
      const files = await drive.notificationFiles('crewMail','pending');
      for (const file of files) {
        if (!busy.has(file.id)) await deliver(file.id);
      }
    },
    async webhook(payload, headers) {
      if (!config.portoneWebhookSecret || !config.livePayment) return 503;
      let hook;
      try { hook = await verify(config.portoneWebhookSecret,payload,headers); }
      catch { return 401; }
      if (!['Transaction.Cancelled','Transaction.PartialCancelled'].includes(hook.type)) return 204;
      const { storeId,paymentId,cancellationId } = hook.data;
      if (storeId !== config.livePayment.storeId || !/^crew[0-9a-f]{32}$/.test(paymentId) || !cancellationId) return 204;
      const files = await drive.notificationFiles('crewPayment',paymentId);
      if (files.length !== 1) return 503;
      const { id } = files[0];
      await serialize(id,async () => {
        const order = JSON.parse(await drive.readText(id));
        if (order.paymentId !== paymentId || !order.paymentVerifiedAt) throw new Error('Order mismatch');
        order.cancellations ||= [];
        if (order.cancellations.some(c => c.id === cancellationId)) return;
        const item = await payments.cancellation(order,cancellationId);
        if (!item) throw new Error('Unverified cancellation');
        order.cancellations.push(item);
        order.cancelledKrw = Math.max(order.cancelledKrw || 0,item.total);
        const full = order.cancelledKrw === order.priceKrw;
        order.paymentStatus = full ? 'cancelled' : 'partial_cancelled';
        if (full) order.status = '결제 취소';
        if (send) {
          order.mailEvents ||= [];
          for (const event of order.mailEvents) {
            if (full && event.kind === 'receipt' && event.state === 'pending') event.state = 'superseded';
          }
          order.mailEvents.push({kind:'cancel',state:'pending',...item});
        }
        await save(id,order);
      });
      schedule(id);
      return 204;
    },
  };
}
