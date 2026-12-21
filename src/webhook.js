import crypto from 'node:crypto';

const TIMEOUT_MS = 5000;

export function signOrderWebhook(body, secret, timestamp = Math.floor(Date.now() / 1000)) {
  const v1 = crypto
    .createHmac('sha256', Buffer.from(secret, 'utf8'))
    .update(`${timestamp}.${body}`)
    .digest('hex');
  return { timestamp, header: `t=${timestamp},v1=${v1}` };
}

export function orderWebhookPayload(order, folderId, includePayment = false) {
  return {
    orderId: order.orderId,
    artistName: order.artistName,
    songTitle: order.songTitle,
    email: order.email,
    priceKrw: order.priceKrw,
    videoTypeLabel: order.videoTypeLabel,
    folderName: order.folderName,
    folderId,
    createdAt: order.createdAt,
    video_type: order.video_type,
    addon_square: order.addon_square,
    price_base: order.price_base,
    price_addon: order.price_addon,
    price_total: order.price_total,
    orderCategory: order.orderCategory || 'general',
    orderCategoryLabel: order.orderCategoryLabel || '일반주문',
    ...(includePayment ? {
      paymentMethod: order.paymentMethod || 'bank_transfer',
      paymentStatus: order.paymentStatus || 'awaiting_transfer',
      ...(order.paymentMethod === 'card' ? { testPayment: order.paymentId?.startsWith('crewtest') ?? true } : {}),
    } : {}),
  };
}

export function notifyOrderWebhook(config, order, folderId, fetchImpl = globalThis.fetch) {
  const url = String(config.orderWebhookUrl || '').trim();
  if (!url) return;
  try {
    const body = JSON.stringify(orderWebhookPayload(order, folderId, Boolean(config.testPayment || config.livePayment)));
    const headers = { 'content-type': 'application/json' };
    const secret = String(config.orderWebhookSecret || '');
    if (secret) {
      headers['X-Order-Signature'] = signOrderWebhook(body, secret).header;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    timer.unref();
    fetchImpl(url, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    }).finally(() => {
      clearTimeout(timer);
    }).then((response) => {
      if (!response.ok) {
        console.error(`주문 알림 실패 ${order.orderId}: HTTP ${response.status}`);
      }
    }).catch((error) => {
      console.error(`주문 알림 실패 ${order.orderId}: ${error?.message || error}`);
    });
  } catch (error) {
    console.error(`주문 알림 실패 ${order.orderId}: ${error?.message || error}`);
  }
}
