import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { isAllowedOrigin } from './config.js';
import { createDrive } from './drive/index.js';
import { createOrderService } from './orders.js';
import { promoKeyMatches } from './promo.js';
import { createTestPaymentRouter } from './portone-preview.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

function createRateLimiter(limit, windowMs) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((time) => now - time < windowMs);
    if (recent.length >= limit) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.set(key, recent);
    return true;
  };
}

function sendError(res, error) {
  const code = error.code || 'error';
  const status = error.status || (code === 'config' ? 503 : 500);
  if (status >= 500 && code !== 'config' && code !== 'drive') {
    console.error(error.detail || error.stack || error.message);
  }
  const body = {
    error: code,
    message: status >= 500 && code !== 'config' && code !== 'drive'
      ? '처리하지 못했어요. 잠시 후 다시 시도해 주세요.'
      : (error.message || '처리하지 못했어요.'),
  };
  if (error.fields) body.fields = error.fields;
  res.status(status).json(body);
}

export function createApp({ config, drive = createDrive(config), orders = createOrderService({ drive, config }) } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (config.production || config.onRailway) app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  const allowOrder = createRateLimiter(config.rateLimit, 10 * 60 * 1000);

  if (typeof drive.acceptChunk === 'function') {
    app.put('/api/mock-upload/:token', express.raw({ type: () => true, limit: '20mb' }), async (req, res, next) => {
      try {
        const result = await drive.acceptChunk(req.params.token, req.body, req.get('content-range'));
        if (result.range) res.setHeader('Range', result.range);
        if (result.body && typeof result.body === 'object') res.status(result.status).json(result.body);
        else res.status(result.status).end(result.body || '');
      } catch (error) {
        next(error);
      }
    });
  }

  app.post('/api/portone/webhook', express.text({type:'application/json', limit:'128kb'}), async (req,res) => {
    try {
      const status = await orders.portoneWebhook(req.body, req.headers);
      res.sendStatus(status === 204 ? 200 : status);
    } catch {
      console.error('포트원 취소 내역 확인 지연');
      res.sendStatus(503);
    }
  });
  app.use(express.json({ limit: '300kb' }));
  if (config.testPayment) app.use('/test-payment', createTestPaymentRouter(config));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/promo', (req, res) => {
    res.json({ promo: promoKeyMatches(req.query.key, config.promoOrderKey) });
  });

  app.get('/api/status', async (_req, res, next) => {
    try {
      res.json({
        ...(await orders.getStatus()),
        testPayment: Boolean(config.testPayment),
        livePayment: Boolean(config.livePayment),
        bankTransferEnabled: Boolean(config.bankTransferEnabled),
        ...(config.kiccReview ? { kiccReview: config.kiccReview } : {}),
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/orders', async (req, res, next) => {
    try {
      const origin = req.get('origin');
      if (!isAllowedOrigin(origin, config, req.get('host'))) {
        res.status(403).json({ error: 'origin', message: '이 페이지에서 주문해 주세요.' });
        return;
      }
      if (!allowOrder(req.ip || 'unknown')) {
        res.status(429).json({ error: 'ratelimit', message: '잠시 후 다시 시도해 주세요.' });
        return;
      }
      const created = await orders.start(req.body || {}, origin);
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/orders/complete', async (req, res, next) => {
    try {
      const result = await orders.complete({
        orderId: req.body?.orderId,
        folderId: req.body?.folderId,
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/orders/abort', async (req, res, next) => {
    try {
      const result = await orders.abort({
        orderId: req.body?.orderId,
        folderId: req.body?.folderId,
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  for (const page of ['privacy', 'terms', 'refund']) {
    app.get(`/${page}`, (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.join(publicDir, `${page}.html`));
    });
  }

  app.use(express.static(publicDir, {
    index: 'index.html',
    etag: true,
    maxAge: 0,
    setHeaders(res, filePath) {
      if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-store');
    },
  }));

  app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ error: 'notfound', message: '없는 주소입니다.' });
      return;
    }
    res.status(404).type('html').send('페이지를 찾지 못했습니다.');
  });

  app.use((error, _req, res, _next) => {
    if (res.headersSent) return;
    sendError(res, error);
  });

  return app;
}
