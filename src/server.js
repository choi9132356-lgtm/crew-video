import { createDrive } from './drive/index.js';
import { createOrderService } from './orders.js';
import { gmailSender } from './gmail.js';
import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const drive = createDrive(config);
const send = config.livePayment && gmailSender(process.env);
const orders = createOrderService({ drive, config, send });
const app = createApp({ config, drive, orders });
if (send) {
  setInterval(() => orders.retryMail().catch(() => console.error('고객 메일 대기열 확인 실패')),60000).unref();
}

const host = config.testPayment ? '127.0.0.1' : '0.0.0.0';
app.listen(config.port, host, () => {
  const mode = config.authMode || 'unset';
  console.log(`크루다에라 가사 영상 주문 페이지 http://${host}:${config.port} (mode: ${mode})`);
});
