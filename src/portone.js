import { randomUUID } from 'node:crypto';

export function newLivePaymentId() {
  return 'crew' + randomUUID().replaceAll('-', '');
}

export function newTestPaymentId() {
  return `crewtest${randomUUID().replaceAll('-', '')}`;
}

export function testCheckout({ storeId, channelKey }, paymentId, totalAmount) {
  return {
    storeId,
    channelKey,
    paymentId,
    totalAmount,
    orderName: '크루다에라 가사 영상 제작 (테스트)',
    currency: 'CURRENCY_KRW',
    payMethod: 'CARD',
    customer: {
      fullName: '테스트 구매자',
      phoneNumber: '010-0000-1234',
      email: 'customer@example.com',
    },
  };
}

export function createTestPayments(config, fetchPayment = globalThis.fetch) {
  return createPayments(config, fetchPayment, false);
}

export function createLivePayments(config, fetchPayment = globalThis.fetch) {
  return createPayments(config, fetchPayment, true);
}

function createPayments(config, fetchPayment, live) {
  if (!config) return null;
  async function lookup(paymentId) {
    const response = await fetchPayment(`https://api.portone.io/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `PortOne ${config.apiSecret}` },
      redirect: 'error', signal: AbortSignal.timeout(10000),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('PortOne payment lookup failed');
    return response.json();
  }
  function matches(payment, paymentId, amount) {
    return payment?.id === paymentId && payment.storeId === config.storeId
      && payment.channel?.type === (live ? 'LIVE' : 'TEST') && payment.channel.key === config.channelKey
      && (!live || payment.channel.pgMerchantId === 'IM000451')
      && payment.currency === 'KRW' && payment.amount?.total === amount
      && payment.method?.type === 'PaymentMethodCard';
  }
  return {
    live,
    async cancellation(order, cancellationId) {
      if (!live) return null;
      const payment = await lookup(order.paymentId);
      if (!matches(payment, order.paymentId, order.priceKrw)
        || !['CANCELLED', 'PARTIAL_CANCELLED'].includes(payment.status)) return null;
      const item = payment.cancellations?.find(c => c.id === cancellationId && c.status === 'SUCCEEDED');
      if (!item || !Number.isSafeInteger(item.totalAmount) || item.totalAmount <= 0
        || !Number.isSafeInteger(payment.amount.cancelled) || payment.amount.cancelled < item.totalAmount
        || payment.amount.cancelled > order.priceKrw) return null;
      return { id: cancellationId, amount: item.totalAmount, total: payment.amount.cancelled };
    },
    start(paymentId, amount) {
      if (live) return {
        storeId: config.storeId, channelKey: config.channelKey,
        paymentId, totalAmount: amount, orderName: '크루다에라 가사 영상 제작',
        currency: 'KRW', payMethod: 'CARD',
        ...(config.noticeUrl ? { noticeUrls: [config.noticeUrl] } : {}),
      };
      return testCheckout(config, paymentId, amount);
    },
    async check(paymentId, amount) {
      const payment = await lookup(paymentId);
      if (!payment) return 'retry';
      if (payment.status === 'FAILED' || payment.status === 'READY') return 'retry';
      if (payment.status !== 'PAID') return 'unconfirmed';
      if (!matches(payment, paymentId, amount) || (live && payment.amount.cancelled !== 0)) return 'mismatch';
      return 'paid';
    },
  };
}
