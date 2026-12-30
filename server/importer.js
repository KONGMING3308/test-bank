/**
 * 题库导入：标准 JSON 与平台 Excel 模板（.xlsx）。
 *
 * Excel 工作簿可包含四张数据表：
 *   题库信息 · 单选题 · 简答题 · 评分要点
 * 「使用说明」等其他工作表会被忽略。解析后统一交给 normalizeBank 校验与规范化。
 */
import readExcelFile from 'read-excel-file/node';
import { normalizeBank, BankValidationError } from './bank.js';

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_ROWS_SCAN = 5000;

const SHEET_INFO = '题库信息';
const SHEET_SINGLE = '单选题';
const SHEET_SHORT = '简答题';
const SHEET_RUBRIC = '评分要点';

const SINGLE_HEADERS = {
  number: '题号',
  section: '章节',
  stem: '题干',
  answer: '正确答案',
  score: '分值',
  explanation: '解析',
  sourcePage: '原文依据',
};
const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const SHORT_HEADERS = {
  number: '题号',
  stem: '题干',
  score: '分值',
  referenceAnswer: '参考答案',
  gradingNote: '评分说明',
  sourcePage: '原文依据',
};
const RUBRIC_HEADERS = {
  question: '简答题题号',
  label: '要点名称',
  points: '分值',
  mode: '匹配方式',
  content: '关键词/概念组',
  min: '最少命中组数',
};
const INFO_KEYS = new Map(Object.entries({
  题库标题: 'title',
  标题: 'title',
  title: 'title',
  副标题: 'subtitle',
  subtitle: 'subtitle',
  题库编码: 'code',
  编码: 'code',
  code: 'code',
  版本: 'revision',
  revision: 'revision',
  首次发布日期: 'firstPublished',
  firstPublished: 'firstPublished',
  出题单位: 'issuer',
  issuer: 'issuer',
  来源说明: 'source',
  source: 'source',
  来源题库: 'sourceQuestionBank',
  sourceQuestionBank: 'sourceQuestionBank',
}));

function fail(message) {
  throw new BankValidationError(message);
}

function cellText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.replace(/\r\n?/g, '\n').trim();
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    // 日期按 UTC 取日期部分，避免时区导致日期偏移。
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'object') {
    if (Array.isArray(value.richText)) return value.richText.map((part) => part?.text || '').join('').trim();
    if (typeof value.text === 'string') return value.text.trim();
    if (value.result !== undefined) return cellText(value.result);
  }
  return String(value).trim();
}

function headerIndex(rows, sheetName, requiredHeaders) {
  if (!Array.isArray(rows) || rows.length === 0) {
    fail(`工作表「${sheetName}」为空或缺少表头行`);
  }
  const headerRow = (rows[0] || []).map((cell) => cellText(cell));
  const index = new Map();
  headerRow.forEach((text, i) => {
    if (text && !index.has(text)) index.set(text, i);
  });
  const missing = requiredHeaders.filter((h) => !index.has(h));
  if (missing.length) {
    fail(`工作表「${sheetName}」缺少列：${missing.join('、')}。请使用管理台提供的 Excel 导入模板，不要修改表头名称`);
  }
  return index;
}

function rowIsEmpty(row) {
  return !Array.isArray(row) || row.every((cell) => cellText(cell) === '');
}

function cell(row, index, header) {
  const i = index.get(header);
  return i === undefined ? null : (row[i] ?? null);
}

function textAt(row, index, header) {
  return cellText(cell(row, index, header));
}

function parseQuestionNumber(raw, sheetName, rowNumber) {
  const text = cellText(raw);
  if (!/^\d+$/.test(text)) {
    fail(`「${sheetName}」第 ${rowNumber} 行：题号必须是正整数`);
  }
  const n = Number(text);
  if (!Number.isSafeInteger(n) || n < 1 || n > 999999) {
    fail(`「${sheetName}」第 ${rowNumber} 行：题号超出允许范围（1–999999）`);
  }
  return n;
}

function parseScore(raw, sheetName, rowNumber) {
  const text = cellText(raw).replace(/,/g, '');
  if (text === '') fail(`「${sheetName}」第 ${rowNumber} 行：分值不能为空`);
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0 || value > 1000) {
    fail(`「${sheetName}」第 ${rowNumber} 行：分值必须是大于 0 且不超过 1000 的数字`);
  }
  return Math.round(value * 100) / 100;
}

function splitAnyKeywords(text, sheetName, rowNumber) {
  const raw = text.split(/[|｜]/).map((s) => s.trim()).filter(Boolean);
  const unique = [...new Set(raw)];
  if (!unique.length) fail(`「${SHEET_RUBRIC}」第 ${rowNumber} 行：匹配方式 any 需要填写至少一个关键词（多个用 | 分隔）`);
  return unique;
}

function splitConceptGroups(text, sheetName, rowNumber) {
  const groups = text
    .split(/[;；\n]/)
    .map((part) => part.split(/[|｜]/).map((s) => s.trim()).filter(Boolean))
    .filter((alts) => alts.length > 0);
  if (!groups.length) {
    fail(`「${SHEET_RUBRIC}」第 ${rowNumber} 行：匹配方式 concepts 需要用 ; 分隔概念组，组内同义说法用 | 分隔`);
  }
  return groups.map((alts) => [...new Set(alts)]);
}

function parseInfo(rows) {
  const index = headerIndex(rows, SHEET_INFO, ['项目', '内容']);
  const info = {};
  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (rowIsEmpty(row)) continue;
    const label = textAt(row, index, '项目');
    if (!label) continue;
    const key = INFO_KEYS.get(label);
    if (key) {
      const value = textAt(row, index, '内容');
      if (value) info[key] = value;
    }
  }
  return info;
}

function parseSingleRows(rows) {
  // 只要求 A、B 至少存在表头；其余选项列可省略。模板默认包含 A–H。
  const index = headerIndex(rows, SHEET_SINGLE, [
    SINGLE_HEADERS.number, SINGLE_HEADERS.stem, SINGLE_HEADERS.answer, SINGLE_HEADERS.score,
    '选项A', '选项B',
  ]);
  const questions = [];
  const seen = new Set();
  const limit = Math.min(rows.length, MAX_ROWS_SCAN + 1);
  for (let i = 1; i < limit; i += 1) {
    const row = rows[i];
    if (rowIsEmpty(row)) continue;
    const rowNumber = i + 1;
    const n = parseQuestionNumber(cell(row, index, SINGLE_HEADERS.number), SHEET_SINGLE, rowNumber);
    if (seen.has(n)) fail(`「${SHEET_SINGLE}」第 ${rowNumber} 行：题号 ${n} 重复`);
    seen.add(n);
    const stem = textAt(row, index, SINGLE_HEADERS.stem);
    if (!stem) fail(`「${SHEET_SINGLE}」第 ${rowNumber} 行：题干不能为空`);
    const options = [];
    for (const key of OPTION_KEYS) {
      const header = `选项${key}`;
      if (!index.has(header)) continue;
      const text = textAt(row, index, header);
      if (text) options.push({ key, text });
    }
    if (options.length < 2) fail(`「${SHEET_SINGLE}」第 ${rowNumber} 行：至少需要填写选项 A 和 B`);
    const answer = textAt(row, index, SINGLE_HEADERS.answer).toUpperCase();
    if (!options.some((o) => o.key === answer)) {
      fail(`「${SHEET_SINGLE}」第 ${rowNumber} 行：正确答案「${answer || '（空）'}」不在已填写的选项内`);
    }
    const score = parseScore(cell(row, index, SINGLE_HEADERS.score), SHEET_SINGLE, rowNumber);
    const section = textAt(row, index, SINGLE_HEADERS.section) || '未分类';
    const explanation = textAt(row, index, SINGLE_HEADERS.explanation);
    const sourcePage = textAt(row, index, SINGLE_HEADERS.sourcePage);
    const item = {
      id: `mc-${String(n).padStart(2, '0')}`,
      sourceNumber: n,
      type: 'single',
      section,
      stem,
      options,
      answer,
      score,
    };
    if (explanation) item.explanation = explanation;
    if (sourcePage) item.sourcePage = sourcePage;
    questions.push(item);
  }
  return questions;
}

function parseShortRows(rows) {
  const index = headerIndex(rows, SHEET_SHORT, [
    SHORT_HEADERS.number, SHORT_HEADERS.stem, SHORT_HEADERS.score, SHORT_HEADERS.referenceAnswer,
  ]);
  const questions = [];
  const seen = new Set();
  const limit = Math.min(rows.length, MAX_ROWS_SCAN + 1);
  for (let i = 1; i < limit; i += 1) {
    const row = rows[i];
    if (rowIsEmpty(row)) continue;
    const rowNumber = i + 1;
    const n = parseQuestionNumber(cell(row, index, SHORT_HEADERS.number), SHEET_SHORT, rowNumber);
    if (seen.has(n)) fail(`「${SHEET_SHORT}」第 ${rowNumber} 行：题号 ${n} 重复`);
    seen.add(n);
    const stem = textAt(row, index, SHORT_HEADERS.stem);
    if (!stem) fail(`「${SHEET_SHORT}」第 ${rowNumber} 行：题干不能为空`);
    const score = parseScore(cell(row, index, SHORT_HEADERS.score), SHEET_SHORT, rowNumber);
    const refs = textAt(row, index, SHORT_HEADERS.referenceAnswer)
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!refs.length) fail(`「${SHEET_SHORT}」第 ${rowNumber} 行：参考答案不能为空（每条要点占一行，可按 Alt+Enter 换行）`);
    const item = {
      id: `sa-${String(n).padStart(2, '0')}`,
      sourceNumber: n,
      type: 'short',
      section: '简答题',
      stem,
      score,
      referenceAnswer: refs,
    };
    const gradingNote = textAt(row, index, SHORT_HEADERS.gradingNote);
    if (gradingNote) item.gradingNote = gradingNote;
    const sourcePage = textAt(row, index, SHORT_HEADERS.sourcePage);
    if (sourcePage) item.sourcePage = sourcePage;
    questions.push(item);
  }
  return questions;
}

function parseRubricGroups(rows, shortByNumber) {
  if (!rows || rows.length === 0) return new Map();
  const index = headerIndex(rows, SHEET_RUBRIC, [
    RUBRIC_HEADERS.question, RUBRIC_HEADERS.label, RUBRIC_HEADERS.points, RUBRIC_HEADERS.mode, RUBRIC_HEADERS.content,
  ]);
  const groupsByShort = new Map();
  const limit = Math.min(rows.length, MAX_ROWS_SCAN + 1);
  for (let i = 1; i < limit; i += 1) {
    const row = rows[i];
    if (rowIsEmpty(row)) continue;
    const rowNumber = i + 1;
    const qNo = parseQuestionNumber(cell(row, index, RUBRIC_HEADERS.question), SHEET_RUBRIC, rowNumber);
    const shortQ = shortByNumber.get(qNo);
    if (!shortQ) fail(`「${SHEET_RUBRIC}」第 ${rowNumber} 行：简答题题号 ${qNo} 不存在于「${SHEET_SHORT}」工作表`);
    const label = textAt(row, index, RUBRIC_HEADERS.label);
    if (!label) fail(`「${SHEET_RUBRIC}」第 ${rowNumber} 行：要点名称不能为空`);
    const points = parseScore(cell(row, index, RUBRIC_HEADERS.points), SHEET_RUBRIC, rowNumber);
    if (points > shortQ.score) fail(`「${SHEET_RUBRIC}」第 ${rowNumber} 行：要点分值 ${points} 不能超过该简答题分值 ${shortQ.score}`);
    const mode = textAt(row, index, RUBRIC_HEADERS.mode).toLowerCase();
    if (mode !== 'any' && mode !== 'concepts') fail(`「${SHEET_RUBRIC}」第 ${rowNumber} 行：匹配方式只能是 any 或 concepts`);
    const content = textAt(row, index, RUBRIC_HEADERS.content);
    let group;
    if (mode === 'any') {
      group = { label, points, any: splitAnyKeywords(content, SHEET_RUBRIC, rowNumber) };
    } else {
      const concepts = splitConceptGroups(content, SHEET_RUBRIC, rowNumber);
      const rawMin = textAt(row, index, RUBRIC_HEADERS.min);
      let min = concepts.length;
      if (rawMin !== '') {
        if (!/^\d+$/.test(rawMin)) fail(`「${SHEET_RUBRIC}」第 ${rowNumber} 行：最少命中组数必须是正整数`);
        min = Number(rawMin);
        if (min < 1 || min > concepts.length) fail(`「${SHEET_RUBRIC}」第 ${rowNumber} 行：最少命中组数必须在 1–${concepts.length} 之间`);
      }
      group = { label, points, concepts, min };
    }
    if (!groupsByShort.has(qNo)) groupsByShort.set(qNo, []);
    groupsByShort.get(qNo).push(group);
  }
  return groupsByShort;
}

/**
 * 解析 Excel 工作簿（Buffer）为题库对象。抛出 BankValidationError（可读中文原因）。
 */
export async function parseExcelWorkbook(buffer) {
  let sheets;
  try {
    sheets = await readExcelFile(buffer);
  } catch {
    fail('Excel 文件解析失败：请确认文件是有效的 .xlsx（Excel 2007 及以上）工作簿且未损坏');
  }
  if (!Array.isArray(sheets) || !sheets.length) fail('Excel 文件中没有工作表');
  const byName = new Map();
  for (const entry of sheets) {
    const name = cellText(entry?.sheet);
    if (name && !byName.has(name)) byName.set(name, entry.data || []);
  }
  const infoRows = byName.get(SHEET_INFO);
  const singleRows = byName.get(SHEET_SINGLE);
  const shortRows = byName.get(SHEET_SHORT);
  const rubricRows = byName.get(SHEET_RUBRIC);

  const info = infoRows ? parseInfo(infoRows) : {};
  const singles = singleRows ? parseSingleRows(singleRows) : [];
  const shorts = shortRows ? parseShortRows(shortRows) : [];
  if (!singles.length && !shorts.length) {
    fail('工作簿中没有找到题目：请至少填写「单选题」或「简答题」工作表，并保留第 1 行表头、从第 2 行开始填写');
  }
  const shortByNumber = new Map(shorts.map((q) => [q.sourceNumber, q]));
  const groupsByShort = parseRubricGroups(rubricRows, shortByNumber);
  for (const q of shorts) {
    const groups = groupsByShort.get(q.sourceNumber) || [];
    if (!groups.length) fail(`简答题题号 ${q.sourceNumber} 还没有评分要点：请在「${SHEET_RUBRIC}」工作表按题号补充`);
    const total = groups.reduce((sum, g) => sum + g.points, 0);
    if (total < q.score - 0.001) {
      fail(`简答题题号 ${q.sourceNumber} 的评分要点分值合计（${total}）低于题目分值（${q.score}）`);
    }
    q.rubric = { groups };
  }
  const meta = {
    ...info,
    sourceQuestionBank: info.sourceQuestionBank || '管理台上传的 Excel 题库',
    rubricVersion: 1,
  };
  return normalizeBank({ schemaVersion: 1, meta, questions: [...singles, ...shorts] });
}

export async function importExcelBuffer(buffer) {
  return parseExcelWorkbook(buffer);
}

export async function importUpload({ filename, contentBase64 }) {
  if (typeof filename !== 'string' || typeof contentBase64 !== 'string') fail('缺少文件名或文件内容');
  const lower = filename.toLowerCase();
  if (!/\.(json|xlsx)$/.test(lower)) {
    if (/\.(docx|xls)$/.test(lower)) {
      fail('仅支持 .xlsx 或 .json 题库文件：DOCX 导入已停用，旧版 .xls 请先在 Excel 中另存为 .xlsx');
    }
    fail('仅支持 .xlsx 或 .json 题库文件（请使用管理台提供的 Excel 导入模板）');
  }
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(contentBase64)) fail('文件内容不是有效的 Base64 编码');
  const buffer = Buffer.from(contentBase64, 'base64');
  if (buffer.length === 0) fail('上传的文件为空');
  if (buffer.length > MAX_IMPORT_BYTES) fail('文件大小不能超过 2 MB');
  if (lower.endsWith('.xlsx')) {
    if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      fail('文件扩展名是 .xlsx，但内容不是有效的 Excel 工作簿（ZIP 格式）');
    }
    return importExcelBuffer(buffer);
  }
  let parsed;
  try {
    parsed = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    fail('JSON 文件解析失败，请检查格式');
  }
  return normalizeBank(parsed);
}
