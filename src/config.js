const AUDIO_MAX_BYTES = 20 * 1024 * 1024;
const COVER_MAX_BYTES = 15 * 1024 * 1024;

export const LIMITS = {
  audioMaxBytes: AUDIO_MAX_BYTES,
  coverMaxBytes: COVER_MAX_BYTES,
  lyricsMax: 20000,
  artistMax: 40,
  titleMax: 60,
  emailMax: 120,
};

export const FOLDERS = {
  root: 'CREW DA ERA 가사영상',
  inbox: '주문접수',
  working: '제작중',
  done: '완성',
};

export const VIDEO_STYLES = {
  player: {
    label: '플레이어형',
    description: '커버와 CD, 재생 버튼, 가사가 함께 흘러가는 뮤직 플레이어 영상',
  },
  typography: {
    label: '타이포그래피형',
    description: '커버 위로 가사 글자가 움직이는 타이포그래피 영상',
  },
  equalizer: {
    label: '이퀄라이저형',
    description: '앨범 커버 아래 이퀄라이저가 음악에 맞춰 움직이고, 오른쪽에 가사가 흐르는 영상',
  },
};

function positiveInt(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) return fallback;
  return parsed;
}

export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const production = nodeEnv === 'production';
  const onRailway = Boolean(env.RAILWAY_ENVIRONMENT || env.RAILWAY_PROJECT_ID);
  let authMode = String(env.GOOGLE_AUTH_MODE || '').trim().toLowerCase();
  if (!authMode) authMode = production || onRailway ? '' : 'mock';

  const testPayment = {
    storeId: (env.PORTONE_TEST_STORE_ID || '').trim(),
    channelKey: (env.PORTONE_TEST_CHANNEL_KEY || '').trim(),
    apiSecret: (env.PORTONE_TEST_API_SECRET || '').trim(),
  };

  const bank = {
    bankName: (env.BANK_NAME || '').trim(),
    account: (env.BANK_ACCOUNT || '').trim(),
    holder: (env.BANK_HOLDER || '').trim(),
  };
  const live = {
    noticeUrl: env.PORTONE_WEBHOOK_SECRET?.trim() ? 'https://video.movieday.co.kr/api/portone/webhook' : undefined,
    storeId: (env.PORTONE_LIVE_STORE_ID || '').trim(),
    channelKey: (env.PORTONE_LIVE_CHANNEL_KEY || '').trim(),
    apiSecret: (env.PORTONE_LIVE_API_SECRET || '').trim(),
  };
  const livePayment = (production || onRailway) && ['oauth', 'service_account'].includes(authMode)
    && live.storeId.startsWith('store-') && live.channelKey.startsWith('channel-key-')
    && live.apiSecret ? live : null;

  const kiccReview = {
    storeId: (env.PORTONE_KICC_REVIEW_STORE_ID || '').trim(),
    channelKey: (env.PORTONE_KICC_REVIEW_CHANNEL_KEY || '').trim(),
  };

  return {
    nodeEnv,
    livePayment,
    bank,
    bankTransferEnabled: env.BANK_TRANSFER_ENABLED === 'true' && Object.values(bank).every(Boolean),
    kiccReview: !livePayment && env.PORTONE_KICC_REVIEW_ENABLED === 'true'
      && kiccReview.storeId.startsWith('store-') && kiccReview.channelKey.startsWith('channel-key-')
      ? kiccReview : null,
    production,
    onRailway,
    port: positiveInt(env.PORT, 3000),
    authMode,
    testPayment: !production && !onRailway && authMode === 'mock'
      && Object.values(testPayment).every(Boolean) ? testPayment : null,
    clientId: env.GOOGLE_CLIENT_ID || '',
    clientSecret: env.GOOGLE_CLIENT_SECRET || '',
    refreshToken: env.GOOGLE_REFRESH_TOKEN || '',
    serviceAccountJson: env.GOOGLE_SERVICE_ACCOUNT_JSON || '',
    rootFolderId: (env.DRIVE_ROOT_FOLDER_ID || '').trim(),
    sharedDriveId: (env.DRIVE_SHARED_DRIVE_ID || '').trim(),
    priceKrw: positiveInt(env.PRICE_KRW, 4000),
    addonSquareKrw: positiveInt(env.ADDON_SQUARE_KRW, 2000),
    allowedOrigins: String(env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
    publicBaseUrl: String(env.PUBLIC_BASE_URL || '').replace(/\/$/, ''),
    mockDir: env.MOCK_DRIVE_DIR || './data/mock-drive',
    rateLimit: positiveInt(env.ORDER_RATE_LIMIT, 8),
    portoneWebhookSecret: (env.PORTONE_WEBHOOK_SECRET || '').trim(),
    orderWebhookUrl: String(env.ORDER_WEBHOOK_URL || '').trim(),
    orderWebhookSecret: String(env.ORDER_WEBHOOK_SECRET || ''),
    orderSheetId: String(env.ORDER_SHEET_ID || '').trim(),
    promoOrderKey: String(env.PROMO_ORDER_KEY || ''),
  };
}

export function configProblem(config) {
  if (!config.authMode) {
    return 'GOOGLE_AUTH_MODE가 비어 있습니다. Railway에는 oauth를 넣으세요.';
  }
  if (!['mock', 'oauth', 'service_account'].includes(config.authMode)) {
    return 'GOOGLE_AUTH_MODE는 mock, oauth, service_account 중 하나여야 합니다.';
  }
  if (config.authMode === 'mock' && (config.production || config.onRailway)) {
    return 'mock 모드는 음원을 이 서버에 저장합니다. Railway에서는 oauth를 쓰세요.';
  }
  if (config.authMode === 'oauth') {
    if (!config.clientId || !config.clientSecret || !config.refreshToken) {
      return 'GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN이 필요합니다.';
    }
  }
  if (config.authMode === 'service_account') {
    if (!config.serviceAccountJson) return 'GOOGLE_SERVICE_ACCOUNT_JSON이 필요합니다.';
    if (!config.sharedDriveId) {
      return '서비스 계정은 개인 드라이브 용량이 없습니다. 공유 드라이브 ID(DRIVE_SHARED_DRIVE_ID)가 필요합니다.';
    }
    if (!config.rootFolderId) {
      return '서비스 계정은 공유 드라이브 안의 폴더 ID(DRIVE_ROOT_FOLDER_ID)가 필요합니다.';
    }
  }
  return null;
}

export function isAllowedOrigin(origin, config, hostHeader) {
  if (!origin || typeof origin !== 'string') return false;
  let url;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (config.publicBaseUrl && origin === config.publicBaseUrl) return true;
  if (config.allowedOrigins.includes(origin)) return true;
  const host = String(hostHeader || '').split(',')[0].trim();
  if (host && url.host === host) return true;
  const loopback = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (loopback && !config.production && !config.onRailway) return true;
  return false;
}

