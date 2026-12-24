const CHUNK = 8 * 1024 * 1024;
const AUDIO_MAX = 20 * 1024 * 1024;
const COVER_MAX = 15 * 1024 * 1024;

const form = document.querySelector('#form');
const loading = document.querySelector('#loading');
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
let paymentMethod = 'card';
const busy = document.querySelector('#order-busy');
busy.addEventListener('cancel', event => event.preventDefault());

function indicate(title, note, percent) {
  const heading = busy.querySelector('h2');
  if (heading.textContent !== title) heading.textContent = title;
  busy.querySelector('p').textContent = note;
  busy.querySelector('.busy-meter').hidden = percent === undefined;
  if (percent !== undefined) {
    const value = Math.min(100, Math.max(0, Math.floor(percent)));
    busy.querySelector('progress').value = value;
    busy.querySelector('b').textContent = value + '%';
  }
  if (!busy.open) busy.showModal();
}
function endProgress() {
  if (busy.open) busy.close();
}

function won(amount) {
  return `${new Intl.NumberFormat('ko-KR').format(amount)}원`;
}

function bytes(size) {
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))}KB`;
  return `${(size / (1024 * 1024)).toFixed(1)}MB`;
}

function show(view) {
  loading.hidden = view !== 'loading';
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
  if (paymentMethod === 'free') return 0;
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
    xhr.timeout = 120000;
    xhr.ontimeout = () => reject(new Error('upload timeout'));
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
    // Keep the form usable if cleanup fails.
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

function showSuccess(receipt) {
  document.querySelector('#s-title').textContent = receipt.paymentMethod === 'preview'
    ? '미리보기 접수 완료' : '주문 접수 완료';
  document.querySelector('#s-description').textContent = receipt.paymentMethod === 'card'
    ? (livePayment ? '카드 결제가 확인됐어요. 완성한 영상은 이메일로 보내드려요.' : '테스트 결제를 확인했어요.')
    : '파일이 정상적으로 전송됐어요.';
  document.querySelector('#s-id').textContent = receipt.orderId;
  document.querySelector('#s-song').textContent = `${receipt.artistName} — ${receipt.songTitle}`;
  document.querySelector('#s-video').textContent = receipt.videoTypeLabel;
  document.querySelector('#s-price').textContent = won(receipt.price_total ?? receipt.priceKrw);
  if (receipt.paymentMethod === 'free') document.querySelector('#s-price').textContent = '무료';
  const breakdown = document.querySelector('#s-breakdown');
  if (breakdown && receipt.paymentMethod === 'free') breakdown.textContent = '무료 홍보 주문';
  else if (breakdown) {
    const base = won(receipt.price_base ?? receipt.priceKrw);
    breakdown.textContent = receipt.addon_square
      ? `16:9 풀버전 ${base} + 1:1 정사각형 ${won(receipt.price_addon || 0)}`
      : `16:9 풀버전 ${base}`;
  }
  const bank = receipt.paymentMethod === 'bank_transfer' && receipt.bank;
  for (const item of success.querySelectorAll('[data-bank-details]')) item.hidden = !bank;
  if (bank) {
    document.querySelector('#s-description').textContent = '입금이 확인되면 제작을 시작합니다.';
    document.querySelector('#s-bank').textContent = bank.bankName;
    document.querySelector('#s-account').textContent = bank.account;
    document.querySelector('#s-holder').textContent = bank.holder;
    document.querySelector('#copy').onclick = async event => {
      const button = event.currentTarget;
      try {
        await navigator.clipboard.writeText(bank.account);
        button.textContent = '복사됨';
      } catch { button.textContent = '직접 복사해 주세요'; }
    };
  }
  show('success');
  success.scrollIntoView({ block: 'start' });
}

async function loadStatus() {
  show('loading');
  try {
    const response = await fetch('/api/status');
    const status = await response.json();
    unitPrice = status.priceKrw || unitPrice;
    addonPrice = Number.isFinite(status.addonSquareKrw) ? status.addonSquareKrw : addonPrice;
    applyPrices();
    if (status.kiccReview && !promoKey) initializeKiccReview(status.kiccReview);
    mockBanner.hidden = !status.mock;
    document.querySelector('#test-payment-link').hidden = !status.testPayment;
    livePayment = Boolean(status.livePayment);
    if (!status.betaBankTransferOnly && (livePayment || status.testPayment)) {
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
    const promo = promoKey && (await (await fetch('/api/promo?' + new URLSearchParams({ key: promoKey }))).json()).promo;
    const submit = form.querySelector('.submit');
    if (promo) {
      paymentMethod = 'free';
      applyPrices();
      document.querySelector('#promo-notice').hidden = false;
      submit.textContent = '무료 홍보 주문 접수하기';
    } else if (status.betaBankTransferOnly) {
      if (!status.bankTransferEnabled) {
        document.querySelector('#setup-copy').textContent = '입금 계좌 안내를 준비하지 못했어요. 잠시 후 다시 시도해 주세요.';
        show('setup');
        return;
      }
      paymentMethod = 'bank_transfer';
      document.querySelector('.banner').textContent = '베타 운영 중 · 현재 계좌이체만 가능 · 입금 확인 후 제작';
      document.querySelector('#method-summary').textContent = '계좌이체';
      submit.textContent = '주문 후 입금 계좌 확인';
    } else if (livePayment || status.testPayment) {
      document.querySelector('.banner').textContent = livePayment ? '카드 전용 · 결제 확인 후 제작' : '테스트 카드 결제';
      submit.textContent = livePayment ? '파일 업로드 후 카드 결제하기' : '테스트 카드 결제하기';
      if (status.bankTransferEnabled) {
        const options = document.querySelector('#payment-options');
        options.hidden = false;
        options.disabled = false;
        document.querySelector('#method-summary').textContent = '카드 · 계좌이체';
        document.querySelector('.banner').textContent = '결제 확인 후 제작';
        const cardLabel = submit.textContent;
        options.addEventListener('change', () => {
          paymentMethod = form.paymentMethod.value;
          submit.textContent = paymentMethod === 'card' ? cardLabel : '주문 후 입금 계좌 확인';
        });
      }
      if (livePayment) {
        cardPanel.querySelector('h2').textContent = '카드 결제';
        cardPanel.querySelector('p').textContent = '결제 승인 후 주문이 접수됩니다. 결제창에서 금액을 확인해 주세요.';
      }
    } else if (status.mock) {
      paymentMethod = 'preview';
      submit.textContent = '미리보기 주문하기';
    } else {
      document.querySelector('#setup-copy').textContent = '카드 결제를 일시적으로 이용할 수 없습니다. 잠시 후 다시 시도해 주세요.';
      show('setup');
      return;
    }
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
    signal: AbortSignal.timeout(60000),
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
  if (autoOpen) indicate('카드 결제 준비 중', '파일 전송 완료 · 결제를 마치면 주문이 접수돼요.');
  else indicate('결제 결과 확인 중', '승인 내역을 확인하고 있어요. 중복 결제하지 마세요.');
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
    endProgress();
    verifyCard.hidden = false;
    verifyCard.disabled = false;
  }
}

async function openCardWindow() {
  if (!checkout || !cardSdk) return;
  endProgress();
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
    indicate('주문 접수 중', '전송한 파일을 확인하고 있어요.');
    finishReceipt(await completeOrder());
    return true;
  } catch (error) {
    alertBox.hidden = false;
    alertBox.textContent = error.message;
    submit.textContent = '접수 다시 시도';
    return false;
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearErrors();
  const submit = form.querySelector('.submit');
  if (submit.disabled) return;
  submit.disabled = true;
  indicate('주문 정보 확인 중', '입력한 내용과 파일을 확인하고 있어요.');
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

    indicate('업로드 준비 중', '아직 접수 전이에요. 이 창을 닫지 마세요.');
    const audio = form.audio.files[0];
    const cover = form.cover.files[0];
    const response = await fetch('/api/orders', {
      signal: AbortSignal.timeout(60000),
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
    if (!response.ok) {
      if (created.fields) {
        for (const [name, message] of Object.entries(created.fields)) setFieldError(name, message);
      }
      alertBox.hidden = false;
      alertBox.textContent = created.fields?.policyVersion || created.message || '주문을 시작하지 못했어요.';
      return;
    }

    pending = { orderId: created.orderId, folderId: created.folderId, paymentMethod, done: false };
    const total = audio.size + cover.size;
    const note = paymentMethod === 'card' ? '전송이 끝나면 카드 결제창이 열려요.' : '전송이 끝날 때까지 창을 닫지 마세요.';
    indicate('음원 업로드 중', note, 0);
    try {
      await uploadToSession(created.uploads.audio.url, audio, created.uploads.audio.mimeType, (ratio) => {
        indicate('음원 업로드 중', note, 100 * ratio * audio.size / total);
        setProgress('audio', ratio, `음원 보내는 중 ${Math.round(ratio * 100)}%`);
      });
      indicate('커버 업로드 중', note, 100 * audio.size / total);
      await uploadToSession(created.uploads.cover.url, cover, created.uploads.cover.mimeType, (ratio) => {
        indicate('커버 업로드 중', note, 100 * (audio.size + ratio * cover.size) / total);
        setProgress('cover', ratio, `커버 보내는 중 ${Math.round(ratio * 100)}%`);
      });
    } catch {
      endProgress();
      await abortPending();
      alertBox.hidden = false;
      alertBox.textContent = '파일을 구글 드라이브로 보내지 못했어요. 연결을 확인한 뒤 다시 주문해 주세요.';
      return;
    }

    submit.textContent = '접수 마치는 중';
    keepLabel = !(await finishOrder(submit));
  } catch {
    alertBox.hidden = false;
    alertBox.textContent = '주문 처리 상태를 확인하지 못했어요. 연결을 확인해 주세요.';
  } finally {
    endProgress();
    submit.disabled = false;
    if (!keepLabel) submit.textContent = previousLabel;
  }
});

loadStatus();
