/** 题库导入：标准 JSON 与本平台生成的 DOCX 答题题库格式。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mammoth from 'mammoth';
import { normalizeBank, BankValidationError } from './bank.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SEED = JSON.parse(fs.readFileSync(path.resolve(HERE, '..', 'seed', 'bank.json'), 'utf8'));
const RUBRICS = JSON.parse(fs.readFileSync(path.resolve(HERE, '..', 'seed', 'rubrics.json'), 'utf8'));

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

function fail(message) {
  throw new BankValidationError(message);
}

function parseQuestionDocxText(rawText) {
  const chunks = rawText.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const findFrom = (from, predicate) => {
    for (let i = from; i < chunks.length; i += 1) if (predicate(chunks[i], i)) return i;
    return -1;
  };
  const i1 = findFrom(0, (c) => c.startsWith('第一部分') && c.includes('单项选择题'));
  const i2 = findFrom(i1 + 1, (c) => c.startsWith('第二部分') && c.includes('简答题'));
  const i3 = findFrom(i2 + 1, (c) => c.startsWith('第三部分') && c.includes('单项选择题答案与解析'));
  const i4 = findFrom(i3 + 1, (c) => c.startsWith('第四部分') && c.includes('简答题参考答案'));
  if ([i1, i2, i3, i4].some((x) => x < 0)) {
    fail('未识别到标准的四部分结构。DOCX 导入仅支持本平台题库模板；其他题库请转换为标准 JSON。');
  }

  // 1) 题干 + 选项
  const singles = [];
  let section = '未分类';
  let i = i1 + 1;
  while (i < i2) {
    const c = chunks[i];
    const sm = c.match(/^[一二三四五六七八九十]+、(.+?)（第\s*\d+—\d+\s*题）$/u);
    if (sm) {
      section = sm[1].trim();
      i += 1;
      continue;
    }
    const qm = c.match(/^(\d+)．(.+)$/su);
    if (qm) {
      const n = Number(qm[1]);
      if (n !== singles.length + 1) {
        // 跳过页眉页脚之类的数字段落
        i += 1;
        continue;
      }
      const options = [];
      while (options.length < 4 && i + 1 + options.length < i2) {
        const om = chunks[i + 1 + options.length].match(/^([A-D])．(.+)$/su);
        if (!om) break;
        options.push({ key: om[1], text: om[2].trim() });
      }
      if (options.length !== 4) fail(`第 ${n} 题未能识别出四个选项`);
      singles.push({ n, section, stem: qm[2].trim(), options });
      i += 5;
      continue;
    }
    i += 1;
  }
  if (singles.length !== 50) fail(`未能从 DOCX 中提取出 50 道单项选择题（识别到 ${singles.length} 道）`);

  // 2) 逐题解析（题号 / 答案 / 原文页码 / 解析）
  const di = findFrom(i3 + 1, (c) => c === '二、逐题解析');
  if (di < 0) fail('未找到“二、逐题解析”表格内容');
  let p = di + 1;
  const headers = new Set(['题号', '答案', '原文页码', '解析']);
  while (p < chunks.length && headers.has(chunks[p])) p += 1;
  const meta = new Map();
  for (let n = 1; n <= 50; n += 1) {
    if (chunks[p] !== String(n)) fail(`逐题解析表在第 ${n} 题处格式异常`);
    const answer = chunks[p + 1];
    const page = chunks[p + 2];
    const explanation = chunks[p + 3];
    if (!/^[A-D]$/.test(answer) || !/^第\s*\d+/.test(page) || !explanation) {
      fail(`第 ${n} 题解析表字段不完整`);
    }
    meta.set(n, { answer, sourcePage: page, explanation });
    p += 4;
  }

  // 3) 简答题题干
  const shortStems = [];
  for (let k = i2 + 1; k < i3; k += 1) {
    const m = chunks[k].match(/^(\d+)．(.+)$/su);
    if (m) {
      const n = Number(m[1]);
      if (n === shortStems.length + 1) shortStems.push({ n, stem: m[2].trim() });
    }
  }
  if (shortStems.length !== 12) fail(`未能从 DOCX 中提取出 12 道简答题（识别到 ${shortStems.length} 道）`);

  // 4) 简答题参考答案
  const shortAnswers = new Map();
  let current = null;
  for (let k = i4 + 1; k < chunks.length; k += 1) {
    const c = chunks[k];
    const hm = c.match(/^简答题\s+(\d+)（10\s*分）\s*(.+)$/su);
    if (hm) {
      current = Number(hm[1]);
      shortAnswers.set(current, { stem: hm[2].trim(), referenceAnswer: [], sourcePage: '' });
      continue;
    }
    if (!current) continue;
    if (c.startsWith('▪') || c.startsWith('•')) {
      const item = c.slice(1).trim();
      if (item) shortAnswers.get(current).referenceAnswer.push(item);
    } else if (c.startsWith('原文依据：')) {
      shortAnswers.get(current).sourcePage = c.slice('原文依据：'.length).trim();
    }
  }

  const questions = [];
  for (const s of singles) {
    const m = meta.get(s.n);
    if (!s.options.some((o) => o.key === m.answer)) fail(`第 ${s.n} 题答案不在选项内`);
    questions.push({
      id: `mc-${String(s.n).padStart(2, '0')}`,
      sourceNumber: s.n,
      type: 'single',
      section: s.section,
      stem: s.stem,
      options: s.options,
      answer: m.answer,
      score: 2,
      explanation: m.explanation,
      sourcePage: m.sourcePage,
    });
  }
  for (const s of shortStems) {
    const a = shortAnswers.get(s.n);
    if (!a || a.stem !== s.stem) fail(`简答题 ${s.n} 的参考答案与题干不匹配`);
    if (!a.referenceAnswer.length) fail(`简答题 ${s.n} 缺少参考答案`);
    const id = `sa-${String(s.n).padStart(2, '0')}`;
    const groups = RUBRICS.rubrics[id]?.groups;
    if (!groups) fail(`简答题 ${s.n} 没有对应的评分规则`);
    questions.push({
      id,
      sourceNumber: s.n,
      type: 'short',
      section: '简答题',
      stem: s.stem,
      referenceAnswer: a.referenceAnswer,
      score: 10,
      sourcePage: a.sourcePage,
      gradingNote: '按知识要点由系统进行参考评分，不替代人工阅卷。',
      rubric: { note: RUBRICS.note, groups },
    });
  }

  const metaOut = {
    ...SEED.meta,
    sourceQuestionBank: '管理台上传的 DOCX 题库',
    rubricVersion: RUBRICS.schemaVersion,
  };
  return normalizeBank({ schemaVersion: 1, meta: metaOut, questions });
}

export async function importDocxBuffer(buffer) {
  try {
    const result = await mammoth.extractRawText({ buffer });
    return parseQuestionDocxText(result.value);
  } catch (err) {
    if (err instanceof BankValidationError) throw err;
    throw new BankValidationError('DOCX 解析失败：文件可能损坏或不是受支持的题库模板。');
  }
}

export async function importUpload({ filename, contentBase64 }) {
  if (typeof filename !== 'string' || typeof contentBase64 !== 'string') fail('缺少文件名或文件内容');
  if (!/\.(json|docx)$/i.test(filename)) fail('仅支持 .json 或 .docx 题库文件');
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(contentBase64)) fail('文件内容不是有效的 Base64 编码');
  const buffer = Buffer.from(contentBase64, 'base64');
  if (buffer.length === 0) fail('上传的文件为空');
  if (buffer.length > MAX_IMPORT_BYTES) fail('文件大小不能超过 2 MB');
  if (/\.docx$/i.test(filename)) {
    if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) fail('文件扩展名是 .docx，但内容不是有效的 DOCX 文件');
    return importDocxBuffer(buffer);
  }
  let parsed;
  try {
    parsed = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    fail('JSON 文件解析失败，请检查格式');
  }
  return normalizeBank(parsed);
}

export { parseQuestionDocxText };
