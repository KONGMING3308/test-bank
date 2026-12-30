import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSeedBank } from '../server/bank.js';
import {
  normalizeFreeText, rubricGroupHit, scoreShort, gradeSubmission,
  toParticipantQuestion, sanitizeAnswers, validateAnswerPayload,
} from '../server/scoring.js';

const bank = await loadSeedBank();

test('演示题库完整：50 单选 + 12 简答，满分 220', () => {
  assert.equal(bank.meta.questionCount, 62);
  assert.equal(bank.meta.singleCount, 50);
  assert.equal(bank.meta.shortCount, 12);
  assert.equal(bank.meta.totalScore, 220);
  assert.equal(bank.questions.filter((q) => q.type === 'single').length, 50);
  assert.equal(bank.questions.filter((q) => q.type === 'short').length, 12);
  for (const q of bank.questions) {
    assert.ok(q.id && q.stem && q.score > 0);
    if (q.type === 'single') assert.ok(q.options.some((o) => o.key === q.answer));
    else assert.ok(q.rubric.groups.length > 0);
  }
});

test('全部答对得满分 220：选择题 100 + 简答题参考分 120', () => {
  const answers = {};
  for (const q of bank.questions) {
    if (q.type === 'single') answers[q.id] = q.answer;
    else answers[q.id] = q.referenceAnswer.join('\n');
  }
  const result = gradeSubmission(bank, answers);
  assert.equal(result.totalScore, 220);
  assert.equal(result.maxScore, 220);
  assert.equal(result.percent, 100);
  assert.equal(result.objectiveScore, 100);
  assert.equal(result.objectiveMax, 100);
  assert.equal(result.objectiveCorrect, 50);
  assert.equal(result.shortScore, 120);
  assert.equal(result.shortMax, 120);
  assert.equal(result.answeredCount, 62);
  assert.equal(result.unansweredCount, 0);
  assert.equal(result.review.length, 62);
  for (const item of result.review.filter((r) => r.type === 'short')) {
    assert.equal(item.missedGroups.length, 0);
    assert.ok(item.hitGroups.length > 0);
  }
});

test('空白答卷 0 分，且未答题数统计准确', () => {
  const result = gradeSubmission(bank, {});
  assert.equal(result.totalScore, 0);
  assert.equal(result.objectiveCorrect, 0);
  assert.equal(result.shortScore, 0);
  assert.equal(result.unansweredCount, 62);
  assert.equal(result.answeredCount, 0);
});

test('单选题按标准答案精确给分，不区分大小写；无效选项不计分', () => {
  const q1 = bank.questions.find((q) => q.id === 'mc-01'); // A
  const q2 = bank.questions.find((q) => q.id === 'mc-02'); // B
  const one = gradeSubmission(bank, { 'mc-01': 'a', 'mc-02': 'A' });
  assert.equal(one.objectiveCorrect, 1);
  assert.equal(one.objectiveScore, 2);
  assert.equal(one.review.find((r) => r.questionId === 'mc-01').isCorrect, true);
  assert.equal(one.review.find((r) => r.questionId === 'mc-02').isCorrect, false);
  const sanitized = sanitizeAnswers(bank.questions, { 'mc-01': 'Z', 'mc-02': 'b', unknown: 'A' });
  assert.deepEqual(sanitized, { 'mc-02': 'B' });
  assert.equal(validateAnswerPayload(bank.questions, { 'mc-01': 'A' }).ok, true);
  assert.equal(validateAnswerPayload(bank.questions, { 'mc-01': 1 }).ok, false);
  assert.equal(validateAnswerPayload(bank.questions, []).ok, false);
});

test('简答题按要点参考评分，允许部分得分', () => {
  const q = bank.questions.find((x) => x.id === 'sa-01');
  const full = scoreShort(q, q.referenceAnswer.join('\n'));
  assert.equal(full.score, 10);
  assert.equal(full.missedGroups.length, 0);
  const partial = scoreShort(q, '只写出了示例要点甲，没有写另一个关键词。');
  assert.ok(partial.score > 0 && partial.score < 10, `partial score=${partial.score}`);
  assert.ok(partial.hitGroups.length > 0);
  assert.ok(partial.missedGroups.length > 0);
  const blank = scoreShort(q, '   ');
  assert.equal(blank.score, 0);
  assert.equal(blank.answered, false);
});

test('简答题评分能处理空格、标点、全半角与同义表述', () => {
  const q = bank.questions.find((x) => x.id === 'sa-02');
  const variant = '示例概念一，示例概念二！';
  assert.equal(scoreShort(q, variant).score, 10);
  assert.equal(normalizeFreeText('ＡＢＣ　，！'), 'abc');
  assert.equal(normalizeFreeText('TB-DEMO-001 示例规范'), 'tbdemo001示例规范');
  const g = { concepts: [['示例概念一'], ['示例概念二'], ['示例概念三'], ['示例概念四']], min: 3 };
  assert.equal(rubricGroupHit(g, normalizeFreeText('示例概念一、示例概念二和示例概念四')), true);
  assert.equal(rubricGroupHit(g, normalizeFreeText('只提到示例概念一')), false);
  assert.equal(rubricGroupHit({ any: ['示例标记'] }, normalizeFreeText('设置了示例标记')), true);
});

test('对外题目净化：严禁泄露答案、解析、参考答案与评分规则', () => {
  for (const q of bank.questions) {
    const out = toParticipantQuestion(q, 0);
    for (const forbidden of ['answer', 'explanation', 'referenceAnswer', 'rubric', 'sourcePage', 'sourceNumber']) {
      assert.equal(Object.hasOwn(out, forbidden), false, `${q.id} 泄露字段 ${forbidden}`);
    }
    if (q.type === 'single') {
      assert.equal(out.options.length, 4);
      assert.ok(out.options.every((o) => Object.keys(o).sort().join(',') === 'key,text'));
    } else {
      assert.equal(out.options, undefined);
      assert.ok(out.gradingNote);
    }
    assert.equal(out.id, q.id);
    assert.ok(out.stem.length > 0);
  }
});

test('超长简答提交校验失败；超长文本不会被静默接受', () => {
  const longText = '答'.repeat(3001);
  assert.equal(validateAnswerPayload(bank.questions, { 'sa-01': longText }).ok, false);
  const sanitized = sanitizeAnswers(bank.questions, { 'sa-01': longText });
  assert.equal(sanitized['sa-01'].length, 3000);
});

test('每道简答题的参考答案都能命中全部评分要点获得满分', () => {
  for (const q of bank.questions.filter((x) => x.type === 'short')) {
    const r = scoreShort(q, q.referenceAnswer.join('\n'));
    assert.equal(r.score, q.score, `${q.id} only scored ${r.score}`);
    assert.equal(r.missedGroups.length, 0, `${q.id} missed ${r.missedGroups.join(' / ')}`);
  }
});
