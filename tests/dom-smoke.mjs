/**
 * 轻量 DOM 交互冒烟：在 happy-dom 里真实挂载 React 组件、拦截 fetch、模拟点击/键盘。
 * 仅用于本地验收，不属于生产依赖。
 */
import fs from 'node:fs';
import { createServer } from 'vite';

const { Window } = await import('happy-dom');
const dom = new Window({ url: 'http://127.0.0.1:8787/admin' });
const assign = (name, value) => { try { Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); } catch { /* ignore */ } };
assign('window', dom);
assign('document', dom.document);
assign('navigator', dom.navigator);
assign('HTMLElement', dom.HTMLElement);
assign('HTMLInputElement', dom.HTMLInputElement);
assign('HTMLTextAreaElement', dom.HTMLTextAreaElement);
assign('HTMLButtonElement', dom.HTMLButtonElement);
assign('Node', dom.Node);
assign('Event', dom.Event);
assign('KeyboardEvent', dom.KeyboardEvent);
assign('MouseEvent', dom.MouseEvent);
assign('sessionStorage', dom.sessionStorage);
assign('localStorage', dom.localStorage);
assign('requestAnimationFrame', (cb) => setTimeout(() => cb(Date.now()), 16));
assign('cancelAnimationFrame', (id) => clearTimeout(id));
if (!dom.matchMedia) dom.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
if (!dom.scrollTo) dom.scrollTo = () => {};
dom.scrollTo = () => {};
dom.HTMLElement.prototype.scrollIntoView = () => {};
dom.HTMLElement.prototype.getClientRects = dom.HTMLElement.prototype.getClientRects || (() => [{ width: 100, height: 30 }]);
// happy-dom 的 elementsFromPoint 等不影响；Modal 的 getClientRects 用于焦点检测。
dom.HTMLElement.prototype.getClientRects = function () { return this.isConnected ? [{ width: 100, height: 30 }] : []; };
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { act } = React;
const bank = JSON.parse(fs.readFileSync('seed/bank.json', 'utf8'));
const fetchCalls = [];
let shareCounter = 1;
const shares = [
  { id: 10, token: 'tok_existing', url: 'https://example.test/s/tok_existing', label: '示例题库 · 快速体验', preset: 'quick', description: '体验', questionCount: 10, totalScore: 20, durationMinutes: 10, expiresAt: '2027-01-01T00:00:00.000Z', active: true, expired: false, status: 'open', allowRetake: true, createdAt: '2026-12-24T00:00:00.000Z', attemptsCount: 3, submittedCount: 1 },
];
const attempts = [
  { id: 5, name: '很长的姓名用来验证表格是否会被撑开很长很长很长很长', shareId: 10, shareLabel: '示例题库 · 快速体验', startedAt: '2026-12-24T01:00:00.000Z', submittedAt: '2026-12-24T01:05:00.000Z', durationSeconds: 300, totalScore: 20, maxScore: 20, percent: 100, objectiveScore: 20, objectiveMax: 20, objectiveCorrect: 10, objectiveCount: 10, shortScore: 0, shortMax: 0 },
];

globalThis.fetch = async (url, opts = {}) => {
  const method = (opts.method || 'GET').toUpperCase();
  const path = String(url);
  fetchCalls.push(`${method} ${path}`);
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  if (path === '/api/admin/session') return json({ authenticated: true, publicBaseUrl: 'https://example.test' });
  if (path === '/api/admin/overview') return json({ bank: { questionCount: 62, totalScore: 220, singleCount: 50, shortCount: 12, meta: bank.meta }, stats: { shares: shares.length, activeShares: 1, submitted: 205, attempts: 208, averagePercent: 100 } });
  if (path === '/api/admin/bank') return json({ bank, id: 1, importedAt: '2026-12-24T00:00:00.000Z' });
  if (path === '/api/admin/shares' && method === 'GET') return json({ shares });
  if (path.startsWith('/api/admin/attempts?') && method === 'GET') return json({ attempts, total: 205 });
  if (path === '/api/admin/shares' && method === 'POST') {
    const body = JSON.parse(opts.body || '{}');
    const s = { id: 10 + shareCounter, token: `tok_new_${shareCounter}`, url: `https://example.test/s/tok_new_${shareCounter}`, label: body.title, preset: body.preset, description: body.description, questionCount: 10, totalScore: 20, durationMinutes: body.durationMinutes, expiresAt: '2027-01-01T00:00:00.000Z', active: true, expired: false, status: 'open', allowRetake: body.allowRetake, createdAt: '2026-12-24T00:00:00.000Z', attemptsCount: 0, submittedCount: 0 };
    shares.push(s); shareCounter += 1;
    return json({ share: s }, 201);
  }
  if (path === '/api/attempts/current' && method === 'PATCH') return json({ ok: true, savedAt: new Date().toISOString() });
  if (path.startsWith('/api/share/')) return json({ share: { title: '测试', description: '', questionCount: 10, totalScore: 20, durationMinutes: 10, allowRetake: true, hasShort: false, singleCount: 10, shortCount: 0, expiresAt: null } });
  return json({ code: 'NOT_MOCKED', message: `未模拟：${method} ${path}` }, 404);
};

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function assert(cond, msg) { if (!cond) throw new Error(`ASSERT: ${msg}`); console.log('PASS', msg); }
function click(el) { el.dispatchEvent(new dom.MouseEvent('click', { bubbles: true, cancelable: true })); }

const vite = await createServer({ root: process.cwd(), appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, watch: null } });
let adminRoot; let quizRoot;
try {
  const { default: Admin } = await vite.ssrLoadModule('/src/pages/Admin.jsx');
  const adminContainer = document.createElement('div');
  document.body.appendChild(adminContainer);
  adminRoot = createRoot(adminContainer);
  await act(async () => { adminRoot.render(React.createElement(Admin)); await sleep(80); });
  const adminText = () => adminContainer.textContent;
  assert(adminText().includes('测评控制台'), '管理员登录态挂载后渲染出测评控制台');
  assert(adminText().includes('示例题库 · 快速体验'), '链接列表渲染');
  assert(adminText().includes('其中开放中 1 条'), '概览统计渲染');

  // 切换到成绩记录 tab：205 总数 + 仅显示最近一条的说明。
  const attemptsTab = adminContainer.querySelector('#admin-tab-attempts');
  assert(attemptsTab, '成绩记录 tab 具备 id');
  assert(attemptsTab.getAttribute('aria-controls') === 'admin-panel-attempts', 'tab 具备 aria-controls');
  await act(async () => { click(attemptsTab); await sleep(30); });
  assert(adminText().includes('共 205 份已提交答卷'), '成绩记录显示真实总数 205');
  assert(adminText().includes('当前显示最近 1 份'), '成绩记录提示当前仅显示最近 N 份');

  // 切回链接 tab，点击停用 -> 应弹出确认且默认焦点在取消。
  const sharesTab = adminContainer.querySelector('#admin-tab-shares');
  await act(async () => { click(sharesTab); await sleep(30); });
  const stopBtn = Array.from(adminContainer.querySelectorAll('.share-actions button')).find((b) => b.textContent.includes('停用'));
  assert(stopBtn, '找到停用按钮');
  await act(async () => { click(stopBtn); await sleep(60); });
  assert(document.body.textContent.includes('停用这条链接？'), '停用前出现确认弹窗');
  assert(document.activeElement?.textContent?.includes('取消'), '停用确认弹窗默认焦点在安全的取消按钮');

  // 点取消，然后打开创建链接弹窗验证空时长校验。
  const cancelBtn = Array.from(document.querySelectorAll('.modal-card .confirm-actions button')).find((b) => b.textContent.trim() === '取消');
  await act(async () => { click(cancelBtn); await sleep(40); });
  const newBtn = adminContainer.querySelector('.admin-heading .btn-gold');
  await act(async () => { click(newBtn); await sleep(60); });
  assert(document.body.textContent.includes('生成答题链接'), '创建链接弹窗打开');
  const durationInput = document.querySelector('#share-duration');
  const originalDuration = durationInput.value;
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(durationInput, '');
    durationInput.dispatchEvent(new dom.Event('input', { bubbles: true }));
    await sleep(20);
  });
  const form = document.querySelector('.create-form');
  await act(async () => { form.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true })); await sleep(30); });
  assert(document.body.textContent.includes('请填写答题时长；如果确实不限时，请填 0。'), '时长清空时明确报错而不是静默不限时');
  assert(!fetchCalls.some((c) => c.includes('POST /api/admin/shares')), '空时长没有发出创建请求');

  // 改回有效时长并提交，模拟创建成功。
  await act(async () => {
    setter.call(durationInput, originalDuration);
    durationInput.dispatchEvent(new dom.Event('input', { bubbles: true }));
    await sleep(20);
    form.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }));
    await sleep(80);
  });
  assert(fetchCalls.includes('POST /api/admin/shares'), '有效表单成功发出创建请求');
  assert(document.body.textContent.includes('答题链接已生成'), '创建成功界面渲染');

  // ---------- QuizScreen 交互 ----------
  document.body.innerHTML = '';
  const { default: QuizScreen } = await vite.ssrLoadModule('/src/QuizScreen.jsx');
  const exam = {
    title: '交互冒烟测试', allowRetake: false, durationMinutes: 10, totalScore: 12,
    questions: [
      { id: 'q1', type: 'single', section: '单选题', stem: '第一题：单选题干', score: 2, options: [{ key: 'A', text: '选项甲' }, { key: 'B', text: '选项乙' }, { key: 'C', text: '选项丙' }, { key: 'D', text: '选项丁' }] },
      { id: 'q2', type: 'short', section: '简答题', stem: '第二题：简答题干', score: 10, gradingNote: '参考评分，不替代人工阅卷。' },
    ],
  };
  const attempt = { id: 1, name: '测试员', status: 'in_progress', startedAt: new Date().toISOString(), deadlineAt: new Date(Date.now() + 61000).toISOString(), submittedAt: null, lastSavedAt: null, remainingSeconds: 61 };
  const quizContainer = document.createElement('div');
  document.body.appendChild(quizContainer);
  quizRoot = createRoot(quizContainer);
  let submittedCount = 0;
  await act(async () => {
    quizRoot.render(React.createElement(QuizScreen, { session: { exam, attempt, token: 'x'.repeat(32), answers: {} }, onSubmitted: () => { submittedCount += 1; }, onFatal: () => {} }));
    await sleep(100);
  });
  const optionButtons = Array.from(quizContainer.querySelectorAll('.option-card'));
  assert(optionButtons.length === 4, '单选题渲染 4 个选项');
  assert(optionButtons[0].getAttribute('tabindex') === '0' && optionButtons[1].getAttribute('tabindex') === '-1', '未选时只有第一个选项可 Tab 进入');
  optionButtons[0].focus();
  await act(async () => {
    optionButtons[0].dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    await sleep(40);
  });
  assert(quizContainer.querySelectorAll('.option-card')[1].getAttribute('aria-checked') === 'true', '方向键在单选组内移动并选中下一项');
  assert(document.activeElement === quizContainer.querySelectorAll('.option-card')[1], '方向键移动后焦点跟随选项');
  assert(quizContainer.querySelector('h1.question-stem').textContent === '第一题：单选题干', '焦点在选项组内按方向键不会切题');

  // 聚焦题干后按全局 ArrowRight，应切到第 2 题并把焦点移到题干。
  quizContainer.querySelector('h1.question-stem').focus();
  await act(async () => {
    dom.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    await sleep(80);
  });
  assert(quizContainer.querySelector('h1.question-stem').textContent === '第二题：简答题干', '全局 → 快捷键切换到下一题');
  assert(document.activeElement === quizContainer.querySelector('h1.question-stem'), '切题后焦点移动到新题题干');
  const textarea = quizContainer.querySelector('textarea.short-textarea');
  assert(textarea, '简答题渲染 textarea');
  textarea.focus();
  await act(async () => {
    textarea.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    await sleep(30);
  });
  assert(quizContainer.querySelector('h1.question-stem').textContent === '第二题：简答题干', '焦点在文本框时 ←→ 不会被全局切题拦截');
  const taSetter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value').set;
  await act(async () => {
    taSetter.call(textarea, '这是我的简答作答。');
    textarea.dispatchEvent(new dom.Event('input', { bubbles: true }));
    await sleep(650);
  });
  assert(fetchCalls.some((c) => c === 'PATCH /api/attempts/current'), '输入简答后自动保存发出 PATCH');
  assert(quizContainer.textContent.includes('已回答') || quizContainer.textContent.includes('已作答'), '作答状态更新');
  await sleep(1200);
  assert(Boolean(quizContainer.querySelector('.time-warning-banner')), '剩余不足 1 分钟时显示低余量提醒横幅');
  console.log('DOM SMOKE OK', 'submitted', submittedCount);
} catch (err) {
  console.error('DOM SMOKE FAILURE', err);
  process.exitCode = 1;
} finally {
  try { await act(async () => { quizRoot?.unmount(); adminRoot?.unmount(); }); } catch { /* ignore */ }
  await vite.close();
  await dom.happyDOM.close();
}
