import { LIMITS, VIDEO_TYPES, priceFor } from './config.js';
import { extensionOf } from './names.js';

const AUDIO_EXT = new Set(['.mp3', '.wav']);
const COVER_EXT = new Set(['.jpg', '.jpeg', '.png']);
const AUDIO_MIME = new Set([
  '',
  'application/octet-stream',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/vnd.wave',
  'audio/x-pn-wav',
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

export function normalizeAudioMime(ext) {
  return ext === '.wav' ? 'audio/wav' : 'audio/mpeg';
}

export function normalizeCoverMime(ext) {
  return ext === '.png' ? 'image/png' : 'image/jpeg';
}

function checkFile(file, { exts, mimes, max, label }) {
  if (!file || typeof file !== 'object') return `${label} 파일을 올려 주세요.`;
  const name = String(file.name || '');
  const ext = extensionOf(name);
  const mime = String(file.mimeType || '').toLowerCase();
  const size = Number(file.size);
  if (!exts.has(ext)) return `${label} 형식을 확인해 주세요.`;
  if (!mimes.has(mime)) return `${label} 형식을 확인해 주세요.`;
  if (!Number.isFinite(size) || size < 1) return `${label} 파일이 비어 있습니다.`;
  if (size > max) {
    const mb = Math.round(max / (1024 * 1024));
    return `${label}은 ${mb}MB 이하만 받을 수 있습니다.`;
  }
  return null;
}

export function validateOrder(input, unitPrice) {
  const errors = {};
  const artistName = clean(input.artistName);
  const songTitle = clean(input.songTitle);
  const email = clean(input.email);
  const videoType = clean(input.videoType);
  const notes = clean(input.notes);
  const lyrics = clean(input.lyrics);

  if (!artistName) errors.artistName = '활동명을 적어 주세요.';
  else if ([...artistName].length > LIMITS.artistMax) errors.artistName = `활동명은 ${LIMITS.artistMax}자 이하로 적어 주세요.`;

  if (!songTitle) errors.songTitle = '곡 제목을 적어 주세요.';
  else if ([...songTitle].length > LIMITS.titleMax) errors.songTitle = `곡 제목은 ${LIMITS.titleMax}자 이하로 적어 주세요.`;

  if (!VIDEO_TYPES[videoType]) errors.videoType = '영상 종류를 골라 주세요.';

  if (!email) errors.email = '이메일을 적어 주세요.';
  else if (email.length > LIMITS.emailMax || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = '이메일 형식을 확인해 주세요.';
  }

  if (!lyrics) errors.lyrics = '가사 전체를 적어 주세요.';
  else if ([...lyrics].length > LIMITS.lyricsMax) errors.lyrics = `가사는 ${LIMITS.lyricsMax}자 이하로 적어 주세요.`;

  if ([...notes].length > LIMITS.notesMax) errors.notes = `메모는 ${LIMITS.notesMax}자 이하로 적어 주세요.`;

  const audioError = checkFile(input.audio, {
    exts: AUDIO_EXT,
    mimes: AUDIO_MIME,
    max: LIMITS.audioMaxBytes,
    label: '음원',
  });
  if (audioError) errors.audio = audioError;
  else if (input.audio && !AUDIO_EXT.has(extensionOf(input.audio.name))) {
    errors.audio = '음원은 mp3 또는 wav만 받을 수 있습니다.';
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

  const audioExt = extensionOf(input.audio.name);
  const coverExt = extensionOf(input.cover.name);
  return {
    artistName,
    songTitle,
    email,
    videoType,
    videoTypeLabel: VIDEO_TYPES[videoType].label,
    notes,
    lyrics,
    priceKrw: priceFor(videoType, unitPrice),
    audio: {
      name: String(input.audio.name),
      mimeType: normalizeAudioMime(audioExt),
      size: Number(input.audio.size),
    },
    cover: {
      name: String(input.cover.name),
      mimeType: normalizeCoverMime(coverExt),
      size: Number(input.cover.size),
    },
  };
}
