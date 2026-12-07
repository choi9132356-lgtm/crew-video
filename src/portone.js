import { randomUUID } from 'node:crypto';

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
  if (!config) return null;
  return {
    start(paymentId, amount) {
      return testCheckout(config, paymentId, amount);
    },
    async check(paymentId, amount) {
      const response = await fetchPayment(`https://api.portone.io/payments/${encodeURIComponent(paymentId)}`, {
        headers: { Authorization: `PortOne ${config.apiSecret}` },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
      if (response.status === 404) return 'retry';
      if (!response.ok) throw new Error('PortOne payment lookup failed');
      const payment = await response.json();
      if (payment.status === 'FAILED' || payment.status === 'READY') return 'retry';
      if (payment.status !== 'PAID') return 'unconfirmed';
      if (payment.id !== paymentId || payment.storeId !== config.storeId
        || payment.channel?.type !== 'TEST' || payment.channel.key !== config.channelKey
        || payment.currency !== 'KRW' || payment.amount?.total !== amount
        || payment.method?.type !== 'PaymentMethodCard') return 'mismatch';
      return 'paid';
    },
  };
}
