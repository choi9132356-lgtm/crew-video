const origin = process.argv[2] || 'https://order.example.com';

async function probe(label, url, method, headers) {
  const response = await fetch(url, { method, headers });
  console.log(`\n${label}`);
  console.log(`  ${method} ${response.status}`);
  console.log(`  access-control-allow-origin: ${response.headers.get('access-control-allow-origin') || '(없음)'}`);
  console.log(`  access-control-allow-methods: ${response.headers.get('access-control-allow-methods') || '(없음)'}`);
  console.log(`  access-control-allow-headers: ${response.headers.get('access-control-allow-headers') || '(없음)'}`);
}

const initiate = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable';
const fakeSession = `${initiate}&upload_id=invalid`;
await probe('세션을 여는 주소 (브라우저 사전 요청)', initiate, 'OPTIONS', {
  Origin: origin,
  'Access-Control-Request-Method': 'POST',
  'Access-Control-Request-Headers': 'authorization,content-type,x-upload-content-type,x-upload-content-length',
});
await probe('없는 세션 주소의 사전 요청 (세션이 없으면 CORS 헤더가 없을 수 있음)', fakeSession, 'OPTIONS', {
  Origin: origin,
  'Access-Control-Request-Method': 'PUT',
  'Access-Control-Request-Headers': 'content-type,content-range',
});
console.log('\n실제 업로드는 서버가 세션을 만들 때 Origin 을 이 사이트 주소로 넣어야 브라우저 PUT 이 통과합니다.');
