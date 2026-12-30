/**
 * 首次部署辅助脚本：用本机管理员密码创建两条演示答题链接（幂等）。
 * 可通过环境变量 TEST_BANK_API、TEST_BANK_ADMIN_PASSWORD 调整。
 * 输出两段可复制链接到 data/test-links.json，不在终端打印密码。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.env.TEST_BANK_API || 'http://127.0.0.1:8787';
const passwordFile = path.join(root, 'data', 'admin-initial-password.txt');
const password = process.env.TEST_BANK_ADMIN_PASSWORD || fs.readFileSync(passwordFile, 'utf8').trim();

const cookieJar = { cookie: '' };
async function request(pathname, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookieJar.cookie) headers.Cookie = cookieJar.cookie;
  const res = await fetch(base + pathname, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const lines = res.headers.getSetCookie?.() || [];
  for (const line of lines) {
    const pair = line.split(';')[0];
    if (pair.startsWith('aurum_admin=')) cookieJar.cookie = pair;
  }
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}

const login = await request('/api/admin/login', { method: 'POST', body: { password } });
if (login.status !== 200) throw new Error(`管理员登录失败：HTTP ${login.status}`);

const existing = await request('/api/admin/shares');
if (existing.status !== 200) throw new Error(`读取链接失败：HTTP ${existing.status}`);
const shares = existing.data.shares;

const templates = [
  {
    key: 'quick',
    match: (s) => s.preset === 'quick' && s.label === '示例题库 · 快速体验',
    body: {
      preset: 'quick',
      title: '示例题库 · 快速体验',
      description: '从合成演示题库中均匀抽取 10 道单项选择题，约 5 分钟。适合先体验答题流程：无需注册，提交后立即出分并可查看解析。',
      durationMinutes: 10,
      allowRetake: true,
      expiresInDays: 30,
    },
  },
  {
    key: 'full',
    match: (s) => s.preset === 'full' && s.label === '示例题库 · 综合测评',
    body: {
      preset: 'full',
      title: '示例题库 · 综合测评',
      description: '共 62 道合成示例题：50 道单项选择题 + 12 道简答题，满分 220 分。建议预留 45 分钟。简答题按知识要点参考评分，仅用于学习反馈，不替代人工阅卷。',
      durationMinutes: 45,
      allowRetake: true,
      expiresInDays: 30,
    },
  },
];

const links = {};
for (const t of templates) {
  let share = shares.find(t.match);
  if (!share) {
    const created = await request('/api/admin/shares', { method: 'POST', body: t.body });
    if (created.status !== 201) throw new Error(`创建 ${t.key} 失败：${created.status} ${created.text.slice(0, 400)}`);
    share = created.data.share;
    console.log(`已创建：${t.key} -> ${share.id}`);
  } else {
    console.log(`已存在：${t.key} -> ${share.id}`);
  }
  links[t.key] = { id: share.id, token: share.token, url: share.url, title: share.label, preset: share.preset, questionCount: share.questionCount, totalScore: share.totalScore, durationMinutes: share.durationMinutes, expiresAt: share.expiresAt };
}
fs.writeFileSync(path.join(root, 'data', 'test-links.json'), JSON.stringify(links, null, 2) + '\n', 'utf8');
for (const [key, link] of Object.entries(links)) {
  console.log(`${key}: ${link.url} (${link.questionCount} 题 / ${link.totalScore} 分)`);
}
