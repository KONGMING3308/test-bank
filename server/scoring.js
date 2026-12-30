/**
 * 评分与答案净化。
 * 安全约束：给答题者的数据永远不包含 answer / referenceAnswer / rubric / explanation。
 */

export const CHOICE_KEYS = ['A', 'B', 'C', 'D'];

/** 统一全半角、大小写，并去除空白、标点与符号，便于中文短语包含匹配。 */
export function normalizeFreeText(input) {
  if (typeof input !== 'string') return '';
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\p{S}\s]+/gu, '');
}

/** 判断一条评分要点是否被作答命中。 */
export function rubricGroupHit(group, normalizedText) {
  if (!group || !normalizedText) return false;
  if (Array.isArray(group.any)) {
    return group.any.some((term) => normalizedText.includes(normalizeFreeText(term)));
  }
  if (Array.isArray(group.concepts)) {
    const matched = group.concepts.filter((alternatives) =>
      alternatives.some((term) => normalizedText.includes(normalizeFreeText(term))),
    );
    const need = Number.isInteger(group.min) ? Math.max(1, group.min) : group.concepts.length;
    return matched.length >= need;
  }
  return false;
}

/** 规则型简答题参考评分：按命中要点累加分数，并截断到题目分值。 */
export function scoreShort(question, response) {
  const normalized = normalizeFreeText(response);
  const groups = question?.rubric?.groups ?? [];
  const maxScore = Number(question?.score) || 0;
  if (!normalized) {
    return {
      score: 0,
      maxScore,
      hitGroups: [],
      missedGroups: groups.map((group) => group.label),
      answered: false,
    };
  }
  let raw = 0;
  const hitGroups = [];
  const missedGroups = [];
  for (const group of groups) {
    if (rubricGroupHit(group, normalized)) {
      raw += Number(group.points) || 0;
      hitGroups.push(group.label);
    } else {
      missedGroups.push(group.label);
    }
  }
  const score = Math.min(maxScore, Math.round(raw * 100) / 100);
  return { score, maxScore, hitGroups, missedGroups, answered: true };
}

/** 只返回答题所需字段，绝不带正确答案、解析或评分规则。 */
export function toParticipantQuestion(question, index) {
  const item = {
    id: question.id,
    number: index + 1,
    type: question.type,
    section: question.section,
    stem: question.stem,
    score: question.score,
  };
  if (question.type === 'single') {
    item.options = question.options.map((option) => ({ key: option.key, text: option.text }));
  } else {
    item.gradingNote = question.gradingNote || '简答题按知识要点参考评分，不替代人工阅卷。';
  }
  return item;
}

/** 过滤并规整提交的答案，只保留本题快照内存在的题号。 */
export function sanitizeAnswers(questions, rawAnswers) {
  const clean = {};
  if (!rawAnswers || typeof rawAnswers !== 'object' || Array.isArray(rawAnswers)) return clean;
  for (const question of questions) {
    if (!Object.prototype.hasOwnProperty.call(rawAnswers, question.id)) continue;
    const value = rawAnswers[question.id];
    if (question.type === 'single') {
      if (typeof value !== 'string') continue;
      const key = value.trim().toUpperCase();
      if (question.options.some((option) => option.key === key)) clean[question.id] = key;
    } else if (question.type === 'short') {
      if (typeof value !== 'string') continue;
      const text = value.replace(/\r\n/g, '\n').trim();
      if (text.length > 0) clean[question.id] = text.slice(0, 3000);
    }
  }
  return clean;
}

/** 检查导入的答案对象是否超限，提示调用方返回 400。 */
export function validateAnswerPayload(questions, rawAnswers) {
  if (rawAnswers == null) return { ok: true };
  if (typeof rawAnswers !== 'object' || Array.isArray(rawAnswers)) {
    return { ok: false, error: '答案格式不正确' };
  }
  const allowed = new Set(questions.map((q) => q.id));
  for (const [id, value] of Object.entries(rawAnswers)) {
    if (!allowed.has(id)) continue; // 未知题号会被忽略，不构成错误
    const q = questions.find((x) => x.id === id);
    if (q.type === 'single') {
      if (typeof value !== 'string') return { ok: false, error: '单选题答案必须为选项字母' };
    } else {
      if (typeof value !== 'string') return { ok: false, error: '简答题答案必须为文本' };
      if (value.length > 3000) return { ok: false, error: '单道简答题答案不能超过 3000 字' };
    }
  }
  return { ok: true };
}

/**
 * 整卷评分：选择题按标准答案给分；简答题按 rubric 要点给出参考分。
 * @param {{questions: object[]}} snapshot
 * @param {Record<string, string>} rawAnswers
 */
export function gradeSubmission(snapshot, rawAnswers) {
  const answers = sanitizeAnswers(snapshot.questions, rawAnswers);
  let totalScore = 0;
  let maxScore = 0;
  let objectiveScore = 0;
  let objectiveMax = 0;
  let objectiveCorrect = 0;
  let objectiveCount = 0;
  let shortScore = 0;
  let shortMax = 0;
  let answeredCount = 0;
  let unansweredCount = 0;

  const review = snapshot.questions.map((q, index) => {
    maxScore += q.score;
    const given = Object.prototype.hasOwnProperty.call(answers, q.id) ? answers[q.id] : null;

    if (q.type === 'single') {
      objectiveCount += 1;
      objectiveMax += q.score;
      const isCorrect = given === q.answer;
      if (given !== null) answeredCount += 1;
      else unansweredCount += 1;
      if (isCorrect) {
        objectiveCorrect += 1;
        objectiveScore += q.score;
      }
      totalScore += isCorrect ? q.score : 0;
      return {
        questionId: q.id,
        number: index + 1,
        sourceNumber: q.sourceNumber,
        type: 'single',
        section: q.section,
        stem: q.stem,
        options: q.options,
        yourAnswer: given,
        correctAnswer: q.answer,
        isCorrect,
        answered: given !== null,
        score: isCorrect ? q.score : 0,
        maxScore: q.score,
        explanation: q.explanation || '',
        sourcePage: q.sourcePage || '',
      };
    }

    shortMax += q.score;
    const text = given ?? '';
    const ev = scoreShort(q, text);
    if (ev.answered) answeredCount += 1;
    else unansweredCount += 1;
    shortScore += ev.score;
    totalScore += ev.score;
    return {
      questionId: q.id,
      number: index + 1,
      sourceNumber: q.sourceNumber,
      type: 'short',
      section: q.section,
      stem: q.stem,
      yourAnswer: text,
      referenceAnswer: q.referenceAnswer || [],
      score: ev.score,
      maxScore: q.score,
      answered: ev.answered,
      hitGroups: ev.hitGroups,
      missedGroups: ev.missedGroups,
      gradingNote: q.gradingNote || '简答题按知识要点参考评分，不替代人工阅卷。',
      sourcePage: q.sourcePage || '',
    };
  });

  totalScore = Math.round(totalScore * 100) / 100;
  maxScore = Math.round(maxScore * 100) / 100;
  return {
    totalScore,
    maxScore,
    percent: maxScore > 0 ? Math.round((totalScore / maxScore) * 1000) / 10 : 0,
    objectiveScore: Math.round(objectiveScore * 100) / 100,
    objectiveMax: Math.round(objectiveMax * 100) / 100,
    objectiveCorrect,
    objectiveCount,
    shortScore: Math.round(shortScore * 100) / 100,
    shortMax: Math.round(shortMax * 100) / 100,
    answeredCount,
    unansweredCount,
    questionCount: snapshot.questions.length,
    review,
  };
}

/** 将答案快照规整为可对外的结果摘要（用于后台成绩列表）。 */
export function summarizeResult(result) {
  return {
    totalScore: result.totalScore,
    maxScore: result.maxScore,
    percent: result.percent,
    objectiveScore: result.objectiveScore,
    objectiveMax: result.objectiveMax,
    objectiveCorrect: result.objectiveCorrect,
    objectiveCount: result.objectiveCount,
    shortScore: result.shortScore,
    shortMax: result.shortMax,
    answeredCount: result.answeredCount,
    unansweredCount: result.unansweredCount,
    questionCount: result.questionCount,
  };
}
