import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { startTestServer, Client, loginAdmin, findForbiddenKeys, TEST_ADMIN_PASSWORD, xlsxBase64, templateBase64 } from './helpers.js';

let ctx;
before(async () => { ctx = await startTestServer(); });
after(async () => { await ctx.close(); });

async function createShare(admin, fields) {
  return admin.post('/api/admin/shares', {
    title: '测试链接',
    preset: 'quick',
    durationMinutes: 10,
    allowRetake: true,
    expiresInDays: 7,
    ...fields,
  });
}

function correctAnswers(bank, exam) {
  const byStem = new Map(bank.questions.map((q) => [q.stem, q]));
  const out = {};
  for (const q of exam.questions) {
    const source = byStem.get(q.stem);
    assert.ok(source, `考试题目在题库中找不到：${q.stem}`);
    out[q.id] = source.type === 'single' ? source.answer : source.referenceAnswer.join('\n');
  }
  return out;
}

test('管理员认证：未授权拒绝、错误密码、Origin 校验、登录态与退出', async () => {
  const client = new Client(ctx.base);
  assert.equal((await client.get('/api/admin/overview')).status, 401);
  assert.equal((await client.get('/api/admin/shares')).data.code, 'ADMIN_UNAUTHORIZED');

  const wrong = await client.post('/api/admin/login', { password: 'not-the-password' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.data.code, 'INVALID_CREDENTIALS');

  const badOrigin = await client.request('/api/admin/login', {
    method: 'POST',
    headers: { Origin: 'https://evil.example' },
    body: { password: TEST_ADMIN_PASSWORD },
  });
  assert.equal(badOrigin.status, 403);
  assert.equal(badOrigin.data.code, 'ORIGIN_NOT_ALLOWED');

  const ok = await client.post('/api/admin/login', { password: TEST_ADMIN_PASSWORD });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.authenticated, true);
  assert.match(client.lastSetCookie, /HttpOnly/i);
  assert.match(client.lastSetCookie, /SameSite=Strict/i);
  assert.match(client.lastSetCookie, /Path=\/api\/admin/i);

  const ses = await client.get('/api/admin/session');
  assert.equal(ses.data.authenticated, true);
  const overview = await client.get('/api/admin/overview');
  assert.equal(overview.status, 200);
  assert.equal(overview.data.bank.questionCount, 62);
  assert.equal(overview.data.bank.totalScore, 220);

  // 已登录但来自非本站的写请求也必须被拒绝
  const evil = await client.request('/api/admin/shares', {
    method: 'POST',
    headers: { Origin: 'https://evil.example' },
    body: { title: '恶意创建', preset: 'quick' },
  });
  assert.equal(evil.status, 403);

  const logout = await client.post('/api/admin/logout', {});
  assert.equal(logout.status, 200);
  assert.equal((await client.get('/api/admin/session')).data.authenticated, false);
  assert.equal((await client.get('/api/admin/overview')).status, 401);
});

test('快速体验完整流程：创建链接→作答→即时得分 20/20→刷新保留结果→后台可查', async () => {
  const admin = await loginAdmin(ctx.base);
  const created = await createShare(admin, { title: '快速流程测试', description: '用于自动化验收的测试链接' });
  assert.equal(created.status, 201);
  const share = created.data.share;
  assert.equal(share.preset, 'quick');
  assert.equal(share.questionCount, 10);
  assert.equal(share.totalScore, 20);
  assert.equal(share.active, true);
  assert.ok(share.token.length >= 20);
  assert.ok(share.url.endsWith(`/s/${share.token}`));
  assert.equal(share.status, 'open');

  const anon = new Client(ctx.base);
  const info = await anon.get(`/api/share/${share.token}`);
  assert.equal(info.status, 200);
  assert.equal(info.data.share.questionCount, 10);
  assert.equal(info.data.share.totalScore, 20);
  assert.equal(info.data.share.hasShort, false);
  assert.equal(info.data.share.questions, undefined);
  assert.deepEqual(findForbiddenKeys(info.data.share), []);

  assert.equal((await anon.post(`/api/share/${share.token}/attempts`, { name: '  ' })).status, 400);
  const start = await anon.post(`/api/share/${share.token}/attempts`, { name: '测试同学A' });
  assert.equal(start.status, 201);
  const { attemptToken, attempt, exam } = start.data;
  assert.equal(attempt.status, 'in_progress');
  assert.ok(attempt.remainingSeconds > 0 && attempt.remainingSeconds <= 600);
  assert.equal(exam.questions.length, 10);
  assert.ok(exam.questions.every((q) => q.type === 'single' && q.options.length === 4));
  assert.deepEqual(findForbiddenKeys(exam), []);
  assert.equal(findForbiddenKeys(start.data, ['answer', 'explanation', 'referenceAnswer', 'rubric', 'sourcePage', 'sourceNumber']).filter((p) => !p.startsWith('$.attemptToken')).length, 0);

  assert.equal((await anon.get('/api/attempts/current')).status, 401);
  assert.equal((await anon.get('/api/attempts/current', { token: 'x'.repeat(40) })).status, 401);

  const correct = correctAnswers(ctx.bank, exam);
  const first = exam.questions[0];
  const saved = await anon.patch('/api/attempts/current', { answers: { [first.id]: correct[first.id] } }, { token: attemptToken });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.ok, true);
  let current = await anon.get('/api/attempts/current', { token: attemptToken });
  assert.equal(current.status, 200);
  assert.equal(current.data.attempt.status, 'in_progress');
  assert.equal(current.data.answers[first.id], correct[first.id]);
  assert.equal(current.data.exam.questions.length, 10);
  assert.deepEqual(findForbiddenKeys(current.data.exam), []);

  const submitted = await anon.post('/api/attempts/current/submit', { answers: correct }, { token: attemptToken });
  assert.equal(submitted.status, 200);
  const result = submitted.data.result;
  assert.equal(result.totalScore, 20);
  assert.equal(result.maxScore, 20);
  assert.equal(result.percent, 100);
  assert.equal(result.objectiveCorrect, 10);
  assert.equal(result.objectiveCount, 10);
  assert.equal(result.shortMax, 0);
  assert.equal(result.review.length, 10);
  assert.ok(result.review.every((item) => item.isCorrect && item.explanation));
  assert.equal(submitted.data.attempt.status, 'submitted');

  // 刷新/重进后取回结果（等价于页面重新加载）
  const again = await anon.get('/api/attempts/current', { token: attemptToken });
  assert.equal(again.status, 200);
  assert.equal(again.data.attempt.status, 'submitted');
  assert.equal(again.data.result.totalScore, 20);
  assert.equal(again.data.result.review.length, 10);

  // 重复提交是幂等的；已提交后不允许再改答案
  const repeat = await anon.post('/api/attempts/current/submit', { answers: {} }, { token: attemptToken });
  assert.equal(repeat.status, 200);
  assert.equal(repeat.data.result.totalScore, 20);
  const patchAfter = await anon.patch('/api/attempts/current', { answers: {} }, { token: attemptToken });
  assert.equal(patchAfter.status, 409);
  assert.equal(patchAfter.data.code, 'ALREADY_SUBMITTED');

  // 管理台能查看成绩列表、答卷详情与 CSV
  const shares = await admin.get('/api/admin/shares');
  const mine = shares.data.shares.find((s) => s.id === share.id);
  assert.equal(mine.submittedCount, 1);
  const list = await admin.get('/api/admin/attempts');
  assert.ok(Number.isInteger(list.data.total) && list.data.total >= list.data.attempts.length);
  const row = list.data.attempts.find((a) => a.name === '测试同学A');
  assert.ok(row);
  assert.equal(row.totalScore, 20);
  assert.equal(row.percent, 100);
  assert.equal(row.shareLabel, '快速流程测试');
  const detail = await admin.get(`/api/admin/attempts/${row.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.result.review.length, 10);
  assert.equal(detail.data.attempt.name, '测试同学A');
  const csv = await admin.get('/api/admin/attempts/export.csv');
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.ok(csv.text.includes('姓名'));
  assert.ok(csv.text.includes('测试同学A'));
  const overview = await admin.get('/api/admin/overview');
  assert.ok(overview.data.stats.submitted >= 1);
  assert.equal(overview.data.stats.averagePercent !== null, true);

  assert.equal((await new Client(ctx.base).get('/api/admin/attempts')).status, 401);
  assert.equal((await new Client(ctx.base).get('/api/admin/bank/export')).status, 401);
});

test('综合卷 62 题：全对得 220 分，简答按参考要点评分并可查看解析', async () => {
  const admin = await loginAdmin(ctx.base);
  const created = await createShare(admin, { title: '综合卷评分测试', preset: 'full', durationMinutes: 45 });
  assert.equal(created.status, 201);
  const share = created.data.share;
  assert.equal(share.questionCount, 62);
  assert.equal(share.totalScore, 220);

  const anon = new Client(ctx.base);
  const start = await anon.post(`/api/share/${share.token}/attempts`, { name: '满分考生' });
  assert.equal(start.status, 201);
  assert.equal(start.data.exam.questions.length, 62);
  assert.equal(start.data.exam.hasShort, true);
  assert.equal(start.data.exam.shortCount, 12);
  assert.ok(start.data.exam.questions.filter((q) => q.type === 'short').every((q) => q.gradingNote && q.referenceAnswer === undefined && q.rubric === undefined));
  assert.deepEqual(findForbiddenKeys(start.data.exam), []);

  const answers = correctAnswers(ctx.bank, start.data.exam);
  const submitted = await anon.post('/api/attempts/current/submit', { answers }, { token: start.data.attemptToken });
  assert.equal(submitted.status, 200);
  const r = submitted.data.result;
  assert.equal(r.totalScore, 220);
  assert.equal(r.maxScore, 220);
  assert.equal(r.percent, 100);
  assert.equal(r.objectiveScore, 100);
  assert.equal(r.objectiveCorrect, 50);
  assert.equal(r.shortScore, 120);
  assert.equal(r.shortMax, 120);
  assert.equal(r.unansweredCount, 0);
  assert.equal(r.review.filter((x) => x.type === 'short').length, 12);
  assert.ok(r.review.filter((x) => x.type === 'short').every((x) => x.referenceAnswer.length > 0 && x.hitGroups.length > 0 && x.missedGroups.length === 0));
});

test('链接生命周期：停用仅阻止新答卷，已开始者可保存并交卷；重新启用恢复；过期与删除', async () => {
  const admin = await loginAdmin(ctx.base);
  const created = await createShare(admin, { title: '生命周期测试', preset: 'quick' });
  const share = created.data.share;
  const anon = new Client(ctx.base);
  const start = await anon.post(`/api/share/${share.token}/attempts`, { name: '生命周期考生' });
  assert.equal(start.status, 201);
  const token = start.data.attemptToken;
  const exam = start.data.exam;
  const answers = correctAnswers(ctx.bank, exam);

  let r = await admin.patch(`/api/admin/shares/${share.id}`, { active: false });
  assert.equal(r.status, 200);
  assert.equal(r.data.share.active, false);
  assert.equal(r.data.share.status, 'disabled');
  assert.equal((await anon.get(`/api/share/${share.token}`)).status, 410);
  assert.equal((await anon.get(`/api/share/${share.token}`)).data.code, 'SHARE_DISABLED');
  assert.equal((await anon.post(`/api/share/${share.token}/attempts`, { name: '新考生' })).status, 410);
  // 管理员停用链接后，已经进入答题页的人仍可读取、保存并正常交卷，不丢失作答。
  assert.equal((await anon.get('/api/attempts/current', { token })).status, 200);
  assert.equal((await anon.patch('/api/attempts/current', { answers }, { token })).status, 200);
  const whileDisabled = await anon.post('/api/attempts/current/submit', { answers }, { token });
  assert.equal(whileDisabled.status, 200);
  assert.equal(whileDisabled.data.result.totalScore, 20);
  assert.equal(whileDisabled.data.attempt.status, 'submitted');

  r = await admin.patch(`/api/admin/shares/${share.id}`, { active: true });
  assert.equal(r.status, 200);
  assert.equal(r.data.share.status, 'open');
  assert.equal((await anon.get(`/api/share/${share.token}`)).status, 200);

  // 让链接过期：新答卷被拒绝；已开始的答卷仍可完成（发布快照独立性）
  const start2 = await anon.post(`/api/share/${share.token}/attempts`, { name: '过期前开始的考生' });
  assert.equal(start2.status, 201);
  const token2 = start2.data.attemptToken;
  ctx.store.db.prepare('UPDATE shares SET expires_at = ? WHERE id = ?').run(new Date(Date.now() - 5000).toISOString(), share.id);
  assert.equal((await anon.get(`/api/share/${share.token}`)).status, 410);
  assert.equal((await anon.get(`/api/share/${share.token}`)).data.code, 'SHARE_EXPIRED');
  assert.equal((await anon.post(`/api/share/${share.token}/attempts`, { name: '过期后的新考生' })).status, 410);
  assert.equal((await anon.get('/api/attempts/current', { token: token2 })).status, 200);

  r = await admin.delete(`/api/admin/shares/${share.id}`);
  assert.equal(r.status, 200);
  assert.equal((await anon.get(`/api/share/${share.token}`)).status, 404);
  assert.equal((await anon.get(`/api/share/${share.token}`)).data.code, 'SHARE_NOT_FOUND');
  assert.equal((await anon.get('/api/attempts/current', { token })).status, 401);
  assert.equal((await anon.get('/api/attempts/current', { token: token2 })).status, 401);
  assert.equal(ctx.store.db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE share_id = ?').get(share.id).n, 0);
});

test('限时答卷：宽限窗口内接受最终答案；超过宽限自动交卷并按已保存答案计分且标记', async () => {
  const admin = await loginAdmin(ctx.base);
  const created = await createShare(admin, { title: '限时自动交卷测试', preset: 'quick', durationMinutes: 1 });
  const share = created.data.share;
  assert.equal(share.durationMinutes, 1);
  const anon = new Client(ctx.base);

  const start1 = await anon.post(`/api/share/${share.token}/attempts`, { name: '自动交卷A' });
  assert.equal(start1.status, 201);
  const exam1 = start1.data.exam;
  const ans1 = correctAnswers(ctx.bank, exam1);
  const q1 = exam1.questions[0];
  assert.equal((await anon.patch('/api/attempts/current', { answers: { [q1.id]: ans1[q1.id] } }, { token: start1.data.attemptToken })).status, 200);
  // 超过 15 秒宽限：GET 自动按已保存的一题结算，并明确标记为超时自动交卷。
  const past = new Date(Date.now() - 30000).toISOString();
  ctx.store.db.prepare('UPDATE attempts SET deadline_at = ? WHERE id = ?').run(past, start1.data.attempt.id);
  const afterExpiry = await anon.get('/api/attempts/current', { token: start1.data.attemptToken });
  assert.equal(afterExpiry.status, 200);
  assert.equal(afterExpiry.data.attempt.status, 'submitted');
  assert.equal(afterExpiry.data.result.totalScore, 2);
  assert.equal(afterExpiry.data.result.answeredCount, 1);
  assert.equal(afterExpiry.data.result.unansweredCount, 9);
  assert.equal(afterExpiry.data.result.autoSubmitted, true);
  assert.equal((await anon.patch('/api/attempts/current', { answers: ans1 }, { token: start1.data.attemptToken })).status, 409);

  // 刚过截止但仍在网络宽限内：最终提交携带的答案应被接受，而不是静默丢弃。
  const start2 = await anon.post(`/api/share/${share.token}/attempts`, { name: '自动交卷B' });
  const pastWithinGrace = new Date(Date.now() - 10000).toISOString();
  ctx.store.db.prepare('UPDATE attempts SET deadline_at = ? WHERE id = ?').run(pastWithinGrace, start2.data.attempt.id);
  assert.equal((await anon.patch('/api/attempts/current', { answers: ans1 }, { token: start2.data.attemptToken })).status, 200);
  const graceSubmit = await anon.post('/api/attempts/current/submit', { answers: ans1 }, { token: start2.data.attemptToken });
  assert.equal(graceSubmit.status, 200);
  assert.equal(graceSubmit.data.result.totalScore, 20);
  assert.equal(graceSubmit.data.result.autoSubmitted, undefined);

  // 超过宽限后的保存/交卷：不再接受迟到的临场答案，按已保存内容结算并标记 autoSubmitted。
  const start3 = await anon.post(`/api/share/${share.token}/attempts`, { name: '超时保存C' });
  ctx.store.db.prepare('UPDATE attempts SET deadline_at = ? WHERE id = ?').run(past, start3.data.attempt.id);
  const expiredSave = await anon.patch('/api/attempts/current', { answers: ans1 }, { token: start3.data.attemptToken });
  assert.equal(expiredSave.status, 409);
  assert.equal(expiredSave.data.code, 'ATTEMPT_EXPIRED');
  const status3 = await anon.get('/api/attempts/current', { token: start3.data.attemptToken });
  assert.equal(status3.data.attempt.status, 'submitted');
  assert.equal(status3.data.result.totalScore, 0);
  assert.equal(status3.data.result.autoSubmitted, true);

  const start4 = await anon.post(`/api/share/${share.token}/attempts`, { name: '超时交卷D' });
  const q4 = start4.data.exam.questions[0];
  const ans4 = correctAnswers(ctx.bank, start4.data.exam);
  await anon.patch('/api/attempts/current', { answers: { [q4.id]: ans4[q4.id] } }, { token: start4.data.attemptToken });
  ctx.store.db.prepare('UPDATE attempts SET deadline_at = ? WHERE id = ?').run(past, start4.data.attempt.id);
  const lateSubmit = await anon.post('/api/attempts/current/submit', { answers: ans4 }, { token: start4.data.attemptToken });
  assert.equal(lateSubmit.status, 200);
  assert.equal(lateSubmit.data.result.totalScore, 2);
  assert.equal(lateSubmit.data.result.autoSubmitted, true);
});

test('输入校验与错误路径：非法字段返回 400/404，不泄露内部异常', async () => {
  const admin = await loginAdmin(ctx.base);
  const cases = [
    { preset: 'nope' },
    { preset: 'quick', title: '' },
    { preset: 'quick', title: 'x'.repeat(81) },
    { preset: 'quick', title: '非法时长', durationMinutes: -1 },
    { preset: 'quick', title: '非法时长2', durationMinutes: 'abc' },
    { preset: 'quick', title: '非法有效期', expiresInDays: 999 },
    { preset: 'quick', title: '非法说明', description: 'x'.repeat(501) },
  ];
  for (const c of cases) {
    const r = await createShare(admin, c);
    assert.equal(r.status, 400, JSON.stringify(c));
    assert.ok(r.data.code);
    assert.equal(typeof r.data.message, 'string');
  }
  assert.equal((await admin.patch('/api/admin/shares/not-a-number', { active: false })).status, 400);
  assert.equal((await admin.patch('/api/admin/shares/999999', { active: false })).status, 404);
  assert.equal((await admin.get('/api/admin/attempts/999999')).status, 404);
  assert.equal((await admin.get('/api/admin/attempts?limit=0')).status, 400);
  assert.equal((await new Client(ctx.base).get('/api/share/short')).status, 404);
  assert.equal((await new Client(ctx.base).get('/api/public/overview')).status, 200);
  assert.equal((await new Client(ctx.base).get('/api/does-not-exist')).status, 404);
  assert.equal((await new Client(ctx.base).get('/api/does-not-exist')).data.code, 'API_NOT_FOUND');

  const anon = new Client(ctx.base);
  const created = await createShare(admin, { title: '参数校验链接', preset: 'quick' });
  const share = created.data.share;
  const longName = await anon.post(`/api/share/${share.token}/attempts`, { name: '名'.repeat(41) });
  assert.equal(longName.status, 400);
  assert.equal(longName.data.code, 'INVALID_NAME');
  const start = await anon.post(`/api/share/${share.token}/attempts`, { name: '校验考生' });
  assert.equal(start.status, 201);
  const invalidAnswers = await anon.patch('/api/attempts/current', { answers: [] }, { token: start.data.attemptToken });
  assert.equal(invalidAnswers.status, 400);
  assert.equal(invalidAnswers.data.code, 'INVALID_ANSWERS');
  const invalidType = await anon.patch('/api/attempts/current', { answers: { [start.data.exam.questions[0].id]: 123 } }, { token: start.data.attemptToken });
  assert.equal(invalidType.status, 400);
  // 不存在的题号被忽略，不作为错误
  const unknown = await anon.patch('/api/attempts/current', { answers: { 'not-a-question': 'A' } }, { token: start.data.attemptToken });
  assert.equal(unknown.status, 200);
});

test('导入题库：Excel 与 JSON、无效文件拒绝、活动题库切换且已发布链接保留快照', async () => {
  const ctx2 = await startTestServer();
  try {
    const admin = await loginAdmin(ctx2.base);
    const anon = new Client(ctx2.base);

    // 先基于种子题库发布一条链接
    const oldShareRes = await createShare(admin, { title: '快照隔离测试', preset: 'full' });
    const oldShare = oldShareRes.data.share;
    assert.equal(oldShare.questionCount, 62);

    // 重新导入平台 Excel 测试夹具：应还原 62 题 / 220 分
    const imported = await admin.post('/api/admin/bank/import', { filename: 'question-bank.xlsx', contentBase64: xlsxBase64() });
    assert.equal(imported.status, 200);
    assert.equal(imported.data.bank.questionCount, 62);
    assert.equal(imported.data.bank.totalScore, 220);
    assert.equal(imported.data.bank.singleCount, 50);
    assert.equal(imported.data.bank.shortCount, 12);
    const fullBankRes = await admin.get('/api/admin/bank');
    assert.equal(fullBankRes.data.bank.questions.length, 62);
    const sa04 = fullBankRes.data.bank.questions.find((q) => q.id === 'sa-04');
    assert.ok(sa04.rubric.groups.length >= 2);
    assert.ok(sa04.rubric.groups.reduce((sum, g) => sum + g.points, 0) >= sa04.score);
    assert.equal(fullBankRes.data.bank.questions.find((q) => q.id === 'mc-01').answer, 'A');

    // 非法文件 / 非法 JSON / 超大文件
    let bad = await admin.post('/api/admin/bank/import', { filename: 'note.txt', contentBase64: 'aGVsbG8=' });
    assert.equal(bad.status, 400);
    assert.equal(bad.data.code, 'BANK_INVALID');
    bad = await admin.post('/api/admin/bank/import', { filename: 'bad.json', contentBase64: Buffer.from('{not json').toString('base64') });
    assert.equal(bad.status, 400);
    bad = await admin.post('/api/admin/bank/import', { filename: 'fake.xlsx', contentBase64: Buffer.from('not a zip').toString('base64') });
    assert.equal(bad.status, 400);
    bad = await admin.post('/api/admin/bank/import', { filename: 'legacy.docx', contentBase64: xlsxBase64() });
    assert.equal(bad.status, 400);
    assert.match(bad.data.message, /DOCX 导入已停用/);
    bad = await admin.post('/api/admin/bank/import', { filename: 'big.json', contentBase64: 'A'.repeat(2 * 1024 * 1024 + 100) });
    assert.equal(bad.status, 400);
    assert.equal((await new Client(ctx2.base).post('/api/admin/bank/import', { filename: 'x.json', contentBase64: 'e30=' })).status, 401);

    // 导入一个自定义 JSON 小题库
    const mini = {
      schemaVersion: 1,
      meta: { title: '自定义小测', subtitle: '导入验收' },
      questions: [
        { id: 't1', type: 'single', stem: '1 + 1 = ?', section: '基础题', options: [{ key: 'A', text: '2' }, { key: 'B', text: '3' }], answer: 'A', score: 5, explanation: '一加一等于二。' },
        { id: 't2', type: 'single', stem: '2 + 2 = ?', section: '基础题', options: [{ key: 'A', text: '3' }, { key: 'B', text: '4' }], answer: 'B', score: 5, explanation: '二加二等于四。' },
        { id: 't3', type: 'short', stem: '请简述示例关键词甲与示例关键词乙的关系。', section: '简答题', score: 10, referenceAnswer: ['示例关键词甲与示例关键词乙相互关联。'], rubric: { groups: [{ label: '提及示例关键词甲', points: 5, any: ['示例关键词甲'] }, { label: '提及示例关键词乙', points: 5, any: ['示例关键词乙'] }] } },
      ],
    };
    const miniImport = await admin.post('/api/admin/bank/import', { filename: 'mini.json', contentBase64: Buffer.from(JSON.stringify(mini)).toString('base64') });
    assert.equal(miniImport.status, 200);
    assert.equal(miniImport.data.bank.questionCount, 3);
    assert.equal(miniImport.data.bank.totalScore, 20);
    assert.equal(miniImport.data.bank.meta.title, '自定义小测');
    assert.equal(miniImport.data.bank.meta.code, '');
    assert.equal(miniImport.data.bank.meta.sections[0].title, '基础题');

    // 旧链接保持原快照，仍能开始并正常作答
    const oldInfo = await anon.get(`/api/share/${oldShare.token}`);
    assert.equal(oldInfo.status, 200);
    assert.equal(oldInfo.data.share.questionCount, 62);
    assert.equal(oldInfo.data.share.totalScore, 220);
    const oldStart = await anon.post(`/api/share/${oldShare.token}/attempts`, { name: '旧链接考生' });
    assert.equal(oldStart.status, 201);
    assert.equal(oldStart.data.exam.questions.length, 62);

    // 新链接使用新导入的题库
    const newShare = await createShare(admin, { title: '自定义小测', preset: 'full', durationMinutes: 15, expiresInDays: 1 });
    assert.equal(newShare.status, 201);
    assert.equal(newShare.data.share.questionCount, 3);
    assert.equal(newShare.data.share.totalScore, 20);
    const newStart = await anon.post(`/api/share/${newShare.data.share.token}/attempts`, { name: '新题库考生' });
    assert.equal(newStart.status, 201);
    assert.equal(newStart.data.exam.questions.length, 3);
    const s3 = newStart.data.exam.questions.find((q) => q.type === 'short');
    assert.ok(s3);
    const submitNew = await anon.post(
      '/api/attempts/current/submit',
      { answers: { t1: 'A', t2: 'B', t3: '示例关键词甲与示例关键词乙相互关联。' } },
      { token: newStart.data.attemptToken },
    );
    assert.equal(submitNew.status, 200);
    assert.equal(submitNew.data.result.totalScore, 20);
    assert.equal(submitNew.data.result.objectiveCorrect, 2);
    assert.equal(submitNew.data.result.shortScore, 10);
    assert.equal(submitNew.data.result.maxScore, 20);

    // 新题库的“快速体验”应只抽 2 道单选（少于 10 道时全部使用）
    const quickShare = await createShare(admin, { title: '小题库快速体验', preset: 'quick' });
    assert.equal(quickShare.status, 201);
    assert.equal(quickShare.data.share.questionCount, 2);
    assert.equal(quickShare.data.share.totalScore, 10);
  } finally {
    await ctx2.close();
  }
});

test('Excel 模板：可下载带示例的 .xlsx；导入后得到 5 单选 + 3 简答 / 40 分，并支持 any 与 concepts 评分', async () => {
  const ctx3 = await startTestServer();
  try {
    const admin = await loginAdmin(ctx3.base);

    // 模板下载接口需要管理员会话，返回真正的 XLSX 文件
    const templateRes = await fetch(`${ctx3.base}/api/admin/bank/template`, { headers: { Cookie: admin.cookie } });
    assert.equal(templateRes.status, 200);
    assert.match(templateRes.headers.get('content-type') || '', /spreadsheetml\.sheet/);
    const templateBytes = Buffer.from(await templateRes.arrayBuffer());
    assert.ok(templateBytes.length > 5000);
    assert.equal(templateBytes[0], 0x50);
    assert.equal(templateBytes[1], 0x4b);
    assert.equal((await new Client(ctx3.base).get('/api/admin/bank/template')).status, 401);

    // 用模板内的示例行直接导入（示例是合成数据，非真实题库）
    const imported = await admin.post('/api/admin/bank/import', {
      filename: 'test-bank-import-template.xlsx',
      contentBase64: templateBase64(),
    });
    assert.equal(imported.status, 200, imported.text);
    assert.equal(imported.data.bank.questionCount, 8);
    assert.equal(imported.data.bank.singleCount, 5);
    assert.equal(imported.data.bank.shortCount, 3);
    assert.equal(imported.data.bank.totalScore, 40);
    assert.equal(imported.data.bank.meta.title, '示例题库（Excel 导入演示）');

    const bankRes = await admin.get('/api/admin/bank');
    const loaded = bankRes.data.bank;
    const sa2 = loaded.questions.find((q) => q.id === 'sa-02');
    assert.ok(sa2.rubric.groups.some((g) => Array.isArray(g.concepts) && g.min === 3));
    assert.ok(sa2.rubric.groups.some((g) => Array.isArray(g.any)));

    // 新链接基于导入后的模板题库；全部按参考答案作答应得 40/40
    const created = await createShare(admin, { title: 'Excel 模板示例', preset: 'full', durationMinutes: 15 });
    assert.equal(created.status, 201);
    assert.equal(created.data.share.questionCount, 8);
    assert.equal(created.data.share.totalScore, 40);
    const anon = new Client(ctx3.base);
    const start = await anon.post(`/api/share/${created.data.share.token}/attempts`, { name: '模板考生' });
    assert.equal(start.status, 201);
    const answers = correctAnswers(loaded, start.data.exam);
    const submit = await anon.post('/api/attempts/current/submit', { answers }, { token: start.data.attemptToken });
    assert.equal(submit.status, 200);
    assert.equal(submit.data.result.totalScore, 40);
    assert.equal(submit.data.result.objectiveScore, 10);
    assert.equal(submit.data.result.shortScore, 30);
    assert.equal(submit.data.result.shortMax, 30);

    // concepts 组必须至少命中 min 组；只写一个概念时应少得该组的分
    const start2 = await anon.post(`/api/share/${created.data.share.token}/attempts`, { name: '概念部分命中' });
    const partial = { ...answers, 'sa-02': '只写出了示例概念甲和示例概念乙，还提到示例目标。' };
    const sub2 = await anon.post('/api/attempts/current/submit', { answers: partial }, { token: start2.data.attemptToken });
    assert.equal(sub2.status, 200);
    // sa-02：第一组（6 分）需命中至少 3 个概念，只命中 2 个 → 0；第二组 4 分命中 → 4 分
    assert.equal(sub2.data.result.shortScore, 30 - 10 + 4);
  } finally {
    await ctx3.close();
  }
});

test('限流分桶：答题凭证与管理员会话各自独立；回环代理后的匿名 IP 仍被限制', async () => {
  const limited = await startTestServer({ disableRateLimit: false, configOverrides: { rateLimits: { apiMax: 5 } } });
  try {
    const admin = await loginAdmin(limited.base); // IP 桶第 1 次
    const created = await createShare(admin, { title: '限流分桶测试', preset: 'quick' }); // admin 桶，不占 IP
    assert.equal(created.status, 201);

    const anon = new Client(limited.base);
    const a = await anon.post(`/api/share/${created.data.share.token}/attempts`, { name: '限流A' }); // IP 第 2 次
    const b = await anon.post(`/api/share/${created.data.share.token}/attempts`, { name: '限流B' }); // IP 第 3 次
    assert.equal(a.status, 201);
    assert.equal(b.status, 201);

    // 答题者 A 单独用满自己的 5 次 API 桶，不影响答题者 B。
    for (let i = 0; i < 5; i += 1) {
      assert.equal((await anon.get('/api/attempts/current', { token: a.data.attemptToken })).status, 200);
    }
    assert.equal((await anon.get('/api/attempts/current', { token: a.data.attemptToken })).status, 429);
    assert.equal((await anon.get('/api/attempts/current', { token: b.data.attemptToken })).status, 200);

    // 匿名回环 IP 桶仍有额度：第 4、5 次成功，第 6 次被限流。说明已认证请求没有挤占公共 IP 桶。
    assert.equal((await anon.get('/api/health')).status, 200); // IP 第 4 次
    assert.equal((await anon.get('/api/public/overview')).status, 200); // IP 第 5 次
    const hit = await anon.get('/api/health'); // IP 第 6 次
    assert.equal(hit.status, 429);
    assert.equal(hit.data.code, 'TOO_MANY_REQUESTS');
  } finally {
    await limited.close();
  }
});

test('HTTPS 公开地址下，非本机主机的管理员 Cookie 强制带 Secure 属性', async () => {
  const secureCtx = await startTestServer({ configOverrides: { publicBaseUrl: 'https://quiz.example.test' } });
  try {
    const port = Number(new URL(secureCtx.base).port);
    const result = await new Promise((resolve, reject) => {
      const body = JSON.stringify({ password: TEST_ADMIN_PASSWORD });
      const req = http.request({
        hostname: '127.0.0.1',
        port,
        path: '/api/admin/login',
        method: 'POST',
        headers: { Host: 'quiz.example.test', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { text += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
      });
      req.on('error', reject);
      req.end(body);
    });
    assert.equal(result.status, 200);
    const raw = result.headers['set-cookie'] || [];
    const line = Array.isArray(raw) ? raw.join('\n') : String(raw);
    assert.match(line, /;\s*Secure/i);
    assert.match(line, /HttpOnly/i);
    assert.match(line, /SameSite=Strict/i);
  } finally {
    await secureCtx.close();
  }
});
