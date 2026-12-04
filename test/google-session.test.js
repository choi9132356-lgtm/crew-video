import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { createGoogleDrive } from '../src/drive/google.js';

test('서버가 세션을 열 때 브라우저 Origin 을 구글로 넘긴다', async () => {
  const calls = [];
  const drive = createGoogleDrive({
    authMode: 'oauth',
    clientId: 'id',
    clientSecret: 'secret',
    refreshToken: 'refresh',
  }, {
    token: async () => ({ token: 'access-token', exp: Date.now() + 60_000 }),
    fetch: async (url, options) => {
      calls.push({ url: String(url), options });
      return new Response(null, {
        status: 200,
        headers: { location: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc' },
      });
    },
  });

  const location = await drive.createResumableSession({
    parentId: 'folder12345678',
    name: 'my song.mp3',
    mimeType: 'audio/mpeg',
    size: 32,
    origin: 'https://order.example.com',
  });

  assert.equal(location.includes('upload_id=abc'), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.headers.Origin, 'https://order.example.com');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer access-token');
  assert.equal(calls[0].options.headers['X-Upload-Content-Type'], 'audio/mpeg');
  assert.equal(calls[0].options.headers['X-Upload-Content-Length'], '32');
  const metadata = JSON.parse(calls[0].options.body);
  assert.equal(metadata.name, 'my song.mp3');
  assert.deepEqual(metadata.parents, ['folder12345678']);
});

test('서비스 계정 JWT로 액세스 토큰을 받는다', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  let assertion = '';
  const drive = createGoogleDrive({
    authMode: 'service_account',
    serviceAccountJson: JSON.stringify({
      client_email: 'orders@example.iam.gserviceaccount.com',
      private_key: pem,
    }),
    sharedDriveId: 'shared123',
    rootFolderId: 'root123',
  }, {
    fetch: async (url, options) => {
      const href = String(url);
      if (href.includes('oauth2.googleapis.com')) {
        assertion = new URLSearchParams(options.body).get('assertion');
        return Response.json({ access_token: 'sa-token', expires_in: 3600 });
      }
      return new Response(JSON.stringify({ files: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });

  await drive.listChildFolders('parent12345678', '20261204_');
  assert.equal(assertion.split('.').length, 3);
  const payload = JSON.parse(Buffer.from(assertion.split('.')[1], 'base64url').toString());
  assert.equal(payload.iss, 'orders@example.iam.gserviceaccount.com');
  assert.equal(payload.scope, 'https://www.googleapis.com/auth/drive');
});
