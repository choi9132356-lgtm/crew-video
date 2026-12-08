import crypto from 'node:crypto';

export const ORDER_CATEGORIES = {
  general: '일반주문',
  free_promo: '크루다에라_무료',
};

export function promoKeyMatches(provided, expected) {
  const secret = String(expected || '');
  if (!secret) return false;
  const given = crypto.createHash('sha256').update(String(provided ?? '')).digest();
  const wanted = crypto.createHash('sha256').update(secret).digest();
  return crypto.timingSafeEqual(given, wanted);
}

export function resolveOrderCategory(providedKey, expectedKey) {
  const id = promoKeyMatches(providedKey, expectedKey) ? 'free_promo' : 'general';
  return { orderCategory: id, orderCategoryLabel: ORDER_CATEGORIES[id] };
}
