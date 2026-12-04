import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = createApp({ config });

app.listen(config.port, '0.0.0.0', () => {
  const mode = config.authMode || 'unset';
  console.log(`크루다에라 가사 영상 주문 페이지 http://0.0.0.0:${config.port} (mode: ${mode})`);
});
