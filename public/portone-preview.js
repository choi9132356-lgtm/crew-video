const pay = document.querySelector('#test-pay');
const verifyButton = document.querySelector('#test-verify');
const result = document.querySelector('#test-result');
const storageKey = 'crew-test-payment';
let payment;
let sdk;
let verified = false;

async function post(action, body = {}) {
  const response = await fetch(`/test-payment/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || '테스트 서버에 연결할 수 없어요.');
  return data;
}

async function verify() {
  pay.disabled = true;
  verifyButton.disabled = true;
  result.textContent = '결제 결과 확인 중…';
  try {
    await post('verify', { paymentId: payment.checkout.paymentId, proof: payment.proof });
    verified = true;
    sessionStorage.removeItem(storageKey);
    result.textContent = '테스트 카드 결제 완료. 서버에서 결제 금액과 테스트 채널을 확인했어요.';
    verifyButton.hidden = true;
  } catch (error) {
    result.textContent = error.message;
  } finally {
    verifyButton.disabled = false;
    pay.disabled = !sdk || verified;
  }
}

pay.addEventListener('click', async () => {
  pay.disabled = true;
  verifyButton.disabled = true;
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(payment));
    const response = await sdk.requestPayment({
      ...payment.checkout,
      redirectUrl: new URL('/test-payment', location.origin).href,
    });
    if (response?.code) {
      result.textContent = '결제창이 닫혔거나 테스트 결제에 실패했어요.';
      return;
    }
    await verify();
  } catch {
    result.textContent = '테스트 결제창을 열지 못했어요. 잠시 후 다시 시도해 주세요.';
  } finally {
    pay.disabled = verified;
    verifyButton.disabled = false;
    verifyButton.hidden = verified;
  }
});

verifyButton.addEventListener('click', verify);

try {
  const params = new URLSearchParams(location.search);
  const returnedId = params.get('paymentId');
  const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
  if (returnedId && returnedId !== saved?.checkout?.paymentId) {
    throw new Error('이 브라우저에서 시작한 테스트 결제를 찾을 수 없어요.');
  }
  payment = saved || await post('start');
  document.querySelector('#test-amount').textContent = `${payment.checkout.totalAmount.toLocaleString('ko-KR')}원`;
  if (saved) {
    verifyButton.hidden = false;
    history.replaceState(null, '', '/test-payment');
    await verify();
  }
  sdk = await import('https://cdn.portone.io/v2/browser-sdk.esm.js');
  pay.disabled = verified;
} catch (error) {
  result.textContent = error.message || '테스트 결제 설정을 확인해 주세요.';
}
