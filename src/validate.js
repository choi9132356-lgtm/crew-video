import { LIMITS, VIDEO_STYLES } from './config.js';
import { extensionOf } from './names.js';

const AUDIO_EXT = new Set(['.mp3']);
const COVER_EXT = new Set(['.jpg', '.jpeg', '.png']);
const POLICY_VERSION = '2026-12-07';
const AUDIO_MIME = new Set([
  '',
  'application/octet-stream',
  'audio/mpeg',
  'audio/mp3',
]);
const COVER_MIME = new Set([
  '',
  'application/octet-stream',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/x-png',
]);

function clean(value) {
  return String(value ?? '').replace(/\r\n/g, '\n').trim();
}

export function normalizeAudioMime() {
  return 'audio/mpeg';
}

export function normalizeCoverMime(ext) {
  return ext === '.png' ? 'image/png' : 'image/jpeg';
}

function checkFile(file, { exts, mimes, max, label, oversizeMessage }) {
  if (!file || typeof file !== 'object') return `${label} 파일을 올려 주세요.`;
  const name = String(file.name || '');
  const ext = extensionOf(name);
  const mime = String(file.mimeType || '').toLowerCase();
  const size = Number(file.size);
  if (!exts.has(ext)) return `${label} 형식을 확인해 주세요.`;
  if (!mimes.has(mime)) return `${label} 형식을 확인해 주세요.`;
  if (!Number.isFinite(size) || size < 1) return `${label} 파일이 비어 있습니다.`;
  if (size > max) {
    if (oversizeMessage) return oversizeMessage;
    const mb = Math.round(max / (1024 * 1024));
    return `${label}은 ${mb}MB 이하만 받을 수 있습니다.`;
  }
  return null;
}

function styleLabel(videoType, addonSquare) {
  const name = VIDEO_STYLES[videoType].label;
  return addonSquare
    ? `${name} · 16:9 풀버전 + 1:1 정사각형`
    : `${name} · 16:9 풀버전`;
}

export function validateOrder(input, prices) {
  const errors = {};
  const artistName = clean(input.artistName);
  const songTitle = clean(input.songTitle);
  const email = clean(input.email);
  const lyrics = clean(input.lyrics);
  const videoType = clean(input.video_type);
  const addonSquare = input.addon_square === true || input.addon_square === 1 || input.addon_square === 'true' || input.addon_square === '1' || input.addon_square === 'on';

  if (!artistName) errors.artistName = '아티스트명을 적어 주세요.';
  else if ([...artistName].length > LIMITS.artistMax) errors.artistName = `아티스트명은 ${LIMITS.artistMax}자 이하로 적어 주세요.`;

  if (!songTitle) errors.songTitle = '곡 제목을 적어 주세요.';
  else if ([...songTitle].length > LIMITS.titleMax) errors.songTitle = `곡 제목은 ${LIMITS.titleMax}자 이하로 적어 주세요.`;

  if (!email) errors.email = '이메일을 적어 주세요.';
  else if (email.length > LIMITS.emailMax || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = '이메일 형식을 확인해 주세요.';
  }

  if (!Object.hasOwn(VIDEO_STYLES, videoType)) errors.video_type = '영상 종류를 골라 주세요.';

  if (input.refundPolicyAgreed !== true) errors.refundPolicyAgreed = '환불 정책을 확인하고 동의해 주세요.';
  if (input.termsAgreed !== true) errors.termsAgreed = '서비스 이용약관을 확인하고 동의해 주세요.';
  if (input.customWithdrawalAgreed !== true) {
    errors.customWithdrawalAgreed = '맞춤 제작물 청약철회 제한 안내를 확인하고 별도로 동의해 주세요.';
  }
  if (input.policyVersion !== POLICY_VERSION) errors.policyVersion = '페이지를 새로 열고 최신 정책을 확인해 주세요.';

  if (!lyrics) errors.lyrics = '가사 전체를 적어 주세요.';
  else if ([...lyrics].length > LIMITS.lyricsMax) errors.lyrics = `가사는 ${LIMITS.lyricsMax}자 이하로 적어 주세요.`;

  const audioError = checkFile(input.audio, {
    exts: AUDIO_EXT,
    mimes: AUDIO_MIME,
    max: LIMITS.audioMaxBytes,
    label: '음원',
    oversizeMessage: '음원 파일은 20MB 이하만 올릴 수 있어요.',
  });
  if (audioError) errors.audio = audioError;
  else if (input.audio && !AUDIO_EXT.has(extensionOf(input.audio.name))) {
    errors.audio = '음원은 mp3만 받을 수 있습니다.';
  }

  const coverError = checkFile(input.cover, {
    exts: COVER_EXT,
    mimes: COVER_MIME,
    max: LIMITS.coverMaxBytes,
    label: '커버',
  });
  if (coverError) errors.cover = coverError;

  if (Object.keys(errors).length) {
    const error = new Error('입력 내용을 확인해 주세요.');
    error.code = 'validation';
    error.status = 400;
    error.fields = errors;
    throw error;
  }

  const coverExt = extensionOf(input.cover.name);
  const priceBase = prices.priceKrw;
  const priceAddon = addonSquare ? prices.addonSquareKrw : 0;
  const priceTotal = priceBase + priceAddon;
  return {
    artistName,
    songTitle,
    email,
    videoType: 'full',
    videoTypeLabel: styleLabel(videoType, addonSquare),
    video_type: videoType,
    addon_square: addonSquare,
    price_base: priceBase,
    price_addon: priceAddon,
    price_total: priceTotal,
    lyrics,
    priceKrw: priceTotal,
    refundPolicyAgreed: true,
    termsAgreed: true,
    customWithdrawalAgreed: true,
    policyVersion: POLICY_VERSION,
    audio: {
      name: String(input.audio.name),
      mimeType: normalizeAudioMime(),
      size: Number(input.audio.size),
    },
    cover: {
      name: String(input.cover.name),
      mimeType: normalizeCoverMime(coverExt),
      size: Number(input.cover.size),
    },
  };
}
