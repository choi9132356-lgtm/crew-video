import http from 'node:http';
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PORT = 53682;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;
const SCOPE = 'https://www.googleapis.com/auth/drive.file';

function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

loadEnv(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env'));

const clientId = process.env.GOOGLE_CLIENT_ID || '';
const clientSecret = process.env.GOOGLE_CLIENT_SECRET || '';
if (!clientId || !clientSecret) {
  console.error('GOOGLE_CLIENT_ID 와 GOOGLE_CLIENT_SECRET 을 .env 에 넣은 뒤 다시 실행하세요.');
  process.exit(1);
}

const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
authUrl.searchParams.set('client_id', clientId);
authUrl.searchParams.set('redirect_uri', REDIRECT);
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('scope', SCOPE);
authUrl.searchParams.set('access_type', 'offline');
authUrl.searchParams.set('prompt', 'consent');

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, REDIRECT);
  if (url.pathname !== '/callback') {
    res.writeHead(404);
    res.end('not found');
    return;
  }
  const error = url.searchParams.get('error');
  const code = url.searchParams.get('code');
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  if (!code) {
    res.end('<p>허용이 취소됐습니다. 터미널을 확인하세요.</p>');
    console.error('구글 로그인이 취소됐습니다.', error || '');
    server.close();
    process.exit(1);
  }
  res.end('<p>됐습니다. 이 창은 닫고 터미널에 나온 토큰을 Railway에 넣으세요.</p>');
  let exitCode = 0;
  try {
    const body = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: REDIRECT,
      grant_type: 'authorization_code',
    });
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const json = await response.json();
    if (!response.ok || !json.refresh_token) {
      console.error('토큰을 받지 못했습니다.', JSON.stringify(json));
      console.error('https://myaccount.google.com/permissions 에서 이 앱 권한을 지운 뒤 다시 실행하세요.');
      exitCode = 1;
    } else {
      console.log('\n아래 한 줄을 Railway 변수 GOOGLE_REFRESH_TOKEN 에 넣으세요.');
      console.log('이 값은 비밀번호입니다. 채팅, 깃허브, .env 커밋에 올리지 마세요.\n');
      console.log(json.refresh_token);
      console.log('');
    }
  } catch (err) {
    console.error(err);
    exitCode = 1;
  } finally {
    server.close();
    process.exit(exitCode);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('브라우저에서 아래 주소를 열고, 주문 파일을 보관할 구글 계정으로 허용하세요.\n');
  console.log(authUrl.toString());
  console.log('\n이 창은 허용이 끝날 때까지 켜 두세요.');
});
