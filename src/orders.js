import { customerNotifications } from './customer-mail.js';
import { FOLDERS } from './config.js';
import { buildFolderName, createOrderId, isDriveId, isOrderId, storedFileName } from './names.js';
import { seoulStamp } from './seoul.js';
import { validateOrder } from './validate.js';
import { notifyOrderWebhook } from './webhook.js';
import { appendOrderToSheet } from './sheet.js';
import { resolveOrderCategory } from './promo.js';
import { newLivePaymentId, createLivePayments, createTestPayments, newTestPaymentId } from './portone.js';

function httpError(message, code, status, fields) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  if (fields) error.fields = fields;
  return error;
}

function byCreated(a, b) {
  const time = String(a.createdTime || '').localeCompare(String(b.createdTime || ''));
  if (time !== 0) return time;
  return String(a.id).localeCompare(String(b.id));
}

function receiptOf(order, bank) {
  return {
    orderId: order.orderId,
    artistName: order.artistName,
    songTitle: order.songTitle,
    email: order.email,
    videoType: order.videoType,
    videoTypeLabel: order.videoTypeLabel,
    video_type: order.video_type,
    addon_square: order.addon_square,
    price_base: order.price_base,
    price_addon: order.price_addon,
    price_total: order.price_total,
    priceKrw: order.priceKrw,
    folderName: order.folderName,
    ...(order.paymentMethod === 'bank_transfer' ? { bank } : {}),
    paymentMethod: order.paymentMethod || 'bank_transfer',
    paymentStatus: order.paymentStatus || 'awaiting_transfer',
  };
}

async function todayFolders(drive, layout, date) {
  const prefix = `${date}_`;
  const parents = [layout.inboxId, layout.workingId, layout.doneId];
  const groups = await Promise.all(parents.map(async (parentId) => {
    const [direct, categories] = await Promise.all([
      drive.listChildFolders(parentId, prefix),
      drive.listChildFolders(parentId, '일반주문'),
    ]);
    const generalOrders = await Promise.all(categories
      .filter((folder) => folder.name === '일반주문')
      .map((folder) => drive.listChildFolders(folder.id, prefix)));
    return direct.concat(...generalOrders);
  }));
  return [...new Map(groups.flat().map((folder) => [folder.id, folder])).values()].sort(byCreated);
}

export function createOrderService({
  drive, config, send, now = () => new Date(), newOrderId = createOrderId,
  payments = createLivePayments(config.livePayment) ?? createTestPayments(config.testPayment),
}) {
  const notices = customerNotifications({ drive, send });
  const busyFolders = new Set();
  function withOrderLock(operation) {
    return async (input) => {
      const { folderId } = input;
      if (busyFolders.has(folderId)) throw httpError('주문을 처리 중이에요. 잠시 후 다시 확인해 주세요.', 'busy', 409);
      busyFolders.add(folderId);
      try {
        return await operation(input);
      } finally {
        busyFolders.delete(folderId);
      }
    };
  }

  async function layout() {
    return drive.ensureLayout(FOLDERS.root, FOLDERS.inbox, FOLDERS.working, FOLDERS.done);
  }

  return {
    retryMail: notices.retry,
    async getStatus() {
      const stamp = seoulStamp(now());
      const base = {
        date: stamp.date,
        priceKrw: config.priceKrw,
        addonSquareKrw: config.addonSquareKrw,
        mock: config.authMode === 'mock',
      };
      try {
        const folders = await layout();
        const used = (await todayFolders(drive, folders, stamp.date)).length;
        return {
          ...base,
          configured: true,
          open: true,
          used,
        };
      } catch (error) {
        console.error(error.detail || error.message);
        return {
          ...base,
          configured: false,
          open: false,
          used: 0,
          message: error.code === 'config' || error.code === 'drive'
            ? error.message
            : '지금은 주문을 받을 수 없습니다.',
        };
      }
    },

    async start(input, origin) {
      if (String(input?.fax_number || '').trim()) {
        throw httpError('주문 내용을 다시 확인해 주세요.', 'validation', 400);
      }
      const orderInput = validateOrder(input, {
        priceKrw: config.priceKrw,
        addonSquareKrw: config.addonSquareKrw,
      });
      const category = resolveOrderCategory(input?.promo, config.promoOrderKey);
      const preview = config.authMode === 'mock' && !config.production && !config.onRailway && !payments;
      const betaOnly = Boolean(config.betaBankTransferOnly) && !preview;
      const transfer = betaOnly
        ? category.orderCategory !== 'free_promo'
        : config.bankTransferEnabled && input.paymentMethod === 'bank_transfer';
      const paymentMethod = category.orderCategory === 'free_promo' ? 'free'
        : transfer ? 'bank_transfer' : preview ? 'preview' : 'card';
      if (paymentMethod === 'bank_transfer' && !Object.values(config.bank || {}).every(Boolean)) {
        throw httpError('입금 계좌 안내를 준비하지 못했어요. 잠시 후 다시 시도해 주세요.', 'payment', 503);
      }
      if (paymentMethod === 'card' && !payments) {
        throw httpError('카드 결제를 일시적으로 이용할 수 없습니다.', 'payment', 503);
      }
      if (input.paymentMethod !== undefined && input.paymentMethod !== paymentMethod) {
        throw httpError('페이지를 새로고침하고 다시 주문해 주세요.', 'validation', 400,
          { paymentMethod: '사용할 수 있는 결제수단을 선택해 주세요.' });
      }
      const stamp = seoulStamp(now());
      const folders = await layout();
      const existing = await todayFolders(drive, folders, stamp.date);
      const orderId = newOrderId(stamp.date);
      let folderName = buildFolderName(stamp.date, orderInput.artistName, orderInput.songTitle);
      if (existing.some((folder) => folder.name === folderName)) {
        folderName = `${folderName}_${orderId.slice(-4)}`.slice(0, 100);
      }
      const audioName = storedFileName(orderInput.audio.name, 'audio');
      const coverName = storedFileName(orderInput.cover.name, 'cover');
      const safeCoverName = coverName === audioName ? `cover-${coverName}` : coverName;

      const folder = await drive.createFolder(folders.inboxId, folderName);
      const order = {
        schemaVersion: 1,
        orderId,
        status: '업로드중',
        createdAt: stamp.iso,
        submittedAt: null,
        timezone: 'Asia/Seoul',
        artistName: orderInput.artistName,
        songTitle: orderInput.songTitle,
        email: orderInput.email,
        videoType: orderInput.videoType,
        videoTypeLabel: orderInput.videoTypeLabel,
        video_type: orderInput.video_type,
        addon_square: orderInput.addon_square,
        price_base: orderInput.price_base,
        price_addon: orderInput.price_addon,
        price_total: orderInput.price_total,
        lyrics: orderInput.lyrics,
        priceKrw: orderInput.priceKrw,
        orderCategory: category.orderCategory,
        orderCategoryLabel: category.orderCategoryLabel,
        policyVersion: orderInput.policyVersion,
        refundPolicyAgreed: orderInput.refundPolicyAgreed,
        refundPolicyAgreedAt: stamp.iso,
        termsAgreed: orderInput.termsAgreed,
        termsAgreedAt: stamp.iso,
        customWithdrawalAgreed: orderInput.customWithdrawalAgreed,
        customWithdrawalAgreedAt: stamp.iso,
        currency: 'KRW',
        paymentMethod,
        paymentStatus: paymentMethod === 'card' ? 'awaiting_card'
          : paymentMethod === 'bank_transfer' ? 'awaiting_transfer' : 'not_required',
        folderName,
        files: {
          audio: { name: audioName, mimeType: orderInput.audio.mimeType, size: orderInput.audio.size, driveFileId: null },
          cover: { name: safeCoverName, mimeType: orderInput.cover.mimeType, size: orderInput.cover.size, driveFileId: null },
          lyrics: { name: 'lyrics.txt', mimeType: 'text/plain', driveFileId: null },
        },
      };
      try {
        await drive.uploadText(folder.id, 'order.json', 'application/json', `${JSON.stringify(order, null, 2)}\n`);
        const audioUrl = await drive.createResumableSession({
          parentId: folder.id,
          name: audioName,
          mimeType: orderInput.audio.mimeType,
          size: orderInput.audio.size,
          origin,
        });
        const coverUrl = await drive.createResumableSession({
          parentId: folder.id,
          name: safeCoverName,
          mimeType: orderInput.cover.mimeType,
          size: orderInput.cover.size,
          origin,
        });
        console.log(`주문 시작 ${orderId} ${folderName}`);
        return {
          orderId,
          folderId: folder.id,
          uploads: {
            audio: { url: audioUrl, name: audioName, mimeType: orderInput.audio.mimeType, size: orderInput.audio.size },
            cover: { url: coverUrl, name: safeCoverName, mimeType: orderInput.cover.mimeType, size: orderInput.cover.size },
          },
        };
      } catch (error) {
        await drive.deleteFile(folder.id).catch(() => {});
        throw error;
      }
    },

    complete: withOrderLock(async ({ orderId, folderId }) => {
      if (!isOrderId(orderId) || !isDriveId(folderId)) {
        throw httpError('주문을 찾지 못했습니다.', 'notfound', 404);
      }
      const children = await drive.listChildren(folderId);
      const orderFile = children.find((item) => item.name === 'order.json');
      if (!orderFile) throw httpError('주문을 찾지 못했습니다.', 'notfound', 404);
      const order = JSON.parse(await drive.readText(orderFile.id));
      if (order.orderId !== orderId) throw httpError('주문을 찾지 못했습니다.', 'notfound', 404);
      if (order.status === '접수') return receiptOf(order, config.bank);
      if (order.status !== '업로드중' && order.status !== '카드 결제 대기') {
        throw httpError('이 주문은 이미 처리됐습니다.', 'validation', 400);
      }

      const audio = children.find((item) => item.name === order.files.audio.name);
      const cover = children.find((item) => item.name === order.files.cover.name);
      if (!audio || !cover) {
        throw httpError('음원이나 커버가 드라이브에 아직 없습니다. 업로드가 끝난 뒤 다시 시도해 주세요.', 'upload', 409);
      }
      if (Number(audio.size) !== Number(order.files.audio.size) || Number(cover.size) !== Number(order.files.cover.size)) {
        throw httpError('올린 파일 크기가 주문과 다릅니다. 다시 주문해 주세요.', 'upload', 409);
      }

      if (order.paymentMethod === 'card' && config.betaBankTransferOnly) {
        throw httpError('현재 계좌이체로만 주문할 수 있어요. 새로고침 후 다시 주문해 주세요.', 'payment', 409);
      }
      if (order.paymentMethod === 'card') {
        if (!payments) throw httpError('카드 결제가 비활성화되어 있어요.', 'payment', 503);
        if (!order.paymentId) {
          order.paymentId = payments.live ? newLivePaymentId() : newTestPaymentId();
          order.status = '카드 결제 대기';
          await drive.updateText(orderFile.id, 'application/json', `${JSON.stringify(order, null, 2)}\n`);
          return { checkout: payments.start(order.paymentId, order.priceKrw) };
        }
        if (Boolean(payments.live) !== /^crew[0-9a-f]{32}$/.test(order.paymentId)) {
          throw httpError('결제 환경이 변경되었습니다. 주문번호로 문의해 주세요.', 'payment', 409);
        }
        let state;
        try {
          state = await payments.check(order.paymentId, order.priceKrw);
        } catch {
          throw httpError('결제 결과를 조회하지 못했어요. 다시 확인해 주세요.', 'payment', 502);
        }
        if (state === 'retry') return { checkout: payments.start(order.paymentId, order.priceKrw) };
        if (state !== 'paid') {
          throw httpError('카드 결제 완료가 확인되지 않았어요. 결제 결과를 다시 확인해 주세요.', 'payment', 409);
        }
        order.paymentStatus = 'paid';
        order.paymentVerifiedAt = seoulStamp(now()).iso;
      }

      const lyricsBody = order.lyrics.endsWith('\n') ? order.lyrics : `${order.lyrics}\n`;
      const lyricsFile = children.find((item) => item.name === 'lyrics.txt')
        || await drive.uploadText(folderId, 'lyrics.txt', 'text/plain', lyricsBody);
      order.status = '접수';
      order.submittedAt = seoulStamp(now()).iso;
      order.files.audio.driveFileId = audio.id;
      order.files.cover.driveFileId = cover.id;
      order.files.lyrics.driveFileId = lyricsFile.id;
      if (send && payments?.live && order.paymentMethod === 'card' && order.paymentStatus === 'paid') {
        await notices.accepted(orderFile.id, order);
      } else {
        await drive.updateText(orderFile.id, 'application/json', `${JSON.stringify(order, null, 2)}\n`);
      }
      console.log(`주문 접수 ${orderId}`);
      notifyOrderWebhook(config, order, folderId);
      appendOrderToSheet({
        config,
        order,
        folderId,
        getAccessToken: typeof drive.getAccessToken === 'function' ? () => drive.getAccessToken() : null,
      });
      return receiptOf(order, config.bank);
    }),

    abort: withOrderLock(async ({ orderId, folderId }) => {
      if (!isOrderId(orderId) || !isDriveId(folderId)) {
        throw httpError('주문을 찾지 못했습니다.', 'notfound', 404);
      }
      let children = [];
      try {
        children = await drive.listChildren(folderId);
      } catch (error) {
        if (error.status === 404 || error.code === 'notfound') return { aborted: true };
        throw error;
      }
      const orderFile = children.find((item) => item.name === 'order.json');
      if (!orderFile) return { aborted: true };
      const order = JSON.parse(await drive.readText(orderFile.id));
      if (order.orderId !== orderId) throw httpError('주문을 찾지 못했습니다.', 'notfound', 404);
      if (order.status !== '업로드중') {
        throw httpError('결제 또는 접수가 시작된 주문은 업로드 취소로 삭제할 수 없습니다.', 'validation', 400);
      }
      await drive.deleteFile(folderId);
      console.log(`주문 취소 ${orderId}`);
      return { aborted: true };
    }),
  };
}
