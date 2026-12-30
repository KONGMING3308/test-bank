/** Express 应用：管理台 API、公开答题 API 与前端静态资源。 */
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  randomToken,
  sha256Hex,
  verifyPassword,
  parseCookies,
  getBearerToken,
  createRateLimiter,
} from './security.js';
import { summarizeBank, BankValidationError } from './bank.js';
import { gradeSubmission, toParticipantQuestion, sanitizeAnswers, validateAnswerPayload, summarizeResult } from './scoring.js';
import { importUpload } from './importer.js';

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// 限时答卷到点后保留的网络宽限：客户端在截止时会自动交卷，
// 允许短暂延迟到达的最终答案与草稿，避免慢网络导致已作答内容被丢弃。
const DEADLINE_GRACE_MS = 15000;
const ADMIN_COOKIE = 'aurum_admin';
const PRESET_DEFAULT_DURATION = { full: 45, mcq: 30, quick: 10 };

const wrap = (fn) => (req, res, next) => Promise.resolve().then(() => fn(req, res, next)).catch(next);
const nowIso = () => new Date().toISOString();
const parsePositiveInt = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export function createApp({ store, config, disableRateLimit = false }) {
  if (!store) throw new Error('createApp requires store');
  const root = config.root;
  const distDir = config.distDir || path.join(root, 'dist');
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy === undefined ? 'loopback' : config.trustProxy);
  app.use(express.json({ limit: '4mb' }));

  // 基础安全响应头
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'",
    ].join('; '));
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    next();
  });

  function baseUrl(req) {
    if (config.publicBaseUrl) return config.publicBaseUrl.replace(/\/+$/, '');
    return `${req.protocol}://${req.get('host')}`;
  }

  function shareUrl(req, token) {
    return `${baseUrl(req)}/s/${encodeURIComponent(token)}`;
  }

  function isShareExpired(share, nowMs = Date.now()) {
    return Boolean(share.expiresAt) && Date.parse(share.expiresAt) <= nowMs;
  }
  function shareStatus(share, nowMs = Date.now()) {
    if (!share.active) return 'disabled';
    if (isShareExpired(share, nowMs)) return 'expired';
    return 'open';
  }

  function checkOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return true; // 非浏览器客户端；SameSite Cookie 仍保护浏览器请求
    try {
      const originUrl = new URL(origin);
      if (originUrl.host === req.headers.host) return true;
      if (config.publicBaseUrl && originUrl.origin === new URL(config.publicBaseUrl).origin) return true;
      return false;
    } catch {
      return false;
    }
  }

  app.use('/api/admin', (req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !checkOrigin(req)) {
      return res.status(403).json({ code: 'ORIGIN_NOT_ALLOWED', message: '请求来源校验失败' });
    }
    return next();
  });

  // ---------- 管理员认证 ----------
  function getAdminSession(req) {
    const cookies = parseCookies(req.headers.cookie || '');
    const raw = cookies[ADMIN_COOKIE];
    if (!raw || !/^[A-Za-z0-9_-]{30,200}$/.test(raw)) return null;
    const tokenHash = sha256Hex(raw);
    const session = store.getSession(tokenHash);
    if (!session) return null;
    if (Date.parse(session.expires_at) <= Date.now()) {
      store.deleteSession(tokenHash);
      return null;
    }
    return session;
  }

  function requireAdmin(req, res, next) {
    const session = getAdminSession(req);
    if (!session) {
      return res.status(401).json({ code: 'ADMIN_UNAUTHORIZED', message: '管理员登录已失效，请重新登录' });
    }
    req.adminSession = session;
    return next();
  }

  function cookieOpts(req, maxAge) {
    const hostname = String(req.hostname || '').toLowerCase();
    const loopbackHost = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]';
    const publicHttps = typeof config.publicBaseUrl === 'string' && config.publicBaseUrl.startsWith('https://');
    return {
      httpOnly: true,
      sameSite: 'strict',
      // 即便临时隧道/反向代理忘记传 X-Forwarded-Proto，只要对外公开地址是 HTTPS，
      // 非本机主机的管理员 Cookie 仍强制带 Secure；本机 HTTP 调试不受影响。
      secure: Boolean(req.secure || (publicHttps && !loopbackHost)),
      path: '/api/admin',
      maxAge,
    };
  }

  function apiRateLimitKey(req) {
    const bearer = getBearerToken(req);
    if (bearer) return `attempt:${sha256Hex(bearer).slice(0, 32)}`;
    const rawAdmin = parseCookies(req.headers.cookie || '')[ADMIN_COOKIE];
    if (rawAdmin) return `admin:${sha256Hex(rawAdmin).slice(0, 32)}`;
    return `ip:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
  }

  const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: '登录尝试过多，请 15 分钟后再试',
  });
  const startAttemptLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: config.rateLimits?.startMax ?? 300,
    message: '开始答题过于频繁，请稍后再试',
    keyFn: (req) => `start:${req.ip || req.socket?.remoteAddress || 'unknown'}:${sha256Hex(req.params?.token || '').slice(0, 16)}`,
  });
  const apiLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: config.rateLimits?.apiMax ?? 600,
    message: '请求过于频繁，请稍后再试',
    // 已认证的答题凭证和管理员会话各自独立分桶；否则在临时隧道后
    // 所有访客可能共享同一个回环地址而互相挤出限额。
    keyFn: apiRateLimitKey,
  });
  const guardLogin = disableRateLimit ? (req, res, next) => next() : loginLimiter;
  const guardStart = disableRateLimit ? (req, res, next) => next() : startAttemptLimiter;
  const guardApi = disableRateLimit ? (req, res, next) => next() : apiLimiter;
  app.use('/api', guardApi);

  app.post('/api/admin/login', guardLogin, (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password || password.length > 200) {
      return res.status(400).json({ code: 'BAD_PASSWORD_INPUT', message: '请输入管理员密码' });
    }
    const hash = store.getSetting('admin_password_hash');
    if (!hash || !verifyPassword(password, hash)) {
      return res.status(401).json({ code: 'INVALID_CREDENTIALS', message: '管理员密码不正确' });
    }
    const rawToken = randomToken(32);
    const ttlMs = config.adminSessionTtlMs || 12 * 60 * 60 * 1000;
    const expiresAt = new Date(Date.now() + ttlMs).toISOString();
    store.createSession(sha256Hex(rawToken), nowIso(), expiresAt);
    res.cookie(ADMIN_COOKIE, rawToken, cookieOpts(req, ttlMs));
    return res.json({ authenticated: true, expiresAt, publicBaseUrl: config.publicBaseUrl || null });
  });

  app.post('/api/admin/logout', (req, res) => {
    const raw = parseCookies(req.headers.cookie || '')[ADMIN_COOKIE];
    if (raw) store.deleteSession(sha256Hex(raw));
    res.clearCookie(ADMIN_COOKIE, cookieOpts(req, 0));
    return res.json({ ok: true });
  });

  app.get('/api/admin/session', (req, res) => {
    const session = getAdminSession(req);
    if (!session) return res.json({ authenticated: false });
    return res.json({
      authenticated: true,
      expiresAt: session.expires_at,
      publicBaseUrl: config.publicBaseUrl || null,
    });
  });

  // ---------- 管理台：概览 / 题库 ----------
  app.get('/api/admin/overview', requireAdmin, (req, res) => {
    const active = store.getActiveBank();
    const stats = store.stats();
    const submitted = store.listSubmittedAttempts(10000);
    const percents = [];
    for (const row of submitted) {
      try {
        percents.push(JSON.parse(row.result_json).percent);
      } catch {
        // 忽略损坏的历史记录，避免影响概览
      }
    }
    const averagePercent = percents.length
      ? Math.round((percents.reduce((a, b) => a + b, 0) / percents.length) * 10) / 10
      : null;
    return res.json({
      bank: active ? summarizeBank(active.bank) : null,
      activeBankId: active ? active.id : null,
      importedAt: active ? active.createdAt : null,
      stats: { ...stats, averagePercent },
      publicBaseUrl: config.publicBaseUrl || null,
      serverTime: nowIso(),
    });
  });

  app.get('/api/admin/bank', requireAdmin, (req, res) => {
    const active = store.getActiveBank();
    if (!active) return res.status(404).json({ code: 'NO_BANK', message: '当前没有可用题库' });
    return res.json({ id: active.id, importedAt: active.createdAt, bank: active.bank });
  });

  app.get('/api/admin/bank/export', requireAdmin, (req, res) => {
    const active = store.getActiveBank();
    if (!active) return res.status(404).json({ code: 'NO_BANK', message: '当前没有可用题库' });
    res.setHeader('Content-Disposition', 'attachment; filename="test-bank.json"');
    res.type('application/json; charset=utf-8').send(JSON.stringify(active.bank, null, 2));
  });

  app.get('/api/admin/bank/template', requireAdmin, (req, res) => {
    const templateFile = path.join(root, 'templates', 'test-bank-import-template.xlsx');
    if (!fs.existsSync(templateFile)) {
      return res.status(404).json({ code: 'TEMPLATE_NOT_FOUND', message: 'Excel 导入模板不存在，请检查部署文件是否完整' });
    }
    const downloadName = encodeURIComponent('测试题库_Excel导入模板.xlsx');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${downloadName}; filename="test-bank-import-template.xlsx"`);
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    // dotfiles:'allow' 让仓库放在带点号的目录（如 .cache/...、隐藏目录）下时也能正常下载模板。
    return res.sendFile(templateFile, { dotfiles: 'allow' });
  });

  app.post('/api/admin/bank/import', requireAdmin, wrap(async (req, res) => {
    const bank = await importUpload({
      filename: req.body?.filename,
      contentBase64: req.body?.contentBase64,
    });
    const id = store.addBank(bank, nowIso());
    return res.json({
      id,
      bank: summarizeBank(bank),
      message: '题库已更新。新建答题链接将使用新题库，已有链接仍保留发布时的快照。',
    });
  }));

  // ---------- 管理台：答题链接 ----------
  function chooseSnapshot(activeBank, preset) {
    const all = activeBank.bank.questions;
    const singles = all.filter((q) => q.type === 'single');
    let selected;
    if (preset === 'full') selected = all;
    else if (preset === 'mcq') selected = singles;
    else if (preset === 'quick') {
      const count = Math.min(10, singles.length);
      const picked = [];
      const seen = new Set();
      for (let i = 0; i < count; i += 1) {
        let idx = Math.floor((i * singles.length) / count);
        while (seen.has(idx) && idx < singles.length - 1) idx += 1;
        seen.add(idx);
        picked.push(singles[idx]);
      }
      selected = picked;
    } else {
      throw new HttpError(400, 'INVALID_PRESET', '不支持的试卷类型');
    }
    if (!selected.length) throw new HttpError(400, 'EMPTY_EXAM', '当前题库没有可用于该试卷的题目');
    return {
      preset,
      sourceBankId: activeBank.id,
      sourceTitle: activeBank.bank.meta.title,
      sourceCode: activeBank.bank.meta.code,
      sourceRevision: activeBank.bank.meta.revision,
      questions: JSON.parse(JSON.stringify(selected)),
      totalScore: Math.round(selected.reduce((sum, q) => sum + q.score, 0) * 100) / 100,
      questionCount: selected.length,
    };
  }

  function shareView(req, share) {
    const status = shareStatus(share);
    return {
      id: share.id,
      token: share.token,
      label: share.label,
      description: share.description,
      preset: share.snapshot.preset,
      questionCount: share.snapshot.questionCount,
      totalScore: share.snapshot.totalScore,
      durationMinutes: share.durationMinutes,
      allowRetake: share.allowRetake,
      active: share.active,
      expired: status === 'expired',
      status,
      expiresAt: share.expiresAt,
      createdAt: share.createdAt,
      attemptsCount: share.attemptsCount ?? 0,
      submittedCount: share.submittedCount ?? 0,
      url: shareUrl(req, share.token),
    };
  }

  app.get('/api/admin/shares', requireAdmin, (req, res) => {
    const shares = store.listShares().map((share) => shareView(req, share));
    return res.json({ shares });
  });

  app.post('/api/admin/shares', requireAdmin, (req, res) => {
    const activeBank = store.getActiveBank();
    if (!activeBank) return res.status(409).json({ code: 'NO_BANK', message: '请先导入题库' });
    const body = req.body || {};
    const preset = body.preset;
    if (!['full', 'mcq', 'quick'].includes(preset)) {
      return res.status(400).json({ code: 'INVALID_PRESET', message: '请选择有效的试卷类型' });
    }
    const label = typeof body.title === 'string' ? body.title.trim() : '';
    if (!label || label.length > 80) {
      return res.status(400).json({ code: 'INVALID_TITLE', message: '链接名称不能为空，且不能超过 80 个字符' });
    }
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (description.length > 500) {
      return res.status(400).json({ code: 'INVALID_DESCRIPTION', message: '说明不能超过 500 个字符' });
    }
    const duration = body.durationMinutes === undefined ? PRESET_DEFAULT_DURATION[preset] : Number(body.durationMinutes);
    if (!Number.isInteger(duration) || duration < 0 || duration > 480) {
      return res.status(400).json({ code: 'INVALID_DURATION', message: '答题时长应为 0–480 分钟的整数（0 表示不限时）' });
    }
    const allowRetake = body.allowRetake === undefined ? true : Boolean(body.allowRetake);
    const days = body.expiresInDays === undefined ? 7 : Number(body.expiresInDays);
    if (!Number.isFinite(days) || days < 0 || days > 365) {
      return res.status(400).json({ code: 'INVALID_EXPIRY', message: '有效期应为 0–365 天（0 表示长期有效）' });
    }
    let snapshot;
    try {
      snapshot = chooseSnapshot(activeBank, preset);
    } catch (err) {
      if (err instanceof HttpError) return res.status(err.status).json({ code: err.code, message: err.message });
      throw err;
    }
    const createdAt = new Date();
    const expiresAt = days > 0 ? new Date(createdAt.getTime() + days * 86400000).toISOString() : null;
    const token = randomToken(18);
    const id = store.createShare({
      token,
      label,
      description,
      snapshot,
      durationMinutes: duration,
      allowRetake,
      expiresAt,
      createdAt: createdAt.toISOString(),
    });
    const share = store.getShareById(id);
    return res.status(201).json({ share: shareView(req, share) });
  });

  app.patch('/api/admin/shares/:id', requireAdmin, (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ code: 'INVALID_ID', message: '链接编号不正确' });
    if (typeof req.body?.active !== 'boolean') {
      return res.status(400).json({ code: 'INVALID_ACTIVE', message: 'active 字段必须为布尔值' });
    }
    const ok = store.setShareActive(id, req.body.active);
    if (!ok) return res.status(404).json({ code: 'SHARE_NOT_FOUND', message: '答题链接不存在' });
    return res.json({ share: shareView(req, store.getShareById(id)) });
  });

  app.delete('/api/admin/shares/:id', requireAdmin, (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ code: 'INVALID_ID', message: '链接编号不正确' });
    const ok = store.deleteShare(id);
    if (!ok) return res.status(404).json({ code: 'SHARE_NOT_FOUND', message: '答题链接不存在' });
    return res.json({ ok: true });
  });

  // ---------- 管理台：成绩 ----------
  function attemptSummaryFromRow(row) {
    const result = JSON.parse(row.result_json);
    const summary = summarizeResult(result);
    return {
      id: Number(row.id),
      name: row.name,
      shareId: Number(row.share_id),
      shareLabel: row.share_label,
      startedAt: row.started_at,
      submittedAt: row.submitted_at,
      durationSeconds: Math.max(0, Math.round((Date.parse(row.submitted_at) - Date.parse(row.started_at)) / 1000)),
      ...summary,
    };
  }

  app.get('/api/admin/attempts', requireAdmin, (req, res) => {
    const rawLimit = req.query.limit === undefined ? 100 : Number(req.query.limit);
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 500) {
      return res.status(400).json({ code: 'INVALID_LIMIT', message: 'limit 应为 1–500 的整数' });
    }
    const attempts = store.listSubmittedAttempts(rawLimit).map(attemptSummaryFromRow);
    return res.json({ attempts, total: store.stats().submitted });
  });

  app.get('/api/admin/attempts/export.csv', requireAdmin, (req, res) => {
    const rows = store.listSubmittedAttempts(10000).map(attemptSummaryFromRow);
    const header = ['答卷编号', '姓名', '答题链接', '提交时间', '用时（秒）', '总分', '满分', '得分率（%）', '单选得分', '单选满分', '单选正确数', '单选总数', '简答参考分', '简答满分'];
    const csvEscape = (value) => {
      if (typeof value === 'number') return String(value);
      let text = value == null ? '' : String(value);
      if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const lines = [header.map(csvEscape).join(',')];
    for (const row of rows) {
      lines.push([
        row.id, row.name, row.shareLabel, row.submittedAt, row.durationSeconds,
        row.totalScore, row.maxScore, row.percent, row.objectiveScore, row.objectiveMax,
        row.objectiveCorrect, row.objectiveCount, row.shortScore, row.shortMax,
      ].map(csvEscape).join(','));
    }
    res.setHeader('Content-Disposition', 'attachment; filename="test-bank-attempts.csv"');
    res.type('text/csv; charset=utf-8').send('\uFEFF' + lines.join('\r\n') + '\r\n');
  });

  app.get('/api/admin/attempts/:id', requireAdmin, (req, res) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ code: 'INVALID_ID', message: '答卷编号不正确' });
    const row = store.getAttemptWithShare(id);
    if (!row || row.status !== 'submitted') return res.status(404).json({ code: 'ATTEMPT_NOT_FOUND', message: '答卷不存在' });
    const result = JSON.parse(row.result_json);
    return res.json({
      attempt: {
        id: Number(row.id),
        name: row.name,
        shareId: Number(row.share_id),
        shareLabel: row.share_label,
        startedAt: row.started_at,
        submittedAt: row.submitted_at,
        durationSeconds: Math.max(0, Math.round((Date.parse(row.submitted_at) - Date.parse(row.started_at)) / 1000)),
      },
      summary: summarizeResult(result),
      result,
    });
  });

  // ---------- 公开答题 API ----------
  function findShareOrThrow(token) {
    if (typeof token !== 'string' || token.length < 10 || token.length > 128) {
      throw new HttpError(404, 'SHARE_NOT_FOUND', '答题链接不存在');
    }
    const share = store.getShareByToken(token);
    if (!share) throw new HttpError(404, 'SHARE_NOT_FOUND', '答题链接不存在');
    if (!share.active) throw new HttpError(410, 'SHARE_DISABLED', '该答题链接已被停用');
    if (isShareExpired(share)) throw new HttpError(410, 'SHARE_EXPIRED', '该答题链接已过期');
    return share;
  }

  function publicExam(share) {
    const snap = share.snapshot;
    return {
      title: share.label,
      description: share.description,
      preset: snap.preset,
      questionCount: snap.questionCount,
      totalScore: snap.totalScore,
      durationMinutes: share.durationMinutes,
      allowRetake: share.allowRetake,
      expiresAt: share.expiresAt,
      hasShort: snap.questions.some((q) => q.type === 'short'),
      singleCount: snap.questions.filter((q) => q.type === 'single').length,
      shortCount: snap.questions.filter((q) => q.type === 'short').length,
      questions: snap.questions.map(toParticipantQuestion),
    };
  }

  function attemptView(row) {
    const now = Date.now();
    const deadlineMs = row.deadline_at ? Date.parse(row.deadline_at) : null;
    return {
      id: Number(row.id),
      name: row.name,
      status: row.status,
      startedAt: row.started_at,
      deadlineAt: row.deadline_at || null,
      submittedAt: row.submitted_at || null,
      lastSavedAt: row.last_saved_at || null,
      remainingSeconds: deadlineMs && row.status === 'in_progress' ? Math.max(0, Math.ceil((deadlineMs - now) / 1000)) : null,
      serverNow: new Date(now).toISOString(),
    };
  }

  function authAttempt(req) {
    const rawToken = getBearerToken(req);
    if (!rawToken) throw new HttpError(401, 'ATTEMPT_UNAUTHORIZED', '缺少答题凭证，请从答题链接重新进入');
    const row = store.getAttemptByTokenHash(sha256Hex(rawToken));
    if (!row) throw new HttpError(401, 'ATTEMPT_UNAUTHORIZED', '答题凭证无效，请从答题链接重新进入');
    const share = store.getShareById(Number(row.share_id));
    if (!share) throw new HttpError(401, 'ATTEMPT_UNAUTHORIZED', '答题凭证无效，请从答题链接重新进入');
    return { row, share };
  }

  function finalizeIfExpired(row, share, nowMs = Date.now()) {
    if (row.status !== 'in_progress' || !row.deadline_at) return row;
    const deadlineMs = Date.parse(row.deadline_at);
    if (nowMs <= deadlineMs + DEADLINE_GRACE_MS) return row;
    return finalizeUsingAnswers(row, share, JSON.parse(row.answers_json || '{}'), nowMs, { expired: true });
  }

  function finalizeUsingAnswers(row, share, answers, nowMs = Date.now(), { expired = false } = {}) {
    if (row.status === 'submitted') return row;
    const clean = sanitizeAnswers(share.snapshot.questions, answers);
    const graded = gradeSubmission(share.snapshot, clean);
    // 超过宽限后按已保存草稿结算时留下标记，成绩页会如实提示，
    // 而不是让用户误以为刚刚提交的临场答案全部被采纳。
    if (expired) graded.autoSubmitted = true;
    const submittedAt = new Date(nowMs).toISOString();
    store.finalizeAttempt(Number(row.id), JSON.stringify(clean), submittedAt, JSON.stringify(graded));
    return store.getAttemptById(Number(row.id));
  }

  app.get('/api/share/:token', (req, res) => {
    const share = findShareOrThrow(req.params.token);
    const info = publicExam(share);
    delete info.questions;
    return res.json({ share: info });
  });

  app.post('/api/share/:token/attempts', guardStart, (req, res) => {
    const share = findShareOrThrow(req.params.token);
    const rawName = typeof req.body?.name === 'string' ? req.body.name : '';
    const name = rawName.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    if (!name || name.length > 40) {
      return res.status(400).json({ code: 'INVALID_NAME', message: '请输入 1–40 个字符的姓名或昵称' });
    }
    const rawToken = randomToken(32);
    const now = Date.now();
    const deadlineAt = share.durationMinutes > 0 ? new Date(now + share.durationMinutes * 60000).toISOString() : null;
    const id = store.createAttempt({
      shareId: share.id,
      name,
      tokenHash: sha256Hex(rawToken),
      startedAt: new Date(now).toISOString(),
      deadlineAt,
    });
    const row = store.getAttemptById(id);
    return res.status(201).json({ attemptToken: rawToken, attempt: attemptView(row), exam: publicExam(share) });
  });

  app.get('/api/attempts/current', (req, res) => {
    let { row, share } = authAttempt(req);
    row = finalizeIfExpired(row, share);
    if (row.status === 'submitted') {
      return res.json({
        attempt: attemptView(row),
        exam: publicExam(share),
        result: JSON.parse(row.result_json),
      });
    }
    return res.json({
      attempt: attemptView(row),
      exam: publicExam(share),
      answers: JSON.parse(row.answers_json || '{}'),
    });
  });

  app.patch('/api/attempts/current', (req, res) => {
    let { row, share } = authAttempt(req);
    if (row.status === 'submitted') {
      return res.status(409).json({ code: 'ALREADY_SUBMITTED', message: '答卷已经提交，不能再修改' });
    }
    // 管理员停用链接只停止接收新答卷；已经开始的答卷允许保存和交卷，避免丢失作答。
    if (row.deadline_at && Date.now() > Date.parse(row.deadline_at) + DEADLINE_GRACE_MS) {
      row = finalizeUsingAnswers(row, share, JSON.parse(row.answers_json || '{}'), Date.now(), { expired: true });
      return res.status(409).json({ code: 'ATTEMPT_EXPIRED', message: '答题时间已结束，系统已按已保存答案自动交卷' });
    }
    const validation = validateAnswerPayload(share.snapshot.questions, req.body?.answers);
    if (!validation.ok) return res.status(400).json({ code: 'INVALID_ANSWERS', message: validation.error });
    const clean = sanitizeAnswers(share.snapshot.questions, req.body?.answers || {});
    const savedAt = nowIso();
    store.saveAttemptDraft(Number(row.id), JSON.stringify(clean), savedAt);
    return res.json({ ok: true, savedAt });
  });

  app.post('/api/attempts/current/submit', (req, res) => {
    let { row, share } = authAttempt(req);
    if (row.status === 'submitted') {
      return res.json({ result: JSON.parse(row.result_json), attempt: attemptView(row) });
    }
    // 已开始的答卷不受链接停用影响，仍可正常交卷。
    const now = Date.now();
    if (row.deadline_at && now > Date.parse(row.deadline_at) + DEADLINE_GRACE_MS) {
      row = finalizeUsingAnswers(row, share, JSON.parse(row.answers_json || '{}'), now, { expired: true });
      return res.json({ result: JSON.parse(row.result_json), attempt: attemptView(row) });
    }
    const validation = validateAnswerPayload(share.snapshot.questions, req.body?.answers);
    if (!validation.ok) return res.status(400).json({ code: 'INVALID_ANSWERS', message: validation.error });
    const clean = sanitizeAnswers(share.snapshot.questions, req.body?.answers || {});
    row = finalizeUsingAnswers(row, share, clean, now);
    return res.json({ result: JSON.parse(row.result_json), attempt: attemptView(row) });
  });

  // ---------- 公开概览与健康检查 ----------
  app.get('/api/health', (req, res) => res.json({ ok: true, name: 'aurum-quiz', time: nowIso() }));

  app.get('/api/public/overview', (req, res) => {
    const active = store.getActiveBank();
    if (!active) return res.json({ hasBank: false });
    const m = active.bank.meta;
    return res.json({
      hasBank: true,
      title: m.title,
      subtitle: m.subtitle,
      code: m.code,
      revision: m.revision,
      questionCount: m.questionCount,
      totalScore: m.totalScore,
      singleCount: m.singleCount,
      shortCount: m.shortCount,
      sectionCount: m.sections.length,
    });
  });

  // ---------- API 404 与错误处理 ----------
  app.use('/api', (req, res) => res.status(404).json({ code: 'API_NOT_FOUND', message: '接口不存在' }));

  // ---------- 前端静态文件与 SPA 回退 ----------
  if (fs.existsSync(path.join(distDir, 'index.html'))) {
    app.use(express.static(distDir, {
      index: false,
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }));
    app.get(/^(?!\/api(?:\/|$)).*/, (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get(/^(?!\/api(?:\/|$)).*/, (req, res) => {
      res.status(503).type('text/plain; charset=utf-8').send('前端尚未构建，请先运行 npm run build');
    });
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof BankValidationError) {
      return res.status(400).json({ code: 'BANK_INVALID', message: err.message });
    }
    if (err instanceof HttpError) {
      return res.status(err.status).json({ code: err.code, message: err.message });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ code: 'PAYLOAD_TOO_LARGE', message: '请求内容过大' });
    }
    if (err instanceof SyntaxError && err.status === 400) {
      return res.status(400).json({ code: 'INVALID_JSON', message: '请求体的 JSON 格式不正确' });
    }
    console.error('[server error]', err?.message || err);
    return res.status(500).json({ code: 'INTERNAL_ERROR', message: '服务器暂时出了点问题，请稍后重试' });
  });

  return app;
}
