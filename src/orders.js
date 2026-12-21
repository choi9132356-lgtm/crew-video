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
    paymentMethod: order.paymentMethod || 'bank_transfer',
    paymentStatus: order.paymentStatus || 'awaiting_transfer',
    bank: order.paymentMethod === 'card' ? undefined : bank,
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

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export function createOrderService({
  drive, config, now = () => new Date(), newOrderId = createOrderId,
  payments = createLivePayments(config.livePayment) ?? createTestPayments(config.testPayment),
}) {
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
    async getStatus() {
      const stamp = seoulStamp(now());
      const base = {
        cap: config.dailyCap,
        date: stamp.date,
        priceKrw: config.priceKrw,
        addonSquareKrw: config.addonSquareKrw,
        mock: config.authMode === 'mock',
      };
      try {
        const folders = await layout();
        const used = (await todayFolders(drive, folders, stamp.date)).length;
        const remaining = Math.max(0, config.dailyCap - used);
        return {
          ...base,
          configured: true,
          open: remaining > 0,
          remaining,
          used,
        };
      } catch (error) {
        console.error(error.detail || error.message);
        return {
          ...base,
          configured: false,
          open: false,
          remaining: 0,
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
      const paymentMethod = input.paymentMethod ?? 'bank_transfer';
      if (paymentMethod !== 'bank_transfer' && (paymentMethod !== 'card' || !payments || category.orderCategory === 'free_promo')) {
        throw httpError('사용할 수 있는 결제수단을 선택해 주세요.', 'validation', 400,
          { paymentMethod: '사용할 수 있는 결제수단을 선택해 주세요.' });
      }
      const stamp = seoulStamp(now());
      const folders = await layout();
      const existing = await todayFolders(drive, folders, stamp.date);
      if (existing.length >= config.dailyCap) {
        throw httpError('오늘은 접수가 마감됐습니다.', 'closed', 409);
      }

      const orderId = newOrderId(stamp.date);
      let folderName = buildFolderName(stamp.date, orderInput.artistName, orderInput.songTitle);
      if (existing.some((folder) => folder.name === folderName)) {
        folderName = `${folderName}_${orderId.slice(-4)}`.slice(0, 100);
      }
      const audioName = storedFileName(orderInput.audio.name, 'audio');
      const coverName = storedFileName(orderInput.cover.name, 'cover');
      const safeCoverName = coverName === audioName ? `cover-${coverName}` : coverName;

      const folder = await drive.createFolder(folders.inboxId, folderName);
      let visible = [];
      for (let attempt = 0; attempt < 3; attempt += 1) {
        visible = await todayFolders(drive, folders, stamp.date);
        if (visible.some((item) => item.id === folder.id)) break;
        if (attempt < 2) await sleep(200);
      }
      const index = visible.findIndex((item) => item.id === folder.id);
      if (index >= config.dailyCap) {
        await drive.deleteFile(folder.id);
        throw httpError('오늘은 접수가 마감됐습니다.', 'closed', 409);
      }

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
        paymentStatus: paymentMethod === 'card' ? 'awaiting_card' : 'awaiting_transfer',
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
      await drive.updateText(orderFile.id, 'application/json', `${JSON.stringify(order, null, 2)}\n`);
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
