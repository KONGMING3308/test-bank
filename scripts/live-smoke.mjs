/**
 * 对正在运行的服务做一次端到端冒烟验收（本地或公网地址均可）。
 * 用法：node scripts/live-smoke.mjs
 * 会产生一份名为“自动验收-流程测试”的答卷，运行后可用 --cleanup 清理。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { loadSeedBank } from '../server/bank.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const links = JSON.parse(fs.readFileSync(path.join(root, 'data', 'test-links.json'), 'utf8'));
const base = process.env.TEST_BANK_PUBLIC_URL || links.quick.url.split('/s/')[0];
const token = new URL(links.quick.url).pathname.split('/').pop();
const password = fs.readFileSync(path.join(root, 'data', 'admin-initial-password.txt'), 'utf8').trim();
const report = { at: new Date().toISOString(), base, checks: [], cleanup: null };

function check(name, ok, extra = '') {
  report.checks.push({ name, ok: Boolean(ok), extra });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!ok) process.exitCode = 1;
}

async function fetchTimed(url, options = {}) {
  const t = Date.now();
  const res = await fetch(url, { signal: AbortSignal.timeout(30000), ...options });
  return { res, ms: Date.now() - t };
}

const health = await fetchTimed(`${base}/api/health`);
check('服务健康检查 200', health.res.status === 200, `${health.ms}ms`);
const htmlRes = await fetchTimed(`${base}/`);
const html = await htmlRes.res.text();
check('首页返回前端入口', htmlRes.res.status === 200 && html.includes('id="root"'), `${htmlRes.ms}ms`);
const jsPath = html.match(/src="([^"]+\.js)"/)?.[1];
const cssPath = html.match(/href="([^"]+\.css)"/)?.[1];
if (jsPath) { const r = await fetchTimed(`${base}${jsPath}`); check('JS 资源可加载', r.res.status === 200, `${r.ms}ms`); }
if (cssPath) { const r = await fetchTimed(`${base}${cssPath}`); check('CSS 资源可加载', r.res.status === 200, `${r.ms}ms`); }

const infoRes = await fetchTimed(`${base}/api/share/${token}`);
const info = await infoRes.res.json();
check('公开分享信息可获取', infoRes.res.status === 200 && info.share?.questionCount === 10 && info.share?.totalScore === 20, `HTTP ${infoRes.res.status}`);
check('公开分享信息不含答案字段', !JSON.stringify(info).includes('"answer"') && !JSON.stringify(info).includes('referenceAnswer'));

const startRes = await fetchTimed(`${base}/api/share/${token}/attempts`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '自动验收-流程测试' }),
});
const started = await startRes.res.json();
check('通过公开链接开始答题', startRes.res.status === 201 && started.exam?.questions?.length === 10, `HTTP ${startRes.res.status}`);
if (started.exam?.questions) {
  check('开始答题响应不含正确答案/解析', !JSON.stringify(started.exam).includes('"answer"') && !JSON.stringify(started.exam).includes('referenceAnswer'));
  const bank = await loadSeedBank();
  const byStem = new Map(bank.questions.map((q) => [q.stem, q]));
  const answers = {};
  for (const q of started.exam.questions) {
    const src = byStem.get(q.stem);
    answers[q.id] = src?.answer;
  }
  const draft = await fetchTimed(`${base}/api/attempts/current`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${started.attemptToken}` }, body: JSON.stringify({ answers }),
  });
  check('草稿自动保存', draft.res.status === 200, `HTTP ${draft.res.status}`);
  const submit = await fetchTimed(`${base}/api/attempts/current/submit`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${started.attemptToken}` }, body: JSON.stringify({ answers }),
  });
  const submitted = await submit.res.json();
  check('提交后即时得分 20/20', submit.res.status === 200 && submitted.result?.totalScore === 20 && submitted.result?.percent === 100, `HTTP ${submit.res.status}`);
  const again = await fetchTimed(`${base}/api/attempts/current`, { headers: { Authorization: `Bearer ${started.attemptToken}` } });
  const againData = await again.res.json();
  check('刷新后仍能取回成绩', again.res.status === 200 && againData.result?.totalScore === 20 && againData.attempt?.status === 'submitted');
  report.attemptId = started.attempt?.id;
  report.attemptName = '自动验收-流程测试';
}

// 管理员登录：验证安全 Cookie 属性、Origin 校验和后台读取
const loginHeaders = { 'Content-Type': 'application/json', Origin: base };
const login = await fetchTimed(`${base}/api/admin/login`, { method: 'POST', headers: loginHeaders, body: JSON.stringify({ password }) });
const setCookie = login.res.headers.getSetCookie?.()[0] || '';
check('管理员登录成功', login.res.status === 200, `HTTP ${login.res.status}`);
check('管理员 Cookie 带 HttpOnly 与 SameSite=Strict', /HttpOnly/i.test(setCookie) && /SameSite=Strict/i.test(setCookie));
if (base.startsWith('https://')) {
  check('HTTPS 管理会话 Cookie 标记 Secure', /;\s*Secure(?=;|$)/i.test(setCookie), /;\s*Secure(?=;|$)/i.test(setCookie) ? 'Secure present' : 'Secure missing');
} else {
  console.log('SKIP HTTPS Secure 属性检查：当前为本地 HTTP 地址；生产 HTTPS 应启用 Secure。');
}
if (login.res.status === 200) {
  const cookie = setCookie.split(';')[0];
  const overviewRes = await fetchTimed(`${base}/api/admin/overview`, { headers: { Cookie: cookie } });
  check('管理员可读取后台概览（登录态有效）', overviewRes.res.status === 200, `HTTP ${overviewRes.res.status}`);
  const evil = await fetchTimed(`${base}/api/admin/shares`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: 'https://evil.example' }, body: JSON.stringify({ title: 'should-not-create', preset: 'quick' }) });
  check('跨站 Origin 被拒绝', evil.res.status === 403, `HTTP ${evil.res.status}`);
  await fetchTimed(`${base}/api/admin/logout`, { method: 'POST', headers: { Cookie: cookie, Origin: base }, body: '{}' });
}

console.log('\n' + JSON.stringify(report, null, 2));
fs.mkdirSync(path.join(root, 'artifacts'), { recursive: true });
fs.writeFileSync(path.join(root, 'artifacts', 'live-smoke-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');

if (process.argv.includes('--cleanup')) {
  const db = new DatabaseSync(path.join(root, 'data', 'aurum.sqlite'));
  const infoDel = db.prepare('DELETE FROM attempts WHERE name = ?').run('自动验收-流程测试');
  report.cleanup = { deletedAttempts: Number(infoDel.changes) };
  db.close();
  fs.writeFileSync(path.join(root, 'artifacts', 'live-smoke-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log('cleanup:', report.cleanup);
}
