import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loadSeedBank } from '../server/bank.js';
import { hashPassword } from '../server/security.js';
import { ROOT } from '../server/config.js';

// 仅用于自动化测试的固定假口令，不是任何真实部署的管理员密码。
export const TEST_ADMIN_PASSWORD = 'unit-test-only-dummy-passphrase';

export async function startTestServer({ disableRateLimit = true, configOverrides = {} } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aurum-quiz-test-'));
  const store = createStore(path.join(tmp, 'test.sqlite'));
  const bank = await loadSeedBank();
  store.addBank(bank, new Date().toISOString());
  store.setSetting('admin_password_hash', hashPassword(TEST_ADMIN_PASSWORD));
  const config = {
    root: ROOT,
    distDir: path.join(ROOT, 'dist'),
    publicBaseUrl: '',
    adminSessionTtlMs: 60 * 60 * 1000,
    ...configOverrides,
  };
  const app = createApp({ store, config, disableRateLimit });
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    tmp, store, server, base, bank,
    async close() {
      await new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
      try { store.close(); } catch { /* already closed */ }
      fs.rmSync(tmp, { recursive: true, force: true });
    },
  };
}

export class Client {
  constructor(base) {
    this.base = base;
    this.cookie = '';
    this.lastSetCookie = '';
  }

  async request(pathname, { method = 'GET', body, token, headers = {} } = {}) {
    const h = { Accept: 'application/json', ...headers };
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (this.cookie) h.Cookie = this.cookie;
    if (token) h.Authorization = `Bearer ${token}`;
    const res = await fetch(`${this.base}${pathname}`, {
      method,
      headers: h,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookies = typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
    if (setCookies.length) {
      this.lastSetCookie = setCookies.join('\n');
      for (const line of setCookies) {
        const pair = line.split(';')[0];
        const idx = pair.indexOf('=');
        if (idx < 0) continue;
        const name = pair.slice(0, idx).trim();
        const value = pair.slice(idx + 1).trim();
        if (name === 'aurum_admin') this.cookie = value ? `${name}=${value}` : '';
      }
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    return { status: res.status, headers: res.headers, data, text };
  }

  get(p, opts = {}) { return this.request(p, { ...opts, method: 'GET' }); }
  post(p, body = {}, opts = {}) { return this.request(p, { ...opts, method: 'POST', body }); }
  patch(p, body = {}, opts = {}) { return this.request(p, { ...opts, method: 'PATCH', body }); }
  delete(p, opts = {}) { return this.request(p, { ...opts, method: 'DELETE' }); }
}

export async function loginAdmin(base) {
  const client = new Client(base);
  const res = await client.post('/api/admin/login', { password: TEST_ADMIN_PASSWORD });
  if (res.status !== 200) throw new Error(`test admin login failed: ${res.status} ${res.text}`);
  return client;
}

/** 递归检查 JSON 的键名，用于断言公共接口没有答案字段泄露。 */
export function findForbiddenKeys(value, forbidden = ['answer', 'explanation', 'referenceAnswer', 'rubric', 'sourcePage', 'sourceNumber'], trail = '$') {
  const hits = [];
  if (Array.isArray(value)) {
    value.forEach((v, i) => hits.push(...findForbiddenKeys(v, forbidden, `${trail}[${i}]`)));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (forbidden.includes(k)) hits.push(`${trail}.${k}`);
      hits.push(...findForbiddenKeys(v, forbidden, `${trail}.${k}`));
    }
  }
  return hits;
}

export function xlsxBase64() {
  const p = path.join(ROOT, 'tests', 'fixtures', 'question-bank.xlsx');
  return fs.readFileSync(p).toString('base64');
}

export function templateBase64() {
  const p = path.join(ROOT, 'templates', 'test-bank-import-template.xlsx');
  return fs.readFileSync(p).toString('base64');
}
