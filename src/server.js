import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = createApp({ config });

const host = config.testPayment ? '127.0.0.1' : '0.0.0.0';
app.listen(config.port, host, () => {
  const mode = config.authMode || 'unset';
  console.log(`크루다에라 가사 영상 주문 페이지 http://${host}:${config.port} (mode: ${mode})`);
});
