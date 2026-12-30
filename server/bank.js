/** 题库格式验证与规范化。所有导入与种子数据都会经过这里。 */

export class BankValidationError extends Error {}

const MAX_TEXT = 5000;
const MAX_SHORT_ANSWER = 8000;

function asString(value, fallback = '') {
  return typeof value === 'string' ? value.trim() : fallback;
}

function fail(message) {
  throw new BankValidationError(message);
}

function normKey(value) {
  return asString(value).toUpperCase();
}

export function summarizeBank(bank) {
  return {
    schemaVersion: bank.schemaVersion,
    meta: bank.meta,
    questionCount: bank.meta.questionCount,
    totalScore: bank.meta.totalScore,
    singleCount: bank.meta.singleCount,
    shortCount: bank.meta.shortCount,
  };
}

/**
 * 规范化外部 JSON 题库。抛出 BankValidationError，方便 API 返回可读的 400。
 * 返回对象的 meta 计数与总分始终以题目重新计算的结果为准。
 */
export function normalizeBank(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('题库必须是一个 JSON 对象');
  if (!Array.isArray(input.questions) || input.questions.length === 0) fail('题库必须包含非空的 questions 数组');
  if (input.questions.length > 500) fail('题库题目数量不能超过 500 道');
  const inMeta = input.meta && typeof input.meta === 'object' ? input.meta : {};
  const title = asString(inMeta.title ?? input.title) || '未命名题库';
  if (title.length > 120) fail('题库标题不能超过 120 个字符');

  const questions = [];
  const ids = new Set();
  for (let i = 0; i < input.questions.length; i += 1) {
    const raw = input.questions[i];
    if (!raw || typeof raw !== 'object') fail(`第 ${i + 1} 题格式不正确`);
    let id = asString(raw.id) || `q-${String(i + 1).padStart(2, '0')}`;
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) fail(`第 ${i + 1} 题的 id 仅允许字母、数字、下划线和连字符`);
    if (ids.has(id)) fail(`题号 id 重复：${id}`);
    ids.add(id);

    const type = raw.type === 'single' || raw.type === 'short' ? raw.type : null;
    if (!type) fail(`第 ${i + 1} 题 type 必须是 single 或 short`);
    const stem = asString(raw.stem);
    if (!stem || stem.length > MAX_TEXT) fail(`第 ${i + 1} 题题干不能为空且不能超过 ${MAX_TEXT} 字符`);
    const score = Number(raw.score);
    if (!Number.isFinite(score) || score <= 0 || score > 1000) fail(`第 ${i + 1} 题分值必须是 0–1000 的正数`);

    const base = {
      id,
      type,
      section: asString(raw.section) || (type === 'short' ? '简答题' : '未分类'),
      stem,
      score,
      sourcePage: asString(raw.sourcePage).slice(0, 40),
    };
    if (Number.isInteger(raw.sourceNumber)) base.sourceNumber = raw.sourceNumber;

    if (type === 'single') {
      let options = raw.options;
      if (!Array.isArray(options)) fail(`第 ${i + 1} 题缺少 options 数组`);
      if (options.length < 2 || options.length > 8) fail(`第 ${i + 1} 题选项数量必须在 2–8 个之间`);
      const seenKeys = new Set();
      options = options.map((option, j) => {
        let key;
        let text;
        if (typeof option === 'string') {
          key = String.fromCharCode(65 + j);
          text = option.trim();
        } else if (option && typeof option === 'object') {
          key = normKey(option.key) || String.fromCharCode(65 + j);
          text = asString(option.text);
        } else {
          fail(`第 ${i + 1} 题第 ${j + 1} 个选项格式不正确`);
        }
        if (!/^[A-H]$/.test(key) || text.length === 0 || text.length > 2000) fail(`第 ${i + 1} 题的选项格式不正确`);
        if (seenKeys.has(key)) fail(`第 ${i + 1} 题选项字母重复`);
        seenKeys.add(key);
        return { key, text };
      });
      const answer = normKey(raw.answer);
      if (!seenKeys.has(answer)) fail(`第 ${i + 1} 题的标准答案不在选项中`);
      base.options = options;
      base.answer = answer;
      base.explanation = asString(raw.explanation).slice(0, MAX_TEXT);
    } else {
      const refs = (Array.isArray(raw.referenceAnswer) ? raw.referenceAnswer : [raw.referenceAnswer])
        .map((x) => asString(x))
        .filter(Boolean);
      if (!refs.length) fail(`第 ${i + 1} 题缺少参考答案`);
      if (refs.join('\n').length > MAX_SHORT_ANSWER) fail(`第 ${i + 1} 题参考答案过长`);
      const groups = raw.rubric?.groups;
      if (!Array.isArray(groups) || groups.length === 0) fail(`第 ${i + 1} 题缺少评分要点 rubric.groups`);
      const cleanGroups = groups.map((group, gi) => {
        if (!group || typeof group !== 'object') fail(`第 ${i + 1} 题的第 ${gi + 1} 条评分要点格式不正确`);
        const label = asString(group.label);
        const points = Number(group.points);
        if (!label || label.length > 200) fail(`第 ${i + 1} 题的第 ${gi + 1} 条评分要点缺少标签`);
        if (!Number.isFinite(points) || points <= 0 || points > score) fail(`第 ${i + 1} 题的第 ${gi + 1} 条评分要点分值不正确`);
        if (Array.isArray(group.any)) {
          const any = group.any.map(asString).filter(Boolean);
          if (!any.length) fail(`第 ${i + 1} 题的第 ${gi + 1} 条评分要点未配置关键词`);
          return { label, points, any };
        }
        if (Array.isArray(group.concepts)) {
          const concepts = group.concepts
            .filter(Array.isArray)
            .map((alts) => alts.map(asString).filter(Boolean))
            .filter((alts) => alts.length > 0);
          if (!concepts.length) fail(`第 ${i + 1} 题的第 ${gi + 1} 条评分要点未配置关键词`);
          const need = group.min == null ? concepts.length : Number(group.min);
          if (!Number.isInteger(need) || need < 1 || need > concepts.length) fail(`第 ${i + 1} 题的第 ${gi + 1} 条评分要点的 min 配置不正确`);
          return { label, points, concepts, min: need };
        }
        fail(`第 ${i + 1} 题的第 ${gi + 1} 条评分要点必须提供 any 或 concepts`);
      });
      const totalPoints = cleanGroups.reduce((sum, group) => sum + group.points, 0);
      if (totalPoints < score - 0.001) fail(`第 ${i + 1} 题评分要点总分（${totalPoints}）低于题目分值（${score}）`);
      base.referenceAnswer = refs;
      base.gradingNote = asString(raw.gradingNote) || '简答题按知识要点参考评分，不替代人工阅卷。';
      base.rubric = { note: asString(raw.rubric?.note) || '按关键要点参考评分。', groups: cleanGroups };
    }
    questions.push(base);
  }

  const singleQuestions = questions.filter((q) => q.type === 'single');
  const sections = [];
  for (const q of singleQuestions) {
    if (!sections.length || sections[sections.length - 1].title !== q.section) {
      sections.push({ title: q.section, questionIds: [] });
    }
    sections[sections.length - 1].questionIds.push(q.id);
  }
  const totalScore = Math.round(questions.reduce((sum, q) => sum + q.score, 0) * 100) / 100;
  const meta = {
    title,
    subtitle: asString(inMeta.subtitle) || '在线知识测评',
    code: asString(inMeta.code).slice(0, 80),
    revision: asString(inMeta.revision).slice(0, 40),
    firstPublished: asString(inMeta.firstPublished).slice(0, 40),
    issuer: asString(inMeta.issuer).slice(0, 200),
    source: asString(inMeta.source).slice(0, 200),
    sourceQuestionBank: asString(inMeta.sourceQuestionBank).slice(0, 200),
    rubricVersion: Number.isInteger(inMeta.rubricVersion) ? inMeta.rubricVersion : 1,
    totalScore,
    questionCount: questions.length,
    singleCount: singleQuestions.length,
    shortCount: questions.length - singleQuestions.length,
    sections,
  };
  return { schemaVersion: 1, meta, questions };
}

/** 读取种子题库（已合并评分要点）。 */
export async function loadSeedBank() {
  const fs = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const path = await import('node:path');
  const here = path.dirname(fileURLToPath(import.meta.url));
  const file = path.resolve(here, '..', 'seed', 'bank.json');
  return normalizeBank(JSON.parse(fs.readFileSync(file, 'utf8')));
}

export function freshBankMeta(bank) {
  return { ...bank.meta };
}
