import { loadConfig } from './config.js';
import { createStore } from './db.js';
import { createApp } from './app.js';
import { bootstrap } from './bootstrap.js';

const config = loadConfig();
const store = createStore(config.dbPath);

try {
  const info = await bootstrap(store, { dataDir: config.dataDir, adminPassword: process.env.ADMIN_PASSWORD });
  if (info.credentialFile) console.log('[测试题库] 管理员初始密码已写入:', info.credentialFile);
  const app = createApp({ store, config });
  const server = app.listen(config.port, config.host, () => {
    console.log(`[测试题库] 本机访问: http://127.0.0.1:${config.port}`);
    console.log(`[测试题库] 局域网地址: http://<本机局域网IP>:${config.port}`);
    if (config.publicBaseUrl) console.log(`[测试题库] 公开地址: ${config.publicBaseUrl}`);
  });
  server.on('error', (err) => {
    console.error('[测试题库] 启动失败:', err.message);
    process.exitCode = 1;
  });
  const shutdown = () => {
    server.close(() => {
      try {
        store.close();
      } catch {
        // 已关闭时忽略
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 4000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
} catch (err) {
  console.error('[测试题库] 初始化失败:', err.message);
  try {
    store.close();
  } catch {
    // ignore
  }
  process.exit(1);
}
