import assert from 'node:assert/strict';
import test from 'node:test';

const origin = 'https://order.example.com';

test('드라이브 업로드 주소는 브라우저 사전 요청에 이 사이트의 Origin 을 돌려준다', async () => {
  const response = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type,x-upload-content-type,x-upload-content-length',
    },
  });
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  assert.match(response.headers.get('access-control-allow-headers') || '', /content-type/i);
  assert.match(response.headers.get('access-control-allow-methods') || '', /POST/);
  assert.match(response.headers.get('access-control-allow-methods') || '', /PUT/);
});
