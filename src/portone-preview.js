import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { createTestPayments, newTestPaymentId } from './portone.js';

export function createTestPaymentRouter(config, fetchPayment = globalThis.fetch) {
  const router = Router();
  const payments = createTestPayments(config.testPayment, fetchPayment);
  const amount = config.priceKrw;
  const signingKey = randomBytes(32);
  const sign = (id) => createHmac('sha256', signingKey).update(id).digest();

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['127.0.0.1', 'localhost'].includes(req.hostname) || req.socket.remoteAddress !== '127.0.0.1') {
      return res.sendStatus(404);
    }
    if (req.method === 'POST' && req.get('origin') !== `http://${req.get('host')}`) {
      return res.sendStatus(403);
    }
    next();
  });

  router.get('/', (_req, res) => {
    res.sendFile(fileURLToPath(new URL('./test-payment.html', import.meta.url)));
  });

  router.post('/start', (_req, res) => {
    const paymentId = newTestPaymentId();
    res.json({
      proof: sign(paymentId).toString('hex'),
      checkout: payments.start(paymentId, amount),
    });
  });

  router.post('/verify', async (req, res) => {
    const { paymentId, proof } = req.body || {};
    if (typeof paymentId !== 'string' || !/^crewtest[0-9a-f]{32}$/.test(paymentId)
      || typeof proof !== 'string' || !/^[0-9a-f]{64}$/.test(proof)
      || !timingSafeEqual(sign(paymentId), Buffer.from(proof, 'hex'))) {
      return res.status(400).json({ message: '이 브라우저에서 시작한 테스트 결제만 확인할 수 있어요.' });
    }

    try {
      const status = await payments.check(paymentId, amount);
      if (status === 'mismatch') {
        return res.status(409).json({ message: '결제 금액, 수단 또는 테스트 채널 정보가 일치하지 않아요.' });
      }
      if (status !== 'paid') {
        return res.status(409).json({ message: '포트원에서 결제 완료가 확인되지 않았어요.' });
      }
      res.json({ verified: true });
    } catch {
      res.status(502).json({ message: '포트원 결제 조회에 실패했어요. 테스트 설정을 확인한 뒤 다시 조회해 주세요.' });
    }
  });

  return router;
}
