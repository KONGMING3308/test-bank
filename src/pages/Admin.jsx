import { useCallback, useEffect, useRef, useState } from 'react';
import { api, apiDownload } from '../api.js';
import { Ambient, Brand, InlineError, LoadingScreen, Modal, SiteFooter } from '../components.jsx';
import {
  AlertCircle, ArrowRight, ArrowUpRight, BookOpen, Chart, Check, Clock, Copy, Download,
  External, Eye, EyeOff, FileText, Info, Key, LinkIcon, Lock, LogOut, Plus, Refresh,
  Shield, Sparkle, Stop, Trash, Upload,
} from '../icons.jsx';
import { formatDateTime, formatDuration, formatNumber, copyText } from '../utils.js';
import ReviewList from '../ReviewList.jsx';

const PRESET_LABEL = { full: '综合测评', mcq: '客观题专项', quick: '快速体验' };

async function fetchDashboardData() {
  const [overview, bankRes, sharesRes, attemptsRes] = await Promise.all([
    api('/api/admin/overview'),
    api('/api/admin/bank'),
    api('/api/admin/shares'),
    api('/api/admin/attempts?limit=200'),
  ]);
  return {
    overview,
    bank: bankRes.bank,
    bankId: bankRes.id,
    bankImportedAt: bankRes.importedAt,
    shares: sharesRes.shares,
    attempts: attemptsRes.attempts,
    attemptsTotal: attemptsRes.total ?? attemptsRes.attempts.length,
  };
}

function AdminLogin({ onSuccess, unavailable, message }) {
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (!password) {
      setError('请输入管理员密码');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/api/admin/login', { method: 'POST', body: { password } });
      setPassword('');
      await onSuccess();
    } catch (err) {
      setError(err.message || '登录失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-login-page">
      <Ambient variant="admin" />
      <header className="site-header">
        <Brand />
        <a className="text-link" href="/">返回首页 <ArrowUpRight size={15} /></a>
      </header>
      <main className="login-main" id="main-content" tabIndex={-1}>
        <section className="login-card" aria-labelledby="login-title">
          <div className="login-emblem" aria-hidden="true"><Key size={23} /></div>
          <p className="eyebrow"><span className="eyebrow-dot" /> ADMIN CONSOLE</p>
          <h1 id="login-title">管理台</h1>
          <p className="login-desc">输入管理员密码，管理题库、创建答题链接并查收成绩。</p>
          {(unavailable || message) && <InlineError>{message || '暂时无法连接服务，请稍后重试'}</InlineError>}
          <form onSubmit={submit} className="login-form" noValidate>
            <label htmlFor="admin-password">管理员密码</label>
            <div className="password-wrap">
              <input
                id="admin-password"
                name="password"
                type={show ? 'text' : 'password'}
                value={password}
                onChange={(event) => { setPassword(event.target.value); if (error) setError(''); }}
                autoComplete="current-password"
                placeholder="请输入管理员密码"
                autoFocus
                disabled={busy}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'admin-password-error' : undefined}
              />
              <button type="button" className="password-toggle" onClick={() => setShow((v) => !v)} aria-label={show ? '隐藏密码' : '显示密码'} tabIndex={0}>
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {error && <p className="form-error" id="admin-password-error" role="alert">{error}</p>}
            <button type="submit" className="btn btn-gold btn-block btn-lg" disabled={busy}>
              {busy ? '正在验证…' : '进入管理台'} {!busy && <ArrowRight size={18} />}
            </button>
          </form>
          <div className="login-foot">
            <Lock size={14} /> 仅链接创建者可进入 · 游客无法查看题目答案
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

function CreateShareModal({ open, onClose, onChanged, onExpired, notify, bank }) {
  const meta = bank.meta;
  const singleQuestions = bank.questions.filter((q) => q.type === 'single');
  const singleMax = Math.round(singleQuestions.reduce((sum, q) => sum + q.score, 0) * 100) / 100;
  const quickCount = Math.min(10, singleQuestions.length);
  const quickQuestions = [];
  if (quickCount > 0) {
    const count = quickCount;
    const seen = new Set();
    for (let i = 0; i < count; i += 1) {
      let idx = Math.floor((i * singleQuestions.length) / count);
      while (seen.has(idx) && idx < singleQuestions.length - 1) idx += 1;
      seen.add(idx);
      quickQuestions.push(singleQuestions[idx]);
    }
  }
  const quickScore = Math.round(quickQuestions.reduce((sum, q) => sum + q.score, 0) * 100) / 100;

  const presets = [
    { id: 'full', name: '综合测评', tag: '完整覆盖', desc: '全部题目；单选精确评分，简答按要点给出参考分', count: meta.questionCount, score: meta.totalScore, duration: 45 },
    { id: 'mcq', name: '客观题专项', tag: '精确评分', desc: '仅单项选择题，提交即出准确分数', count: meta.singleCount, score: singleMax, duration: 30 },
    { id: 'quick', name: '快速体验', tag: '轻量试测', desc: `从单选分布抽取 ${quickCount} 题，适合邀请同事快速体验`, count: quickCount, score: quickScore, duration: 10 },
  ];

  function defaultTitle(id) {
    if (id === 'full') return `${meta.title} · 综合测评`;
    if (id === 'mcq') return `${meta.title} · 客观题专项`;
    return `快速体验 · ${meta.title}`;
  }

  const [preset, setPreset] = useState('full');
  const [title, setTitle] = useState(defaultTitle('full'));
  const [titleEdited, setTitleEdited] = useState(false);
  const [description, setDescription] = useState('');
  const [duration, setDuration] = useState('45');
  const [durationEdited, setDurationEdited] = useState(false);
  const [expiresInDays, setExpiresInDays] = useState('7');
  const [allowRetake, setAllowRetake] = useState(true);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [created, setCreated] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPreset('full');
    setTitle(defaultTitle('full'));
    setTitleEdited(false);
    setDescription('');
    setDuration('45');
    setDurationEdited(false);
    setExpiresInDays('7');
    setAllowRetake(true);
    setBusy(false);
    setFormError('');
    setCreated(null);
    setCopied(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function closeModal() {
    if (!busy) onClose();
  }

  function choosePreset(id) {
    const oldDefault = defaultTitle(preset);
    const target = presets.find((p) => p.id === id);
    setPreset(id);
    if (!titleEdited || title === oldDefault) {
      setTitle(defaultTitle(id));
      setTitleEdited(false);
    }
    // 仅在用户没有手工改过时长时跟随预设切换，避免覆盖已填写的自定义时长。
    if (!durationEdited) setDuration(String(target.duration));
    setFormError('');
  }

  async function submit(event) {
    event.preventDefault();
    setFormError('');
    const cleanTitle = title.trim();
    if (String(duration).trim() === '') {
      setFormError('请填写答题时长；如果确实不限时，请填 0。');
      return;
    }
    const minutes = Number(duration);
    if (!cleanTitle) {
      setFormError('请填写链接名称');
      return;
    }
    if (cleanTitle.length > 80) {
      setFormError('链接名称不能超过 80 个字符');
      return;
    }
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 480) {
      setFormError('答题时长应为 0–480 分钟的整数（0 表示不限时）');
      return;
    }
    setBusy(true);
    try {
      const data = await api('/api/admin/shares', {
        method: 'POST',
        body: {
          preset,
          title: cleanTitle,
          description: description.trim(),
          durationMinutes: minutes,
          allowRetake,
          expiresInDays: Number(expiresInDays),
        },
      });
      setCreated(data.share);
      setCopied(false);
      onChanged();
      notify?.('答题链接已创建');
    } catch (err) {
      if (err.code === 'ADMIN_UNAUTHORIZED') onExpired?.();
      else setFormError(err.message || '创建失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  async function copyCreated() {
    if (!created) return;
    const ok = await copyText(created.url);
    if (ok) {
      setCopied(true);
      notify?.('已复制答题链接');
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      notify?.('复制失败，请手动选择链接复制', 'error');
    }
  }

  return (
    <Modal open={open} onClose={closeModal} ariaLabel={created ? '答题链接已生成' : '创建答题链接'} size="md">
      {created ? (
        <div className="create-success">
          <span className="confirm-icon"><Check size={25} /></span>
          <p className="eyebrow">LINK IS READY</p>
          <h2>答题链接已生成</h2>
          <p className="create-success-name">{created.label}</p>
          <div className="link-result">
            <span className="link-result-url">{created.url}</span>
            <button type="button" className="btn btn-gold btn-sm" onClick={copyCreated}>
              {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? '已复制' : '复制链接'}
            </button>
          </div>
          <div className="create-success-meta">
            <span>{PRESET_LABEL[created.preset]} · {created.questionCount} 题 · {formatNumber(created.totalScore)} 分</span>
            <span>{created.durationMinutes > 0 ? `限时 ${created.durationMinutes} 分钟` : '不限时作答'}</span>
            <span>{created.expiresAt ? `有效至 ${formatDateTime(created.expiresAt)}` : '长期有效'}</span>
          </div>
          <p className="create-success-hint"><Info size={15} /> 把链接发给答题者即可，对方无需注册账号。你也可以随时回到管理台查看成绩。</p>
          <div className="confirm-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>完成</button>
            <a className="btn btn-gold" href={created.url} target="_blank" rel="noreferrer">打开答题页 <ArrowUpRight size={16} /></a>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="create-form" noValidate>
          <p className="eyebrow">NEW ANSWER LINK</p>
          <h2>创建答题链接</h2>
          <p className="modal-lead">选好范围和规则，链接生成后即可直接发给答题者。</p>

          <label className="field-label" htmlFor="share-title">链接名称</label>
          <input
            id="share-title"
            className="text-input"
            type="text"
            value={title}
            onChange={(event) => { setTitle(event.target.value); setTitleEdited(true); if (formError) setFormError(''); }}
            maxLength={80}
            placeholder="例如：新员工培训测评 · 第一轮"
            data-autofocus
            autoComplete="off"
          />

          <div className="field-label" id="preset-label">试卷类型</div>
          <div className="preset-grid" role="group" aria-labelledby="preset-label">
            {presets.map((item) => {
              const disabled = item.count === 0;
              return (
                <button
                  type="button"
                  key={item.id}
                  className={`preset-card ${preset === item.id ? 'is-selected' : ''}`}
                  aria-pressed={preset === item.id}
                  onClick={() => choosePreset(item.id)}
                  disabled={disabled}
                >
                  <span className="preset-tag">{item.tag}</span>
                  <strong>{item.name}</strong>
                  <span className="preset-desc">{item.desc}</span>
                  <span className="preset-meta">{item.count} 题 · {formatNumber(item.score)} 分</span>
                </button>
              );
            })}
          </div>
          {preset === 'full' && (
            <p className="field-hint preset-disclosure"><Info size={13} /> 综合测评含简答题：系统按知识要点给出参考分，仅用于学习反馈，不替代人工阅卷。</p>
          )}

          <div className="form-row">
            <div>
              <label className="field-label" htmlFor="share-duration">答题时长（分钟）</label>
              <input
                id="share-duration"
                className="text-input"
                type="number"
                inputMode="numeric"
                min="0"
                max="480"
                value={duration}
                onChange={(event) => { setDuration(event.target.value); setDurationEdited(true); }}
                aria-describedby="share-duration-hint"
              />
              <p className="field-hint" id="share-duration-hint">填 0 表示不限时；留空不会自动视为不限时</p>
            </div>
            <div>
              <label className="field-label" htmlFor="share-expiry">链接有效期</label>
              <select id="share-expiry" className="text-input" value={expiresInDays} onChange={(event) => setExpiresInDays(event.target.value)}>
                <option value="7">7 天</option>
                <option value="1">1 天</option>
                <option value="30">30 天</option>
                <option value="0">长期有效</option>
              </select>
              <p className="field-hint">到期后不再接受新答卷</p>
            </div>
          </div>

          <label className="field-label" htmlFor="share-desc">开场说明（可选）</label>
          <textarea
            id="share-desc"
            className="text-input textarea-sm"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="写给答题者的一段说明，例如：本次测评约需 30 分钟，请独立完成。"
            maxLength={500}
            rows={2}
          />

          <label className="switch-row">
            <input type="checkbox" checked={allowRetake} onChange={(event) => setAllowRetake(event.target.checked)} />
            <span className="switch-track" aria-hidden="true" />
            <span>
              <strong>允许再次作答</strong>
              <small>{allowRetake ? '交卷后，答题者可以重新开始一份新答卷' : '交卷后不显示「再测一次」入口（不阻止其重新打开链接作答）'}</small>
            </span>
          </label>

          {formError && <p className="form-error" role="alert"><AlertCircle size={15} /> {formError}</p>}
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={closeModal} disabled={busy}>取消</button>
            <button type="submit" className="btn btn-gold" disabled={busy}>
              {busy ? '正在创建…' : '生成答题链接'} {!busy && <ArrowRight size={17} />}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('文件读取失败'));
    reader.readAsDataURL(file);
  });
}

function BankTab({ bank, importedAt, onChanged, notify, onExpired }) {
  const [pendingFile, setPendingFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const inputRef = useRef(null);
  const meta = bank.meta;

  function acceptFile(file) {
    setUploadError('');
    if (!file) return;
    if (!/\.(json|xlsx)$/i.test(file.name)) {
      setUploadError('仅支持 .xlsx（Excel 模板）或 .json 文件；DOCX 导入已停用。旧版 .xls 请先在 Excel 中另存为 .xlsx');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setUploadError('文件大小不能超过 2 MB');
      return;
    }
    setPendingFile(file);
  }

  async function confirmImport() {
    if (!pendingFile || uploading) return;
    setUploading(true);
    setUploadError('');
    try {
      const contentBase64 = await readFileAsBase64(pendingFile);
      const data = await api('/api/admin/bank/import', {
        method: 'POST',
        body: { filename: pendingFile.name, contentBase64 },
      });
      notify?.(`已导入「${data.bank.meta.title}」：${data.bank.meta.questionCount} 道题，${data.bank.meta.totalScore} 分`);
      setPendingFile(null);
      if (inputRef.current) inputRef.current.value = '';
      await onChanged();
    } catch (err) {
      if (err.code === 'ADMIN_UNAUTHORIZED') onExpired?.();
      else setUploadError(err.message || '导入失败，请检查文件格式');
    } finally {
      setUploading(false);
    }
  }

  async function exportBank() {
    if (exporting) return;
    setExporting(true);
    try {
      await apiDownload('/api/admin/bank/export', `${meta.title || 'test-bank'}.json`);
    } catch (err) {
      if (err.code === 'ADMIN_UNAUTHORIZED') onExpired?.();
      else notify?.(err.message || '导出题库失败，请重试', 'error');
    } finally {
      setExporting(false);
    }
  }

  async function downloadTemplate() {
    if (downloadingTemplate) return;
    setDownloadingTemplate(true);
    try {
      await apiDownload('/api/admin/bank/template', '测试题库_Excel导入模板.xlsx');
    } catch (err) {
      if (err.code === 'ADMIN_UNAUTHORIZED') onExpired?.();
      else notify?.(err.message || '下载导入模板失败，请重试', 'error');
    } finally {
      setDownloadingTemplate(false);
    }
  }

  return (
    <div className="bank-panel">
      <div className="bank-overview">
        <div>
          <p className="eyebrow"><span className="eyebrow-dot" /> ACTIVE QUESTION BANK</p>
          <h2>{meta.title}</h2>
          <p className="bank-subtitle">{meta.subtitle}{meta.issuer ? ` · ${meta.issuer}` : ''}</p>
        </div>
        <div className="bank-actions">
          <button type="button" className="btn btn-gold btn-sm" onClick={downloadTemplate} disabled={downloadingTemplate}>
            <Download size={15} /> {downloadingTemplate ? '正在准备模板…' : '下载 Excel 导入模板'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={exportBank} disabled={exporting}>
            <Download size={15} /> {exporting ? '正在导出…' : '导出 JSON'}
          </button>
        </div>
      </div>
      <div className="meta-chip-row">
        <span className="meta-chip">题目 <strong>{meta.questionCount}</strong></span>
        <span className="meta-chip">总分 <strong>{meta.totalScore}</strong></span>
        <span className="meta-chip">单项选择题 <strong>{meta.singleCount}</strong></span>
        <span className="meta-chip">简答题 <strong>{meta.shortCount}</strong></span>
        {meta.code && <span className="meta-chip">程序编码 <strong>{meta.code}</strong></span>}
        {meta.revision && <span className="meta-chip">版本 <strong>{meta.revision}</strong></span>}
        <span className="meta-chip">导入时间 <strong>{formatDateTime(importedAt)}</strong></span>
      </div>

      <div className="bank-import-block">
        <div className="bank-import-head">
          <h3>导入新题库</h3>
          <span>导入后替换当前题库；已发出的链接使用自己的发布快照，不受影响。</span>
        </div>
        <div
          className={`dropzone ${dragOver ? 'is-drag' : ''}`}
          onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(event) => { event.preventDefault(); setDragOver(false); acceptFile(event.dataTransfer.files?.[0]); }}
        >
          <span className="dropzone-icon"><Upload size={22} /></span>
          <div className="dropzone-text">
            <strong>拖入题库文件，或点击选择</strong>
            <span>支持 Excel 导入模板（.xlsx，模板内含示例）与标准 JSON，最大 2 MB</span>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => inputRef.current?.click()} disabled={uploading}>选择文件</button>
          <input
            ref={inputRef}
            type="file"
            className="visually-hidden"
            accept=".xlsx,.json,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(event) => acceptFile(event.target.files?.[0])}
            tabIndex={-1}
          />
        </div>
        {uploadError && <p className="form-error" role="alert"><AlertCircle size={15} /> {uploadError}</p>}
        {pendingFile && (
          <div className="import-confirm">
            <div className="import-file">
              <FileText size={20} />
              <div><strong>{pendingFile.name}</strong><span>{(pendingFile.size / 1024).toFixed(1)} KB · 将替换当前题库</span></div>
            </div>
            <div className="import-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setPendingFile(null); if (inputRef.current) inputRef.current.value = ''; }} disabled={uploading}>取消</button>
              <button type="button" className="btn btn-gold btn-sm" onClick={confirmImport} disabled={uploading}>
                {uploading ? '正在导入…' : '确认导入'}
              </button>
            </div>
          </div>
        )}
        <p className="bank-import-hint"><Info size={14} /> Excel 导入请先点上方「下载 Excel 导入模板」；模板内含「使用说明」与示例，按表头填写后上传。旧版 DOCX 导入已停用；也可导出/导入标准 JSON。</p>
      </div>

      <details className="bank-preview">
        <summary><span>查看题库内容</span><small>{meta.questionCount} 道题，点击展开</small></summary>
        <div className="bank-question-list">
          {bank.questions.map((q, index) => (
            <details className="bank-question" key={q.id}>
              <summary>
                <span className="bank-q-no">{String(index + 1).padStart(2, '0')}</span>
                <span className="bank-q-type">{q.type === 'single' ? '单选' : '简答'}</span>
                <span className="bank-q-stem">{q.stem}</span>
                <span className="bank-q-score">{formatNumber(q.score)} 分</span>
              </summary>
              <div className="bank-q-body">
                {q.type === 'single' ? (
                  <>
                    <ol className="bank-q-options">
                      {q.options.map((option) => (
                        <li key={option.key} className={option.key === q.answer ? 'is-answer' : ''}>
                          <span>{option.key}</span>{option.text}{option.key === q.answer && <em>正确答案</em>}
                        </li>
                      ))}
                    </ol>
                    {q.explanation && <p className="bank-q-explanation"><strong>解析</strong>{q.explanation}</p>}
                  </>
                ) : (
                  <>
                    <div className="bank-short-ref"><strong>参考答案</strong><ul>{q.referenceAnswer.map((text, i) => <li key={i}>{text}</li>)}</ul></div>
                    <p className="bank-q-rubric">评分要点：{q.rubric.groups.map((g) => `${g.label}（${g.points} 分）`).join('；')}</p>
                  </>
                )}
                {q.sourcePage && <span className="bank-q-page">原文依据：{q.sourcePage}</span>}
              </div>
            </details>
          ))}
        </div>
      </details>
    </div>
  );
}

function AttemptsTab({ attempts, total, onOpen, notify, onExpired }) {
  const [exporting, setExporting] = useState(false);
  // 在完整列表内，为同一链接下的同名重复作答标出“第 N 次”（按开始/提交先后）。
  const ordinalByAttempt = new Map();
  const countByName = new Map();
  if (total <= attempts.length) {
    for (const a of [...attempts].reverse()) {
      const key = `${a.shareId}\u0000${a.name}`;
      const n = (countByName.get(key) || 0) + 1;
      countByName.set(key, n);
      ordinalByAttempt.set(a.id, { n, repeated: false });
    }
    for (const [key, count] of countByName) {
      if (count > 1) {
        for (const a of attempts) {
          if (`${a.shareId}\u0000${a.name}` === key) ordinalByAttempt.get(a.id).repeated = true;
        }
      }
    }
  }

  async function exportCsv() {
    if (exporting) return;
    setExporting(true);
    try {
      await apiDownload('/api/admin/attempts/export.csv', 'test-bank-attempts.csv');
    } catch (err) {
      if (err.code === 'ADMIN_UNAUTHORIZED') onExpired?.();
      else notify?.(err.message || '导出成绩失败，请重试', 'error');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="attempts-panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow"><span className="eyebrow-dot" /> RESULTS</p>
          <h2>成绩记录</h2>
          <p className="panel-sub">
            共 {total} 份已提交答卷，按提交时间从新到旧排列。
            {total > attempts.length ? ` 当前显示最近 ${attempts.length} 份，完整记录请导出 CSV。` : ''}
          </p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={exportCsv} disabled={exporting}>
          <Download size={15} /> {exporting ? '正在导出…' : '导出 CSV'}
        </button>
      </div>
      {attempts.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon"><Chart size={26} /></span>
          <h3>还没有人交卷</h3>
          <p>创建一条答题链接并发给同事，提交的记录会自动出现在这里。</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="attempts-table">
            <thead>
              <tr>
                <th>姓名</th>
                <th>答题链接</th>
                <th>得分</th>
                <th>得分率</th>
                <th>单选</th>
                <th>简答</th>
                <th>用时</th>
                <th>提交时间</th>
                <th><span className="visually-hidden">操作</span></th>
              </tr>
            </thead>
            <tbody>
              {attempts.map((a) => (
                <tr key={a.id}>
                  <td>
                    <strong className="attempt-name">{a.name}</strong>
                    {ordinalByAttempt.get(a.id)?.repeated && (
                      <span className="attempt-ordinal">第 {ordinalByAttempt.get(a.id).n} 次</span>
                    )}
                  </td>
                  <td><span className="attempt-share-label">{a.shareLabel}</span></td>
                  <td><span className="attempt-score">{formatNumber(a.totalScore)}</span><span className="muted"> / {formatNumber(a.maxScore)}</span></td>
                  <td><span className="percent-pill">{formatNumber(a.percent)}%</span></td>
                  <td>{a.objectiveMax > 0 ? <><strong>{formatNumber(a.objectiveScore)}</strong><span className="muted"> / {formatNumber(a.objectiveMax)}</span></> : <span className="muted">—</span>}</td>
                  <td>{a.shortMax > 0 ? <><strong>{formatNumber(a.shortScore)}</strong><span className="muted"> / {formatNumber(a.shortMax)}</span></> : <span className="muted">—</span>}</td>
                  <td>{formatDuration(a.durationSeconds)}</td>
                  <td><span className="attempt-time">{formatDateTime(a.submittedAt)}</span></td>
                  <td><button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpen(a.id)}>查看答卷</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AttemptDetailModal({ attemptId, onClose, onExpired }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!attemptId) return undefined;
    let cancelled = false;
    setData(null);
    setError('');
    setLoading(true);
    api(`/api/admin/attempts/${attemptId}`)
      .then((res) => { if (!cancelled) setData(res); })
      .catch((err) => {
        if (cancelled) return;
        if (err.code === 'ADMIN_UNAUTHORIZED') { onExpired(); onClose(); return; }
        setError(err.message || '读取答卷失败');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptId]);

  return (
    <Modal open={Boolean(attemptId)} onClose={onClose} ariaLabel="答卷详情" size="xl">
      {loading && <div className="modal-loading"><span className="loading-ring" aria-hidden="true" /><p>正在读取答卷…</p></div>}
      {error && <div className="modal-loading"><p className="form-error" role="alert">{error}</p></div>}
      {data && (
        <div className="attempt-detail">
          <header className="attempt-detail-head">
            <div>
              <p className="eyebrow">ANSWER SCRIPT</p>
              <h2>{data.attempt.name} 的答卷</h2>
              <p>{data.attempt.shareLabel} · 提交于 {formatDateTime(data.attempt.submittedAt)} · 用时 {formatDuration(data.attempt.durationSeconds)}</p>
            </div>
            <div className="attempt-detail-score">
              <strong>{formatNumber(data.summary.totalScore)}</strong><span>/ {formatNumber(data.summary.maxScore)} 分</span>
              <small>得分率 {formatNumber(data.summary.percent)}%</small>
            </div>
          </header>
          <ReviewList review={data.result.review} />
        </div>
      )}
    </Modal>
  );
}

function DeleteShareModal({ target, onClose, onDeleted, onExpired, notify }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (target) { setError(''); setBusy(false); }
  }, [target]);

  async function confirm() {
    if (!target || busy) return;
    setBusy(true);
    setError('');
    try {
      await api(`/api/admin/shares/${target.id}`, { method: 'DELETE' });
      notify?.('答题链接已删除');
      onDeleted();
      onClose();
    } catch (err) {
      if (err.code === 'ADMIN_UNAUTHORIZED') onExpired?.();
      else setError(err.message || '删除失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={Boolean(target)} onClose={() => { if (!busy) onClose(); }} ariaLabel="删除答题链接" size="sm">
      {target && (
        <div className="confirm-content">
          <span className="confirm-icon is-danger"><Trash size={23} /></span>
          <p className="eyebrow">DELETE LINK</p>
          <h2>删除这条链接？</h2>
          <p className="confirm-desc">
            「{target.label}」将被永久删除，通过它产生的 {target.attemptsCount ?? 0} 份答卷记录也会一并清除，无法恢复。如果只是想停止接收新答卷，建议改为「停用」。
          </p>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="confirm-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy} data-autofocus>取消</button>
            <button type="button" className="btn btn-danger" onClick={confirm} disabled={busy}>
              {busy ? '正在删除…' : '确认删除'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function StopShareModal({ target, busy, onClose, onConfirm }) {
  const inProgress = target ? Math.max(0, (target.attemptsCount ?? 0) - (target.submittedCount ?? 0)) : 0;
  return (
    <Modal open={Boolean(target)} onClose={() => { if (!busy) onClose(); }} ariaLabel="停用答题链接" size="sm">
      {target && (
        <div className="confirm-content">
          <span className="confirm-icon"><Stop size={23} /></span>
          <p className="eyebrow">PAUSE ANSWER LINK</p>
          <h2>停用这条链接？</h2>
          <p className="confirm-desc">
            停用后将立即停止接收新答卷。{inProgress > 0 ? `当前正在作答的 ${inProgress} 人不受影响，仍可继续保存并正常交卷。` : '当前无人正在作答。'}之后可随时重新启用。
          </p>
          <div className="confirm-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy} data-autofocus>取消</button>
            <button type="button" className="btn btn-gold" onClick={onConfirm} disabled={busy}>
              {busy ? '正在停用…' : '确认停用'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function AdminDashboard({ session, onLogout, onExpired }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState('shares');
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [stopTarget, setStopTarget] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [busyShareId, setBusyShareId] = useState(null);
  const [toast, setToast] = useState(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const toastTimer = useRef(null);

  const notify = useCallback((message, type = 'ok') => {
    setToast({ message, type });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), type === 'error' ? 7000 : 3600);
  }, []);

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setLoadError('');
    }
    try {
      const next = await fetchDashboardData();
      setData(next);
      setLoadError('');
    } catch (err) {
      if (err.code === 'ADMIN_UNAUTHORIZED') {
        onExpired();
        return;
      }
      if (silent) notify(err.message || '刷新数据失败', 'error');
      else setLoadError(err.message || '加载失败，请稍后重试');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [notify, onExpired]);

  useEffect(() => {
    load(false);
    return () => window.clearTimeout(toastTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function refreshQuiet() {
    await load(true);
  }

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try { await api('/api/admin/logout', { method: 'POST' }); } catch { /* 无论服务端是否成功，本地退出登录态 */ }
    onLogout();
  }

  async function toggleShare(share) {
    if (busyShareId) return;
    setBusyShareId(share.id);
    try {
      const result = await api(`/api/admin/shares/${share.id}`, { method: 'PATCH', body: { active: !share.active } });
      notify(result.share.active ? '链接已重新启用，可继续接收答卷' : '链接已停用，不再接收新答卷；已开始的作答仍可交卷');
      await refreshQuiet();
    } catch (err) {
      if (err.code === 'ADMIN_UNAUTHORIZED') onExpired();
      else notify(err.message || '操作失败', 'error');
    } finally {
      setBusyShareId(null);
    }
  }

  async function confirmStopShare() {
    const target = stopTarget;
    if (!target) return;
    await toggleShare(target);
    setStopTarget(null);
  }

  async function copyShareUrl(share) {
    const ok = await copyText(share.url);
    if (ok) notify('已复制答题链接');
    else notify('复制失败，请手动选择链接复制', 'error');
  }

  if (loading && !data) return <LoadingScreen label="正在加载管理台…" />;
  if (loadError && !data) {
    return (
      <div className="admin-error-screen">
        <Ambient variant="admin" />
        <Brand />
        <main id="main-content" tabIndex={-1}>
          <span className="confirm-icon is-danger"><AlertCircle size={25} /></span>
          <p className="eyebrow">CONNECTION INTERRUPTED</p>
          <h1>管理台暂时无法加载</h1>
          <p>{loadError}</p>
          <div className="error-actions">
            <button type="button" className="btn btn-gold" onClick={() => load(false)}>重新加载 <Refresh size={16} /></button>
            <button type="button" className="btn btn-ghost" onClick={handleLogout}>退出登录</button>
          </div>
        </main>
      </div>
    );
  }
  if (!data) return null;

  const { overview, bank, shares, attempts, attemptsTotal, bankImportedAt } = data;
  const stats = overview.stats;
  const tabs = [
    { id: 'shares', label: '链接与测评', icon: LinkIcon, count: shares.length },
    { id: 'bank', label: '题库管理', icon: BookOpen, count: overview.bank?.questionCount },
    { id: 'attempts', label: '成绩记录', icon: Chart, count: attemptsTotal },
  ];

  function handleTabKeyDown(event, currentId) {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = tabs.findIndex((item) => item.id === currentId);
    let nextIndex = index;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabs.length - 1;
    const next = tabs[nextIndex];
    setTab(next.id);
    window.requestAnimationFrame(() => document.getElementById(`admin-tab-${next.id}`)?.focus());
  }

  return (
    <div className="admin-page">
      <Ambient variant="admin" />
      <header className="admin-topbar">
        <Brand href="/" />
        <div className="admin-topbar-right">
          <span className="admin-env"><span className="status-dot" /> {session.publicBaseUrl ? '公开测试链接已启用' : '本地服务运行中'}</span>
          <a className="btn btn-text btn-sm admin-home-link" href="/">查看首页 <ArrowUpRight size={14} /></a>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout} disabled={loggingOut}>
            <LogOut size={15} /> {loggingOut ? '退出中…' : '退出'}
          </button>
        </div>
      </header>

      <main className="admin-main" id="main-content" tabIndex={-1}>
        <div className="admin-heading">
          <div>
            <p className="eyebrow"><span className="eyebrow-dot" /> ADMIN CONSOLE</p>
            <h1>测评控制台</h1>
            <p className="admin-sub">管理你的题库、创建答题链接，并查收每一份作答。</p>
          </div>
          <button type="button" className="btn btn-gold btn-lg" onClick={() => setCreateOpen(true)}>
            <Plus size={18} /> 创建答题链接
          </button>
        </div>

        <section className="admin-stats" aria-label="概览数据">
          <div className="admin-stat">
            <span className="stat-icon"><BookOpen size={19} /></span>
            <span className="stat-label">当前题库</span>
            <strong>{overview.bank?.questionCount ?? 0}<small> 题</small></strong>
            <span className="stat-sub">单项选择 {overview.bank?.singleCount ?? 0} 道 · 简答 {overview.bank?.shortCount ?? 0} 道</span>
          </div>
          <div className="admin-stat">
            <span className="stat-icon"><Sparkle size={19} /></span>
            <span className="stat-label">试卷满分</span>
            <strong>{formatNumber(overview.bank?.totalScore ?? 0)}<small> 分</small></strong>
            <span className="stat-sub">{overview.bank?.meta?.code || '题库'} · {overview.bank?.meta?.revision ? `${overview.bank.meta.revision} 版` : '当前版本'}</span>
          </div>
          <div className="admin-stat">
            <span className="stat-icon"><LinkIcon size={19} /></span>
            <span className="stat-label">答题链接</span>
            <strong>{stats.shares}<small> 条</small></strong>
            <span className="stat-sub">其中开放中 {stats.activeShares} 条</span>
          </div>
          <div className="admin-stat">
            <span className="stat-icon"><Chart size={19} /></span>
            <span className="stat-label">已提交答卷</span>
            <strong>{stats.submitted}<small> 份</small></strong>
            <span className="stat-sub">平均得分率 {stats.averagePercent == null ? '—' : `${formatNumber(stats.averagePercent)}%`}</span>
          </div>
        </section>

        <div className="admin-tabs" role="tablist" aria-label="管理台栏目">
          {tabs.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                id={`admin-tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                aria-controls={`admin-panel-${item.id}`}
                tabIndex={tab === item.id ? 0 : -1}
                className={`admin-tab ${tab === item.id ? 'is-active' : ''}`}
                onClick={() => setTab(item.id)}
                onKeyDown={(event) => handleTabKeyDown(event, item.id)}
              >
                <Icon size={17} /> {item.label} <span>{item.count ?? 0}</span>
              </button>
            );
          })}
        </div>

        <section
          className="admin-panel"
          role="tabpanel"
          id={`admin-panel-${tab}`}
          aria-labelledby={`admin-tab-${tab}`}
          tabIndex={0}
        >
          {tab === 'shares' && (
            <div className="shares-panel">
              <div className="panel-head">
                <div>
                  <p className="eyebrow"><span className="eyebrow-dot" /> SHARE LINKS</p>
                  <h2>答题链接</h2>
                  <p className="panel-sub">每条链接都保存了发布时的试卷快照。停用会立即停止接收新答卷；已开始作答的人仍可继续并正常交卷。</p>
                </div>
              </div>
              {shares.length === 0 ? (
                <div className="empty-state">
                  <span className="empty-icon"><LinkIcon size={26} /></span>
                  <h3>还没有答题链接</h3>
                  <p>创建一条链接，把它发给需要参加测评的人。</p>
                  <button type="button" className="btn btn-gold" onClick={() => setCreateOpen(true)}><Plus size={17} /> 创建第一条链接</button>
                </div>
              ) : (
                <div className="share-list">
                  {shares.map((share) => (
                    <article className={`share-card status-${share.status}`} key={share.id}>
                      <div className="share-card-head">
                        <div className="share-card-title">
                          <div className="share-badges">
                            <span className={`status-badge ${share.status}`}><span className="status-dot" />{share.status === 'open' ? '开放中' : share.status === 'disabled' ? '已停用' : '已过期'}</span>
                            <span className="preset-badge">{PRESET_LABEL[share.preset]}</span>
                            <span className="created-at">创建于 {formatDateTime(share.createdAt)}</span>
                          </div>
                          <h3>{share.label}</h3>
                          {share.description && <p className="share-description">{share.description}</p>}
                        </div>
                        <div className="share-answer-count">
                          <strong>{share.submittedCount}</strong><span>份已交卷</span>
                        </div>
                      </div>
                      <div className="share-meta-row">
                        <span>{share.questionCount} 道题</span>
                        <i />
                        <span>满分 {formatNumber(share.totalScore)} 分</span>
                        <i />
                        <span>{share.durationMinutes > 0 ? `限时 ${share.durationMinutes} 分钟` : '不限时'}</span>
                        <i />
                        <span>{share.expiresAt ? `有效至 ${formatDateTime(share.expiresAt)}` : '长期有效'}</span>
                        {share.attemptsCount > share.submittedCount && <><i /><span>作答中 {share.attemptsCount - share.submittedCount} 人</span></>}
                      </div>
                      <div className="share-url-row">
                        <span className="share-url" title={share.url}>{share.url}</span>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyShareUrl(share)}><Copy size={15} /> 复制链接</button>
                      </div>
                      <div className="share-card-foot">
                        <span className="share-permission">{share.allowRetake ? '允许再次作答' : '交卷后不再显示再测入口'}</span>
                        <div className="share-actions">
                          <a className="btn btn-text btn-sm" href={share.url} target="_blank" rel="noreferrer">打开答题页 <ArrowUpRight size={15} /></a>
                          {share.active && !share.expired ? (
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStopTarget(share)} disabled={busyShareId === share.id}>
                              <Stop size={15} /> {busyShareId === share.id ? '处理中…' : '停用'}
                            </button>
                          ) : (
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => toggleShare(share)} disabled={busyShareId === share.id || share.expired}>
                              <Refresh size={15} /> {share.expired ? '已过期' : busyShareId === share.id ? '处理中…' : '重新启用'}
                            </button>
                          )}
                          <button type="button" className="btn btn-icon-text btn-sm" onClick={() => setDeleteTarget(share)} aria-label={`删除链接 ${share.label}`}><Trash size={15} /> 删除</button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'bank' && <BankTab bank={bank} importedAt={bankImportedAt} onChanged={refreshQuiet} notify={notify} onExpired={onExpired} />}
          {tab === 'attempts' && (
            <AttemptsTab
              attempts={attempts}
              total={attemptsTotal}
              onOpen={(id) => setDetailId(id)}
              notify={notify}
              onExpired={onExpired}
            />
          )}
        </section>

        <div className="admin-footer-note">
          <Lock size={14} /> 管理接口需要登录；公共答题链接只能看到题目，不会下发答案。数据保存在这台电脑的本地 SQLite 中。
        </div>
      </main>

      <SiteFooter />

      <CreateShareModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onChanged={refreshQuiet}
        onExpired={onExpired}
        notify={notify}
        bank={bank}
      />
      <AttemptDetailModal attemptId={detailId} onClose={() => setDetailId(null)} onExpired={onExpired} />
      <DeleteShareModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={refreshQuiet}
        onExpired={onExpired}
        notify={notify}
      />
      <StopShareModal
        target={stopTarget}
        busy={Boolean(stopTarget && busyShareId === stopTarget.id)}
        onClose={() => { if (!busyShareId) setStopTarget(null); }}
        onConfirm={confirmStopShare}
      />

      {toast && (
        <div className={`toast toast-${toast.type}`} role="status" aria-live="polite">
          {toast.type === 'error' ? <AlertCircle size={17} /> : <Check size={17} />}
          <span>{toast.message}</span>
          <button type="button" className="toast-close" onClick={() => setToast(null)} aria-label="关闭提示">×</button>
        </div>
      )}
    </div>
  );
}

export default function Admin() {
  const [session, setSession] = useState(null);
  const [checking, setChecking] = useState(true);

  const checkSession = useCallback(async () => {
    setChecking(true);
    try {
      const data = await api('/api/admin/session');
      setSession(data);
    } catch (err) {
      setSession({ authenticated: false, unavailable: true, message: err.message });
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  const handleLogout = useCallback(() => setSession({ authenticated: false }), []);
  const handleExpired = useCallback(() => setSession({
    authenticated: false,
    message: '登录已过期，请重新输入管理员密码。未提交的更改不会保留。',
  }), []);

  if (checking && session === null) return <LoadingScreen label="正在检查管理员登录状态…" />;
  if (!session?.authenticated) {
    return <AdminLogin onSuccess={checkSession} unavailable={session?.unavailable} message={session?.message} />;
  }
  return <AdminDashboard session={session} onLogout={handleLogout} onExpired={handleExpired} />;
}
