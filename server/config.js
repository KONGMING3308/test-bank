import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseTrustProxy(value) {
  if (value === undefined || value === '') return 'loopback';
  const v = String(value).trim();
  if (v === 'false' || v === '0') return false;
  if (v === 'true') return true;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}

export function loadConfig(env = process.env) {
  const port = env.PORT === undefined || env.PORT === '' ? 8787 : Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 必须是 1–65535 的整数');
  const host = env.HOST || '0.0.0.0';
  const dataDir = env.DATA_DIR || path.join(ROOT, 'data');
  const dbPath = env.DB_PATH || path.join(dataDir, 'aurum.sqlite');
  let publicBaseUrl = (env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  if (publicBaseUrl) {
    let parsed;
    try {
      parsed = new URL(publicBaseUrl);
    } catch {
      throw new Error('PUBLIC_BASE_URL 必须是完整的 http(s) 地址');
    }
    if (!/^https?:$/.test(parsed.protocol)) throw new Error('PUBLIC_BASE_URL 必须是完整的 http(s) 地址');
  }
  return {
    root: ROOT,
    distDir: path.join(ROOT, 'dist'),
    dataDir,
    dbPath,
    host,
    port,
    publicBaseUrl,
    // 默认仅信任本机回环反代（同机 cloudflared / tunnelmole / nginx）。
    // 若反代运行在 Docker 网桥或另一台内网主机，可显式设置 TRUST_PROXY。
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    adminSessionTtlMs: 12 * 60 * 60 * 1000,
  };
}
