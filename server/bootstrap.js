import fs from 'node:fs';
import path from 'node:path';
import { loadSeedBank } from './bank.js';
import { hashPassword, randomToken } from './security.js';

/**
 * 首次启动时写入种子题库与管理员口令哈希。
 * 管理员初始密码只写入 data/admin-initial-password.txt（不在 dist 静态目录内）。
 */
export async function bootstrap(store, { dataDir, adminPassword } = {}) {
  const out = { createdBank: false, generatedPassword: null };
  if (!store.getActiveBank()) {
    const bank = await loadSeedBank();
    store.addBank(bank, new Date().toISOString());
    out.createdBank = true;
  }
  if (!store.getSetting('admin_password_hash')) {
    const password = adminPassword || randomToken(12);
    store.setSetting('admin_password_hash', hashPassword(password));
    if (dataDir) {
      fs.mkdirSync(dataDir, { recursive: true });
      const credentialFile = path.join(dataDir, 'admin-initial-password.txt');
      fs.writeFileSync(credentialFile, password + '\n', { encoding: 'utf8', mode: 0o600 });
      out.credentialFile = credentialFile;
    }
    if (!adminPassword) out.generatedPassword = password;
  }
  store.cleanup(new Date().toISOString());
  return out;
}
