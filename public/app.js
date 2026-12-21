const CHUNK = 8 * 1024 * 1024;
const AUDIO_MAX = 20 * 1024 * 1024;
const COVER_MAX = 15 * 1024 * 1024;

const form = document.querySelector('#form');
const loading = document.querySelector('#loading');
const closed = document.querySelector('#closed');
const setup = document.querySelector('#setup');
const success = document.querySelector('#success');
const alertBox = document.querySelector('#form-alert');
const mockBanner = document.querySelector('#mock-banner');
const cardPanel = document.querySelector('#card-payment');
const cardStatus = document.querySelector('#card-status');
const payCard = document.querySelector('#pay-card');
const verifyCard = document.querySelector('#verify-card');
const cardStorageKey = 'crew-card-order';
let cardSdk;
let livePayment = false;
let checkout;

for (const sample of document.querySelectorAll('[data-youtube-id]')) {
  const player = sample.querySelector('.video-sample-player');
  sample.addEventListener('toggle', () => {
    if (!sample.open) {
      player.replaceChildren();
      return;
    }
    const iframe = document.createElement('iframe');
    iframe.src = `https://www.youtube-nocookie.com/embed/${sample.dataset.youtubeId}`;
    iframe.title = sample.querySelector('summary').textContent.trim();
    iframe.allowFullscreen = true;
    player.replaceChildren(iframe);
  });
}

const promoKey = new URLSearchParams(location.search).get('promo') || '';
let unitPrice = 4000;
let addonPrice = 2000;
let pending = null;

function won(amount) {
  return `${new Intl.NumberFormat('ko-KR').format(amount)}원`;
}

function bytes(size) {
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))}KB`;
  return `${(size / (1024 * 1024)).toFixed(1)}MB`;
}

function show(view) {
  loading.hidden = view !== 'loading';
  closed.hidden = view !== 'closed';
  setup.hidden = view !== 'setup';
  form.hidden = view !== 'form';
  success.hidden = view !== 'success';
  cardPanel.hidden = view !== 'card';
}

function fieldBox(name) {
  return form.querySelector(`[data-field="${name}"]`);
}

function setFieldError(name, message) {
  const box = fieldBox(name);
  if (!box) return;
  box.classList.toggle('invalid', Boolean(message));
  const slot = box.querySelector('.error');
  if (slot) slot.textContent = message || '';
}

function clearErrors() {
  alertBox.hidden = true;
  alertBox.textContent = '';
  for (const box of form.querySelectorAll('[data-field]')) {
    box.classList.remove('invalid');
    const slot = box.querySelector('.error');
    if (slot) slot.textContent = '';
  }
}

function currentTotal() {
  const addon = document.querySelector('#addon_square')?.checked;
  return unitPrice + (addon ? addonPrice : 0);
}

function applyPrices() {
  for (const node of document.querySelectorAll('[data-price]')) node.textContent = won(unitPrice);
  for (const node of document.querySelectorAll('[data-addon]')) node.textContent = `+${won(addonPrice)}`;
  const total = document.querySelector('#price-total');
  if (total) total.textContent = won(currentTotal());
}

document.querySelector('#addon_square').addEventListener('change', applyPrices);

async function looksLike(file, kind) {
  const buf = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (kind === 'audio') {
    const id3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33;
    const mp3 = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    return id3 || mp3;
  }
  const jpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const png = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  return jpg || png;
}

function extOf(name) {
  const base = String(name || '').split(/[/\\]/).pop() || '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).toLowerCase() : '';
}

function bindFile(input, kind) {
  const drop = input.closest('.drop');
  const copy = drop.querySelector('small');
  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    drop.classList.toggle('has-file', Boolean(file));
    copy.textContent = file ? `${file.name} · ${bytes(file.size)}` : (kind === 'audio' ? 'mp3' : 'jpg, png · 최대 15MB');
    setFieldError(kind === 'audio' ? 'audio' : 'cover', '');
    const meter = fieldBox(kind === 'audio' ? 'audio' : 'cover').querySelector('.meter');
    meter.hidden = true;
    meter.querySelector('div').style.width = '0%';
    fieldBox(kind === 'audio' ? 'audio' : 'cover').querySelector('.meter-label').textContent = '';
  });
}

bindFile(form.audio, 'audio');
bindFile(form.cover, 'cover');

for (const input of form.querySelectorAll('input, textarea')) {
  input.addEventListener('input', () => {
    const box = input.closest('[data-field]');
    if (!box) return;
    setFieldError(box.dataset.field, '');
  });
}

async function validateFiles() {
  const errors = {};
  const audio = form.audio.files[0];
  const cover = form.cover.files[0];
  if (!audio) errors.audio = '보컬이 들어간 음원을 올려 주세요.';
  else if (extOf(audio.name) !== '.mp3') errors.audio = '음원은 mp3만 받을 수 있습니다. MR만 있는 파일도 받을 수 없습니다.';
  else if (audio.size > AUDIO_MAX) errors.audio = '음원 파일은 20MB 이하만 올릴 수 있어요.';
  else if (!(await looksLike(audio, 'audio'))) errors.audio = '이 파일은 mp3가 아닌 것 같습니다.';

  if (!cover) errors.cover = '커버 이미지를 올려 주세요.';
  else if (!['.jpg', '.jpeg', '.png'].includes(extOf(cover.name))) errors.cover = '커버는 jpg 또는 png만 받을 수 있습니다.';
  else if (cover.size > COVER_MAX) errors.cover = '커버는 15MB 이하만 받을 수 있습니다.';
  else if (!(await looksLike(cover, 'cover'))) errors.cover = '이 파일은 jpg나 png가 아닌 것 같습니다.';
  return errors;
}

function putChunk(url, blob, mimeType, start, end, total, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', mimeType);
    xhr.setRequestHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded);
    };
    xhr.onload = () => resolve(xhr.status);
    xhr.onerror = () => reject(Object.assign(new Error('network'), { network: true }));
    xhr.send(blob);
  });
}

async function uploadToSession(url, file, mimeType, onProgress) {
  let offset = 0;
  while (offset < file.size) {
    const end = Math.min(offset + CHUNK, file.size) - 1;
    let status = 0;
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        status = await putChunk(url, file.slice(offset, end + 1), mimeType, offset, end, file.size, (loaded) => {
          onProgress((offset + loaded) / file.size);
        });
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
      }
    }
    if (lastError) throw lastError;
    if (status === 200 || status === 201) {
      onProgress(1);
      return;
    }
    if (status !== 308) {
      throw Object.assign(new Error(`upload ${status}`), { status });
    }
    offset = end + 1;
    onProgress(Math.min(1, offset / file.size));
  }
}

function setProgress(name, ratio, label) {
  const box = fieldBox(name);
  const meter = box.querySelector('.meter');
  const text = box.querySelector('.meter-label');
  meter.hidden = false;
  const percent = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
  meter.querySelector('div').style.width = `${percent}%`;
  meter.setAttribute('aria-valuenow', String(percent));
  text.textContent = label;
}

async function abortPending() {
  if (!pending || pending.done) return;
  const body = JSON.stringify({ orderId: pending.orderId, folderId: pending.folderId });
  try {
    await fetch('/api/orders/abort', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive: true,
    });
  } catch {
    // The slot is freed when the folder is deleted. A failed abort still leaves the form usable.
  }
  pending = null;
}

window.addEventListener('pagehide', () => {
  if (!pending || pending.done || pending.readyForCard) return;
  fetch('/api/orders/abort', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ orderId: pending.orderId, folderId: pending.folderId }),
    keepalive: true,
  });
});

async function refreshRemaining() {
  try {
    const status = await (await fetch('/api/status')).json();
    const remaining = document.querySelector('[data-remaining]');
    if (!remaining || !status.configured) return;
    remaining.textContent = status.open ? `오늘 ${status.remaining}팀 남음` : '오늘 마감';
  } catch {
    // The receipt is already on screen. The count refreshes on the next visit.
  }
}

function showSuccess(receipt) {
  const card = receipt.paymentMethod === 'card';
  document.querySelector('#s-title').textContent = card ? (livePayment ? '카드 결제를 확인했어요' : '테스트 카드 결제를 확인했어요') : '입금되면 작업을 시작해요';
  document.querySelector('#s-description').textContent = card
    ? (livePayment ? '주문 접수가 완료되었습니다. 완성한 영상은 이메일로 보내드려요.' : '테스트 주문 접수를 완료했습니다.')
    : '입금이 확인되면 작업을 시작하고, 보통 약 2시간 안에 끝납니다.';
  for (const details of success.querySelectorAll('[data-bank-details]')) details.hidden = card;
  document.querySelector('#s-id').textContent = receipt.orderId;
  document.querySelector('#s-song').textContent = `${receipt.artistName} — ${receipt.songTitle}`;
  document.querySelector('#s-video').textContent = receipt.videoTypeLabel;
  document.querySelector('#s-price').textContent = won(receipt.price_total ?? receipt.priceKrw);
  const breakdown = document.querySelector('#s-breakdown');
  if (breakdown) {
    const base = won(receipt.price_base ?? receipt.priceKrw);
    breakdown.textContent = receipt.addon_square
      ? `16:9 풀버전 ${base} + 1:1 정사각형 ${won(receipt.price_addon || 0)}`
      : `16:9 풀버전 ${base}`;
  }
  const bank = receipt.bank || {};
  const hasAccount = Boolean(bank.account);
  document.querySelector('#s-bank').textContent = bank.bankName || '계좌 확인 필요';
  document.querySelector('#s-account').textContent = hasAccount ? bank.account : '운영자에게 문의해 주세요';
  document.querySelector('#s-holder').textContent = bank.holder || '';
  document.querySelector('#copy').hidden = !hasAccount;
  document.querySelector('#s-memo').textContent = hasAccount
    ? `입금 메모에 주문번호 ${receipt.orderId} 를 적어 주세요.`
    : '계좌가 아직 설정되지 않았습니다. 인스타그램으로 문의해 주세요.';
  show('success');
  refreshRemaining();
  success.scrollIntoView({ block: 'start' });
}

document.querySelector('#copy').addEventListener('click', async () => {
  const account = document.querySelector('#s-account').textContent;
  try {
    await navigator.clipboard.writeText(account);
    document.querySelector('#copy').textContent = '복사됨';
  } catch {
    document.querySelector('#copy').textContent = account;
  }
});

async function loadStatus() {
  show('loading');
  try {
    const response = await fetch('/api/status');
    const status = await response.json();
    unitPrice = status.priceKrw || unitPrice;
    addonPrice = Number.isFinite(status.addonSquareKrw) ? status.addonSquareKrw : addonPrice;
    applyPrices();
    if (status.kiccReview && !promoKey) initializeKiccReview(status.kiccReview);
    const capNode = document.querySelector('[data-cap]');
    if (capNode) capNode.textContent = String(status.cap);
    const remaining = document.querySelector('[data-remaining]');
    mockBanner.hidden = !status.mock;
    document.querySelector('#test-payment-link').hidden = !status.testPayment;
    livePayment = Boolean(status.livePayment);
    if (livePayment && !promoKey) {
      document.querySelector('#payment-options [value="card"] + span').textContent = '신용·체크카드';
      cardPanel.querySelector('h2').textContent = '카드 결제';
      cardPanel.querySelector('p').textContent = '결제 승인 후 주문이 접수됩니다. 결제창에서 금액을 확인해 주세요.';
      document.querySelector('.banner').textContent = '카드 결제 · 계좌이체 가능';
    }
    document.querySelector('#payment-options').hidden = Boolean(promoKey) || !(livePayment || status.testPayment);
    if (livePayment || status.testPayment) {
      const saved = sessionStorage.getItem(cardStorageKey);
      if (saved) {
        pending = JSON.parse(saved);
        show('card');
        await refreshCardOrder();
        return;
      }
    }
    if (!status.configured) {
      document.querySelector('#setup-copy').textContent = status.message || '잠시 후 다시 열어 주세요.';
      show('setup');
      return;
    }
    if (!status.open) {
      document.querySelector('#closed-copy').textContent = status.cap > 0
        ? `하루 ${status.cap}팀까지 받습니다. 한국시간으로 날짜가 바뀌면 다시 열립니다.`
        : '지금은 주문을 받지 않습니다.';
      if (remaining) remaining.textContent = '오늘 마감';
      show('closed');
      return;
    }
    if (remaining) remaining.textContent = `오늘 ${status.remaining}팀 남음`;
    show('form');
  } catch {
    document.querySelector('#setup-copy').textContent = '연결을 확인한 뒤 새로고침해 주세요.';
    show('setup');
  }
}

async function initializeKiccReview(channel) {
  const panel = document.querySelector('#kicc-review');
  const button = document.querySelector('#kicc-review-open');
  const message = document.querySelector('#kicc-review-status');
  panel.hidden = false;
  try {
    const sdk = await import('https://cdn.portone.io/v2/browser-sdk.esm.js');
    button.disabled = false;
    button.addEventListener('click', async () => {
      button.disabled = true;
      message.textContent = '';
      const style = form.querySelector('[name="video_type"]:checked')?.closest('label').querySelector('b').textContent
        || '플레이어형';
      try {
        const response = await sdk.requestPayment({
          storeId: channel.storeId,
          channelKey: channel.channelKey,
          paymentId: crypto.randomUUID(),
          orderName: `크루다에라 ${style}`,
          totalAmount: unitPrice + (form.addon_square.checked ? addonPrice : 0),
          currency: 'KRW',
          payMethod: 'CARD',
          redirectUrl: new URL('/', location.origin).href,
        });
        if (response?.code) message.textContent = '심사용 결제창이 닫혔거나 요청을 완료하지 못했어요.';
      } catch {
        message.textContent = '이지페이 결제창을 열지 못했어요. 잠시 후 다시 시도해 주세요.';
      } finally {
        button.disabled = false;
      }
    });
  } catch {
    message.textContent = '결제 모듈을 불러오지 못했어요. 페이지를 새로고침해 주세요.';
  }
}

async function completeOrder() {
  const done = await fetch('/api/orders/complete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ orderId: pending.orderId, folderId: pending.folderId }),
  });
  const receipt = await done.json().catch(() => ({}));
  if (!done.ok) {
    const error = new Error(receipt.message || '파일은 올라갔지만 접수를 마치지 못했어요. 다시 시도해 주세요.');
    error.status = done.status;
    throw error;
  }
  return receipt;
}

function finishReceipt(receipt) {
  pending.done = true;
  if (pending.readyForCard) sessionStorage.removeItem(cardStorageKey);
  showSuccess(receipt);
}

async function refreshCardOrder(autoOpen = false) {
  payCard.hidden = true;
  verifyCard.hidden = true;
  checkout = null;
  payCard.disabled = true;
  verifyCard.disabled = true;
  cardStatus.textContent = '주문과 결제 상태를 확인하는 중…';
  try {
    const result = await completeOrder();
    if (!result.checkout) {
      finishReceipt(result);
      return;
    }
    checkout = result.checkout;
    document.querySelector('#card-amount').textContent = won(checkout.totalAmount);
    cardSdk ||= await import('https://cdn.portone.io/v2/browser-sdk.esm.js');
    if (autoOpen) {
      await openCardWindow();
      return;
    }
    payCard.hidden = false;
    payCard.disabled = false;
    cardStatus.textContent = '결제창이 열리지 않았거나 닫혔다면 결제창 열기 버튼으로 다시 열어 주세요.';
  } catch (error) {
    cardStatus.textContent = error.status === 404
      ? '저장된 주문을 찾지 못했어요. 페이지를 새로고침해 새 주문을 시작해 주세요.'
      : error.message;
    if (error.status === 404) sessionStorage.removeItem(cardStorageKey);
  } finally {
    verifyCard.hidden = false;
    verifyCard.disabled = false;
  }
}

async function openCardWindow() {
  if (!checkout || !cardSdk) return;
  payCard.hidden = true;
  verifyCard.hidden = true;
  cardStatus.textContent = '카드 결제창을 여는 중…';
  payCard.disabled = true;
  verifyCard.disabled = true;
  try {
    const result = await cardSdk.requestPayment({ ...checkout, redirectUrl: new URL('/', location.origin).href });
    if (result?.code) {
      await refreshCardOrder();
      if (checkout) cardStatus.textContent = '결제가 완료되지 않았습니다. 승인 내역을 확인한 뒤 다시 시도해 주세요.';
      return;
    }
  } catch {
    // Confirm the persisted payment ID even when the browser SDK errors or closes.
  }
  await refreshCardOrder();
}
payCard.addEventListener('click', openCardWindow);
verifyCard.addEventListener('click', () => refreshCardOrder());

async function finishOrder(submit) {
  if (pending.paymentMethod === 'card') {
    pending.readyForCard = true;
    show('card');
    try {
      sessionStorage.setItem(cardStorageKey, JSON.stringify(pending));
    } catch {
      cardStatus.textContent = '브라우저 저장소에 접근할 수 없어 카드 결제를 시작할 수 없어요.';
      verifyCard.disabled = true;
      return false;
    }
    await refreshCardOrder(true);
    return true;
  }
  try {
    finishReceipt(await completeOrder());
    return true;
  } catch (error) {
    alertBox.hidden = false;
    alertBox.textContent = error.message;
    submit.textContent = '접수 다시 시도';
    return false;
  }
}

form.addEventListener('change', (event) => {
  if (event.target.name === 'paymentMethod') {
    form.querySelector('.submit').textContent = form.paymentMethod.value === 'card'
      ? '파일 업로드 후 카드 결제하기' : '주문하기';
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearErrors();
  const submit = form.querySelector('.submit');
  submit.disabled = true;
  const previousLabel = submit.textContent;
  let keepLabel = false;
  try {
    if (pending && !pending.done) {
      submit.textContent = '접수 마치는 중';
      keepLabel = !(await finishOrder(submit));
      return;
    }
    const fileErrors = await validateFiles();
    if (!form.artistName.value.trim()) fileErrors.artistName = '아티스트명을 적어 주세요.';
    if (!form.songTitle.value.trim()) fileErrors.songTitle = '곡 제목을 적어 주세요.';
    if (!form.lyrics.value.trim()) fileErrors.lyrics = '가사 전체를 적어 주세요.';
    if (!form.email.value.trim()) fileErrors.email = '이메일을 적어 주세요.';
    if (!new FormData(form).get('video_type')) fileErrors.video_type = '영상 종류를 골라 주세요.';
    if (!form.refundPolicyAgreed.checked) fileErrors.refundPolicyAgreed = '환불 정책을 확인하고 동의해 주세요.';
    if (!form.termsAgreed.checked) fileErrors.termsAgreed = '서비스 이용약관을 확인하고 동의해 주세요.';
    if (!form.customWithdrawalAgreed.checked) fileErrors.customWithdrawalAgreed = '맞춤 제작물 청약철회 제한 안내를 확인하고 별도로 동의해 주세요.';
    if (Object.keys(fileErrors).length) {
      for (const [name, message] of Object.entries(fileErrors)) setFieldError(name, message);
      fieldBox(Object.keys(fileErrors)[0]).scrollIntoView({ block: 'center' });
      return;
    }

    submit.textContent = '주문 만드는 중';
    const audio = form.audio.files[0];
    const cover = form.cover.files[0];
    const paymentMethod = form.paymentMethod.value || 'bank_transfer';
    const response = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        artistName: form.artistName.value,
        songTitle: form.songTitle.value,
        email: form.email.value,
        lyrics: form.lyrics.value,
        video_type: new FormData(form).get('video_type'),
        addon_square: form.addon_square.checked,
        paymentMethod,
        refundPolicyAgreed: form.refundPolicyAgreed.checked,
        termsAgreed: form.termsAgreed.checked,
        customWithdrawalAgreed: form.customWithdrawalAgreed.checked,
        policyVersion: form.policyVersion.value,
        ...(promoKey ? { promo: promoKey } : {}),
        fax_number: form.fax_number.value,
        audio: { name: audio.name, mimeType: audio.type, size: audio.size },
        cover: { name: cover.name, mimeType: cover.type, size: cover.size },
      }),
    });
    const created = await response.json().catch(() => ({}));
    if (response.status === 409 && created.error === 'closed') {
      show('closed');
      return;
    }
    if (!response.ok) {
      if (created.fields) {
        for (const [name, message] of Object.entries(created.fields)) setFieldError(name, message);
      }
      alertBox.hidden = false;
      alertBox.textContent = created.fields?.policyVersion || created.message || '주문을 시작하지 못했어요.';
      return;
    }

    pending = { orderId: created.orderId, folderId: created.folderId, paymentMethod, done: false };
    submit.textContent = '파일 보내는 중';
    try {
      await uploadToSession(created.uploads.audio.url, audio, created.uploads.audio.mimeType, (ratio) => {
        setProgress('audio', ratio, `음원 보내는 중 ${Math.round(ratio * 100)}%`);
      });
      await uploadToSession(created.uploads.cover.url, cover, created.uploads.cover.mimeType, (ratio) => {
        setProgress('cover', ratio, `커버 보내는 중 ${Math.round(ratio * 100)}%`);
      });
    } catch {
      await abortPending();
      alertBox.hidden = false;
      alertBox.textContent = '파일을 구글 드라이브로 보내지 못했어요. 연결을 확인한 뒤 다시 주문해 주세요.';
      return;
    }

    submit.textContent = '접수 마치는 중';
    keepLabel = !(await finishOrder(submit));
  } finally {
    submit.disabled = false;
    if (!keepLabel) submit.textContent = previousLabel;
  }
});

async function loadPromoNotice() {
  if (!promoKey) return;
  try {
    const response = await fetch(`/api/promo?${new URLSearchParams({ key: promoKey })}`);
    const data = await response.json();
    if (data.promo) document.querySelector('#promo-notice').hidden = false;
  } catch {
    // A failed check stays a normal order. The key is not shown.
  }
}

loadStatus();
loadPromoNotice();
