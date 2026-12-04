import crypto from 'node:crypto';

const RESERVED = new Set(['order.json', 'lyrics.txt']);

function codePoints(value) {
  return Array.from(String(value));
}

export function sanitizeSegment(value, max) {
  const cleaned = codePoints(value)
    .join('')
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
  const sliced = codePoints(cleaned).slice(0, max).join('').trim().replace(/[. ]+$/g, '');
  return sliced || '제목없음';
}

export function buildFolderName(date, artist, title) {
  const name = `${date}_${sanitizeSegment(artist, 24)}_${sanitizeSegment(title, 36)}`;
  return codePoints(name).slice(0, 90).join('').replace(/[. ]+$/g, '');
}

export function storedFileName(original, role) {
  const base = String(original || '').split(/[/\\]/).pop() || '';
  let name = codePoints(base)
    .filter((char) => {
      const code = char.codePointAt(0);
      return code >= 32 && !'\\/:*?"<>|'.includes(char);
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
  if (!name) name = role === 'audio' ? 'audio' : 'cover';
  if (codePoints(name).length > 120) {
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 ? name.slice(dot) : '';
    const stem = dot > 0 ? name.slice(0, dot) : name;
    name = `${codePoints(stem).slice(0, 100).join('')}${codePoints(ext).slice(0, 12).join('')}`;
  }
  if (RESERVED.has(name.toLowerCase())) name = `${role}-${name}`;
  return name;
}

export function extensionOf(name) {
  const base = String(name || '').split(/[/\\]/).pop() || '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return '';
  return base.slice(dot).toLowerCase();
}

export function createOrderId(date) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let index = 0; index < 6; index += 1) suffix += alphabet[bytes[index] % alphabet.length];
  return `CDE-${date}-${suffix}`;
}

export function isOrderId(value) {
  return /^CDE-\d{8}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(String(value || ''));
}

export function isDriveId(value) {
  return /^[a-zA-Z0-9_-]{8,}$/.test(String(value || ''));
}
