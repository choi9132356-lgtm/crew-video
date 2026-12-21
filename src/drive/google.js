import crypto from 'node:crypto';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

export function parseServiceAccount(raw) {
  const trimmed = String(raw || '').trim();
  const text = trimmed.startsWith('{') ? trimmed : Buffer.from(trimmed, 'base64').toString('utf8');
  const json = JSON.parse(text);
  if (!json.client_email || !json.private_key) {
    throw new Error('서비스 계정 JSON에 client_email 또는 private_key가 없습니다.');
  }
  if (typeof json.private_key === 'string' && json.private_key.includes('\\n')) {
    json.private_key = json.private_key.replace(/\\n/g, '\n');
  }
  return json;
}

function signServiceAccountJwt(serviceAccount) {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const claim = base64url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: DRIVE_SCOPE,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = `${header}.${claim}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(serviceAccount.private_key).toString('base64url');
  return `${unsigned}.${signature}`;
}

function driveFailure(status, detail) {
  const text = String(detail || '').slice(0, 800);
  console.error(`Drive API ${status}: ${text}`);
  let message = '구글 드라이브에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.';
  if (text.includes('storageQuotaExceeded')) {
    message = '구글 드라이브 용량이 없습니다. 서비스 계정은 개인 드라이브에 파일을 저장할 수 없어요. 계정 OAuth 또는 공유 드라이브를 쓰세요.';
  } else if (status === 404 || text.includes('notFound')) {
    message = '드라이브 폴더를 찾지 못했습니다. DRIVE_ROOT_FOLDER_ID를 비우면 앱이 폴더를 직접 만듭니다. 손으로 만든 폴더는 drive.file 권한으로 열 수 없습니다.';
  } else if (status === 401 || status === 403) {
    message = '구글 로그인 권한이 없거나 만료됐습니다. 새로고침 토큰과 Drive API 사용 설정을 확인해 주세요.';
  }
  const error = new Error(message);
  error.code = 'drive';
  error.status = 502;
  error.detail = text;
  return error;
}

function escapeQuery(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function readError(response) {
  const detail = await response.text();
  throw driveFailure(response.status, detail);
}

export function createGoogleDrive(config, deps = {}) {
  const fetchImpl = deps.fetch || globalThis.fetch;
  const serviceAccount = config.authMode === 'service_account'
    ? parseServiceAccount(config.serviceAccountJson)
    : null;
  let cached = null;
  let pending = null;
  async function requestToken() {
    if (deps.token) return deps.token();
    if (config.authMode === 'service_account') {
      const assertion = signServiceAccountJwt(serviceAccount);
      const body = new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      });
      const response = await fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw driveFailure(response.status, JSON.stringify(json));
      return { token: json.access_token, exp: Date.now() + Math.max(30, json.expires_in - 60) * 1000 };
    }
    const body = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
      grant_type: 'refresh_token',
    });
    const response = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw driveFailure(response.status, JSON.stringify(json));
    return { token: json.access_token, exp: Date.now() + Math.max(30, json.expires_in - 60) * 1000 };
  }

  async function accessToken() {
    if (cached && cached.exp > Date.now() + 15_000) return cached.token;
    if (!pending) {
      pending = requestToken()
        .then((next) => {
          cached = next;
          return next.token;
        })
        .finally(() => {
          pending = null;
        });
    }
    return pending;
  }

  function withDriveParams(url) {
    url.searchParams.set('supportsAllDrives', 'true');
    url.searchParams.set('includeItemsFromAllDrives', 'true');
    if (config.sharedDriveId) {
      url.searchParams.set('corpora', 'drive');
      url.searchParams.set('driveId', config.sharedDriveId);
    }
    return url;
  }

  async function listAll(query) {
    const token = await accessToken();
    const files = [];
    let pageToken = '';
    do {
      const url = withDriveParams(new URL('https://www.googleapis.com/drive/v3/files'));
      url.searchParams.set('q', query);
      url.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType,createdTime,size)');
      url.searchParams.set('pageSize', '200');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) await readError(response);
      const body = await response.json();
      files.push(...(body.files || []));
      pageToken = body.nextPageToken || '';
    } while (pageToken);
    return files;
  }

  async function createFolder(parentId, name) {
    const token = await accessToken();
    const metadata = {
      name,
      mimeType: 'application/vnd.google-apps.folder',
    };
    if (parentId) metadata.parents = [parentId];
    const url = new URL('https://www.googleapis.com/drive/v3/files');
    url.searchParams.set('supportsAllDrives', 'true');
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(metadata),
    });
    if (!response.ok) await readError(response);
    return response.json();
  }

  async function findFolders(parentId, name) {
    const clauses = [
      `name = '${escapeQuery(name)}'`,
      "mimeType = 'application/vnd.google-apps.folder'",
      'trashed = false',
    ];
    if (parentId) clauses.push(`'${escapeQuery(parentId)}' in parents`);
    const files = await listAll(clauses.join(' and '));
    return files.sort((a, b) => String(a.createdTime || '').localeCompare(String(b.createdTime || '')));
  }

  async function ensureChild(parentId, name) {
    const found = await findFolders(parentId, name);
    if (found.length > 1) {
      console.error(`같은 이름의 폴더가 ${found.length}개입니다. 가장 오래된 폴더를 씁니다: ${name}`);
    }
    if (found.length) return found[0].id;
    const created = await createFolder(parentId, name);
    return created.id;
  }

  let layout = null;

  return {
    async ensureLayout(rootName, inboxName, workingName, doneName) {
      if (layout) return layout;
      let rootId = config.rootFolderId;
      if (!rootId) {
        const existing = await findFolders(null, rootName);
        if (existing.length > 1) {
          console.error(`루트 폴더가 ${existing.length}개입니다. 가장 오래된 것을 씁니다.`);
        }
        if (existing.length) {
          rootId = existing[0].id;
        } else {
          const created = await createFolder(null, rootName);
          rootId = created.id;
          console.log(`드라이브 루트 폴더를 만들었습니다. Railway 변수 DRIVE_ROOT_FOLDER_ID=${rootId}`);
        }
      }
      const inboxId = await ensureChild(rootId, inboxName);
      const workingId = await ensureChild(rootId, workingName);
      const doneId = await ensureChild(rootId, doneName);
      layout = { rootId, inboxId, workingId, doneId };
      console.log(`드라이브 준비 완료. root=${rootId} 주문접수=${inboxId} 제작중=${workingId} 완성=${doneId}`);
      return layout;
    },
    async listChildFolders(parentId, namePrefix) {
      const query = [
        `'${escapeQuery(parentId)}' in parents`,
        "mimeType = 'application/vnd.google-apps.folder'",
        'trashed = false',
        `name contains '${escapeQuery(namePrefix)}'`,
      ].join(' and ');
      const files = await listAll(query);
      return files.filter((file) => String(file.name || '').startsWith(namePrefix));
    },
    createFolder,
    async deleteFile(id) {
      const token = await accessToken();
      const url = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`);
      url.searchParams.set('supportsAllDrives', 'true');
      const response = await fetchImpl(url, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok && response.status !== 404) await readError(response);
    },
    async uploadText(parentId, name, mimeType, text) {
      const token = await accessToken();
      const boundary = `cde_${crypto.randomBytes(12).toString('hex')}`;
      const meta = JSON.stringify({ name, mimeType, parents: [parentId] });
      const body = [
        `--${boundary}`,
        'Content-Type: application/json; charset=UTF-8',
        '',
        meta,
        `--${boundary}`,
        `Content-Type: ${mimeType}; charset=UTF-8`,
        '',
        text,
        `--${boundary}--`,
        '',
      ].join('\r\n');
      const url = new URL('https://www.googleapis.com/upload/drive/v3/files');
      url.searchParams.set('uploadType', 'multipart');
      url.searchParams.set('supportsAllDrives', 'true');
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      });
      if (!response.ok) await readError(response);
      return response.json();
    },
    async updateText(fileId, mimeType, text, appProperties) {
      const token = await accessToken();
      const boundary = `cde_${crypto.randomBytes(12).toString('hex')}`;
      const body = [
        `--${boundary}`,
        'Content-Type: application/json; charset=UTF-8',
        '',
        JSON.stringify({ mimeType, appProperties }),
        `--${boundary}`,
        `Content-Type: ${mimeType}; charset=UTF-8`,
        '',
        text,
        `--${boundary}--`,
        '',
      ].join('\r\n');
      const url = new URL(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}`);
      url.searchParams.set('uploadType', 'multipart');
      url.searchParams.set('supportsAllDrives', 'true');
      const response = await fetchImpl(url, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      });
      if (!response.ok) await readError(response);
      return response.json();
    },
    async notificationFiles(key, value) {
      const property = "appProperties has { key='" + escapeQuery(key) + "' and value='" + escapeQuery(value) + "' }";
      return listAll("trashed = false and name = 'order.json' and " + property);
    },
    async readText(fileId) {
      const token = await accessToken();
      const url = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`);
      url.searchParams.set('alt', 'media');
      url.searchParams.set('supportsAllDrives', 'true');
      const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) await readError(response);
      return response.text();
    },
    async listChildren(parentId) {
      const query = `'${escapeQuery(parentId)}' in parents and trashed = false`;
      return listAll(query);
    },
    async createResumableSession({ parentId, name, mimeType, size, origin }) {
      const token = await accessToken();
      const url = new URL('https://www.googleapis.com/upload/drive/v3/files');
      url.searchParams.set('uploadType', 'resumable');
      url.searchParams.set('supportsAllDrives', 'true');
      // The upload server locks Access-Control-Allow-Origin to the Origin of
      // this first request. The browser PUTs the file, so this must be the
      // page origin. A session opened without it fails the browser preflight.
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Origin: origin,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': mimeType,
          'X-Upload-Content-Length': String(size),
        },
        body: JSON.stringify({ name, mimeType, parents: [parentId] }),
      });
      if (!response.ok) await readError(response);
      const location = response.headers.get('location');
      if (!location) {
        const error = new Error('업로드 세션 주소를 받지 못했습니다.');
        error.code = 'drive';
        error.status = 502;
        throw error;
      }
      return location;
    },
    getAccessToken: accessToken,
  };
}
