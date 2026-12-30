import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Ambient, Brand, LoadingScreen, Modal, SiteFooter } from '../components.jsx';
import { ArrowRight, Check, Clock, Info, Refresh, Shield, Sparkle } from '../icons.jsx';
import { formatDateTime } from '../utils.js';
import QuizScreen from '../QuizScreen.jsx';
import ResultScreen from '../ResultScreen.jsx';

function sessionGet(key) {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
function sessionSet(key, value) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // 某些隐私模式下 sessionStorage 不可用，答题仍可继续。
  }
}

function errorCopy(error) {
  switch (error?.code) {
    case 'SHARE_DISABLED':
      return { code: 'LINK CLOSED', title: '这个答题链接已停止接收新答卷。', message: '链接创建者暂停了新的作答入口。如果你已经开始作答，重新打开本链接即可继续完成并交卷；否则请联系对方重新获取入口。' };
    case 'SHARE_EXPIRED':
      return { code: 'LINK EXPIRED', title: '这个答题链接已过期。', message: '链接的有效期已经结束。请向链接创建者索取新的答题入口。' };
    case 'SHARE_NOT_FOUND':
      return { code: '404 · NOT FOUND', title: '没有找到这份测评。', message: '请检查链接是否完整，或者向发送者确认链接是否正确。' };
    case 'ATTEMPT_UNAUTHORIZED':
      return { code: 'SESSION ENDED', title: '答题凭证已失效。', message: '请重新打开邀请链接开始。' };
    case 'NETWORK_ERROR':
      return { code: 'OFFLINE', title: '暂时连接不上服务。', message: '请确认电脑的网络与服务正在运行，然后重试。' };
    default:
      return { code: 'UNAVAILABLE', title: '暂时无法打开这份测评。', message: error?.message || '请稍后重试，或联系链接创建者。' };
  }
}

function ShareLanding({ info, onStart, starting, startError }) {
  const [name, setName] = useState('');
  const [localError, setLocalError] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    const value = name.trim();
    if (!value) {
      setLocalError('请先填写你的姓名或昵称，再开始答题。');
      return;
    }
    setLocalError('');
    await onStart(value);
  }

  return (
    <div className="landing-page">
      <Ambient variant="share" />
      <header className="share-header">
        <Brand />
        <span className="invite-pill"><Sparkle size={14} /> 邀请测评</span>
      </header>
      <main className="landing-main" id="main-content" tabIndex={-1}>
        <section className="landing-copy">
          <p className="eyebrow"><span className="eyebrow-dot" /> ASSESSMENT INVITATION</p>
          <h1 className="landing-title">{info.title}</h1>
          {info.description && <p className="landing-desc">{info.description}</p>}
          <div className="landing-stats">
            <div className="landing-stat"><strong>{info.questionCount}</strong><span>题<small>试卷题量</small></span></div>
            <div className="landing-stat"><strong>{info.totalScore}</strong><span>分<small>试卷满分</small></span></div>
            <div className="landing-stat"><strong>{info.durationMinutes > 0 ? info.durationMinutes : '∞'}</strong><span>{info.durationMinutes > 0 ? '分钟' : '不限时'}<small>答题时间</small></span></div>
          </div>
          <div className="landing-composition">
            {info.singleCount > 0 && <span><Check size={14} /> 单项选择 {info.singleCount} 题</span>}
            {info.shortCount > 0 && <span><Check size={14} /> 简答 {info.shortCount} 题</span>}
          </div>
          {info.hasShort && (
            <p className="landing-disclosure" role="note">
              <Info size={16} />
              <span>本测评含简答题：系统按知识要点关键词给出参考分，仅用于学习反馈，不替代人工阅卷。</span>
            </p>
          )}
          <div className="landing-meta">
            <span><Clock size={15} /> {info.durationMinutes > 0 ? `限时 ${info.durationMinutes} 分钟` : '不限时作答'}</span>
            <span><Shield size={15} /> 提交即出分</span>
            {info.expiresAt && <span>截止 {formatDateTime(info.expiresAt)}</span>}
          </div>
        </section>

        <section className="start-panel" aria-label="开始答题">
          <div className="start-panel-glow" aria-hidden="true" />
          <div className="start-panel-head">
            <span className="start-panel-tag">START THE ASSESSMENT</span>
            <h2>准备好了吗？</h2>
            <p>留下一个称呼，马上开始作答。</p>
          </div>
          <form className="start-form" onSubmit={handleSubmit} noValidate>
            <label htmlFor="participant-name">你的姓名或昵称</label>
            <input
              id="participant-name"
              name="name"
              type="text"
              value={name}
              onChange={(event) => { setName(event.target.value); if (localError) setLocalError(''); }}
              placeholder="例如：张工 / 小李"
              maxLength={40}
              autoComplete="name"
              aria-invalid={Boolean(localError)}
              aria-describedby={localError ? 'name-error' : undefined}
            />
            {(localError || startError) && <p className="form-error" id={localError ? 'name-error' : undefined} role="alert">{localError || startError}</p>}
            <button type="submit" className="btn btn-gold btn-block btn-lg" disabled={starting}>
              {starting ? '正在准备你的试卷…' : '开始答题'} {!starting && <ArrowRight size={18} />}
            </button>
          </form>
          <div className="start-panel-notes">
            <p><Check size={14} /> 无需注册账号，只填写称呼</p>
            <p><Check size={14} /> 提交后立即显示成绩与解析</p>
            <p><Check size={14} /> {info.allowRetake ? '支持再次作答，每次成绩都会记录' : '交卷后不显示「再测一次」入口'}</p>
          </div>
          <div className="start-panel-foot">
            <LockMini /> <span>答案在服务端判分 · 提交前不可见</span>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

function LockMini() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function ShareErrorPage({ error, onRetry }) {
  const copy = errorCopy(error);
  return (
    <div className="error-page">
      <Ambient variant="share" />
      <header className="share-header">
        <Brand />
      </header>
      <main className="error-main" id="main-content" tabIndex={-1}>
        <span className="error-code">{copy.code}</span>
        <h1>{copy.title}</h1>
        <p>{copy.message}</p>
        <div className="error-actions">
          <button type="button" className="btn btn-gold" onClick={onRetry}>重新加载 <Refresh size={16} /></button>
          <a className="btn btn-ghost" href="/">返回首页</a>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

export default function Share({ token }) {
  const attemptKey = `aurum_attempt_${token}`;
  const [phase, setPhase] = useState('boot');
  const [info, setInfo] = useState(null);
  const [session, setSession] = useState(null);
  const [error, setError] = useState(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');
  const [retakeOpen, setRetakeOpen] = useState(false);
  const [retakeError, setRetakeError] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function init() {
      setPhase('boot');
      setError(null);
      setStartError('');
      const stored = token ? sessionGet(attemptKey) : null;
      if (stored) {
        try {
          const data = await api('/api/attempts/current', { token: stored });
          if (cancelled) return;
          const next = { token: stored, attempt: data.attempt, exam: data.exam, answers: data.answers || {}, result: data.result || null };
          setSession(next);
          setInfo({ title: data.exam.title });
          setPhase(data.result ? 'result' : 'quiz');
          return;
        } catch (err) {
          if (err.code === 'ATTEMPT_UNAUTHORIZED') {
            try { window.sessionStorage.removeItem(attemptKey); } catch { /* ignore */ }
          } else if (err.code === 'SHARE_DISABLED' || err.code === 'SHARE_EXPIRED' || err.code === 'NETWORK_ERROR') {
            if (!cancelled) { setError(err); setPhase('error'); }
            return;
          }
        }
      }
      try {
        const data = await api(`/api/share/${encodeURIComponent(token)}`);
        if (cancelled) return;
        setInfo(data.share);
        setPhase('landing');
      } catch (err) {
        if (!cancelled) { setError(err); setPhase('error'); }
      }
    }
    init();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    if (phase === 'result' && session) document.title = `成绩单 · ${session.exam.title} · 测试题库`;
    else if (info?.title) document.title = `${info.title} · 测试题库`;
    return () => { /* 离开页面后由下一个页面重新设置标题 */ };
  }, [info, phase, session]);

  async function startAttempt(name) {
    setStarting(true);
    setStartError('');
    try {
      const data = await api(`/api/share/${encodeURIComponent(token)}/attempts`, { method: 'POST', body: { name } });
      sessionSet(attemptKey, data.attemptToken);
      const next = { token: data.attemptToken, attempt: data.attempt, exam: data.exam, answers: {}, result: null };
      setSession(next);
      setPhase('quiz');
      window.scrollTo({ top: 0, behavior: 'auto' });
      return { ok: true };
    } catch (err) {
      if (err.code === 'SHARE_DISABLED' || err.code === 'SHARE_EXPIRED' || err.code === 'SHARE_NOT_FOUND') {
        setError(err);
        setPhase('error');
        return { ok: false, error: err };
      }
      setStartError(err.message || '暂时无法开始答题，请稍后重试。');
      return { ok: false, error: err };
    } finally {
      setStarting(false);
    }
  }

  function handleSubmitted(result, attempt) {
    setSession((prev) => (prev ? { ...prev, attempt, result, answers: null } : prev));
    setPhase('result');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function handleFatal(err) {
    setError(err);
    setPhase('error');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  async function confirmRetake() {
    setRetakeError('');
    const result = await startAttempt(session?.attempt?.name || '');
    if (result.ok) setRetakeOpen(false);
    else setRetakeError(result.error?.message || '暂时无法开始新的答卷，请稍后重试。');
  }

  if (phase === 'boot') return <LoadingScreen label="正在准备你的测评…" />;
  if (phase === 'error') return <ShareErrorPage error={error} onRetry={() => window.location.reload()} />;
  if (phase === 'landing') {
    return <ShareLanding info={info} onStart={startAttempt} starting={starting} startError={startError} />;
  }
  if (phase === 'quiz' && session) {
    return <QuizScreen session={session} onSubmitted={handleSubmitted} onFatal={handleFatal} />;
  }
  if (phase === 'result' && session) {
    return (
      <>
        <ResultScreen session={session} onRetake={() => { setRetakeError(''); setRetakeOpen(true); }} />
        <Modal
          open={retakeOpen}
          onClose={() => { if (!starting) setRetakeOpen(false); }}
          ariaLabel="再测一次"
          size="sm"
        >
          <div className="confirm-content">
            <span className="confirm-icon"><Refresh size={23} /></span>
            <p className="eyebrow">START A NEW ATTEMPT</p>
            <h2>再测一次？</h2>
            <p className="confirm-desc">
              系统会新建一份答卷并重新计时，提交后会立即显示新的成绩。上一次的成绩仍会保留在后台记录中。
            </p>
            {retakeError && <p className="form-error" role="alert">{retakeError}</p>}
            <div className="confirm-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setRetakeOpen(false)} disabled={starting}>取消</button>
              <button type="button" className="btn btn-gold" data-autofocus onClick={confirmRetake} disabled={starting}>
                {starting ? '正在新建答卷…' : '开始新答卷'} {!starting && <ArrowRight size={16} />}
              </button>
            </div>
          </div>
        </Modal>
      </>
    );
  }
  return <LoadingScreen label="正在加载…" />;
}
