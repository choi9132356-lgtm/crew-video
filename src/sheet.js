import { VIDEO_STYLES } from './config.js';
import { ORDER_CATEGORIES } from './promo.js';

const TIMEOUT_MS = 10_000;

const PAYMENT_METHODS = {
  preview: '미리보기',
  free: '무료',
  bank_transfer: '계좌이체',
  card: '카드결제',
};

const PAYMENT_STATUSES = {
  not_required: '결제 불필요',
  awaiting_transfer: '입금 대기',
  awaiting_card: '결제 대기',
  paid: '결제 완료',
};

export function sheetText(value) {
  const text = String(value ?? '');
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

export function formatSheetTime(value) {
  const text = String(value || '');
  const local = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(text);
  if (local && text.includes('+09:00')) return `${local[1]} ${local[2]}`;
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return sheetText(text);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]),
  );
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day} ${hour}:${parts.minute}`;
}

function labeled(map, value, fallback) {
  const key = String(value || fallback);
  return sheetText(map[key] || key);
}

function amount(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function quote(value) {
  return String(value ?? '').replace(/"/g, '""');
}

export function buildOrderSheetRow(order, folderId) {
  const style = VIDEO_STYLES[order.video_type]?.label || order.video_type || '';
  const folderUrl = `https://drive.google.com/drive/folders/${quote(folderId)}`;
  const link = `=HYPERLINK("${folderUrl}","${quote(order.folderName)}")`;
  return [
    formatSheetTime(order.submittedAt || order.createdAt),
    sheetText(order.orderId),
    sheetText(order.artistName),
    sheetText(order.songTitle),
    sheetText(order.email),
    sheetText(style),
    order.addon_square ? 'Y' : 'N',
    amount(order.price_base),
    amount(order.price_addon),
    amount(order.price_total ?? order.priceKrw),
    labeled(PAYMENT_METHODS, order.paymentMethod, 'bank_transfer'),
    labeled(PAYMENT_STATUSES, order.paymentStatus, 'awaiting_transfer'),
    order.refundPolicyAgreed ? 'Y' : 'N',
    sheetText(order.files?.audio?.name),
    sheetText(order.files?.cover?.name),
    sheetText(order.lyrics),
    link,
    '',
    sheetText(order.orderCategoryLabel || ORDER_CATEGORIES[order.orderCategory] || ORDER_CATEGORIES.general),
    sheetText(order.video_type),
  ];
}

export function appendOrderToSheet({
  config,
  order,
  folderId,
  getAccessToken,
  fetchImpl = globalThis.fetch,
}) {
  const sheetId = String(config?.orderSheetId || '').trim();
  if (!sheetId || !order) return;
  const run = async () => {
    if (typeof getAccessToken !== 'function') {
      throw new Error('드라이브 접근 토큰을 가져올 수 없습니다.');
    }
    const token = await getAccessToken();
    const range = encodeURIComponent('주문!A:T');
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    timer.unref();
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: [buildOrderSheetRow(order, folderId)] }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        console.error(`주문 시트 기록 실패 ${order.orderId}: HTTP ${response.status} ${detail.slice(0, 300)}`);
      }
    } finally {
      clearTimeout(timer);
    }
  };
  run().catch((error) => {
    console.error(`주문 시트 기록 실패 ${order.orderId}: ${error?.message || error}`);
  });
}
