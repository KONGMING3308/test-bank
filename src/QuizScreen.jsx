import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Brand, Modal } from './components.jsx';
import { Check, ChevronLeft, ChevronRight, Clock, Close, Grid, Info, Refresh } from './icons.jsx';
import { formatCountdown, preferredScrollBehavior } from './utils.js';

function isAnswered(question, answers) {
  const value = answers[question.id];
  if (question.type === 'short') return typeof value === 'string' && value.trim().length > 0;
  return typeof value === 'string' && value.length > 0;
}

export default function QuizScreen({ session, onSubmitted, onFatal }) {
  const { exam, attempt, token } = session;
  const questions = exam.questions;
  const total = questions.length;
  const [answers, setAnswers] = useState(() => session.answers || {});
  const [current, setCurrent] = useState(0);
  const [savedState, setSavedState] = useState('saved');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [timeUp, setTimeUp] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [timerAnnouncement, setTimerAnnouncement] = useState('');

  const initialSkip = useRef(true);
  const saveSeq = useRef(0);
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const submitRef = useRef(null);
  const submittingRef = useRef(false);
  const autoNextAtRef = useRef(0);
  const previousRemainingRef = useRef(null);
  const onSubmittedRef = useRef(onSubmitted);
  const onFatalRef = useRef(onFatal);
  const stemRef = useRef(null);
  const focusStemRef = useRef(false);
  const optionRefs = useRef(new Map());
  const sheetRef = useRef(null);
  const sheetCloseRef = useRef(null);
  const sheetToggleRef = useRef(null);
  onSubmittedRef.current = onSubmitted;
  onFatalRef.current = onFatal;

  const [remaining, setRemaining] = useState(() => {
    const initial = attempt.remainingSeconds;
    return initial == null ? null : Math.max(0, initial);
  });
  const deadlineRef = useRef(
    attempt.remainingSeconds == null ? null : Date.now() + attempt.remainingSeconds * 1000,
  );

  const answeredCount = questions.reduce((sum, q) => sum + (isAnswered(q, answers) ? 1 : 0), 0);
  const unansweredCount = total - answeredCount;
  const question = questions[current];
  const currentValue = answers[question.id] ?? '';
  const currentAnswered = isAnswered(question, answers);

  async function finishFromServer() {
    try {
      const data = await api('/api/attempts/current', { token });
      if (data.result) onSubmittedRef.current(data.result, data.attempt);
      else setSubmitError('暂时还没有可显示的成绩，请稍后再试。');
    } catch (err) {
      if (err.code === 'SHARE_DISABLED' || err.code === 'ATTEMPT_UNAUTHORIZED') onFatalRef.current(err);
      else setSubmitError(err.message || '读取成绩失败，请重试。');
    }
  }

  async function saveNow(silent = false) {
    const seq = ++saveSeq.current;
    if (!silent) setSavedState('saving');
    try {
      await api('/api/attempts/current', {
        method: 'PATCH', token, body: { answers: answersRef.current },
      });
      if (seq === saveSeq.current) setSavedState('saved');
    } catch (err) {
      if (seq !== saveSeq.current) return;
      if (err.code === 'ATTEMPT_EXPIRED' || err.code === 'ALREADY_SUBMITTED') {
        await finishFromServer();
      } else if (err.code === 'SHARE_DISABLED' || err.code === 'ATTEMPT_UNAUTHORIZED') {
        onFatalRef.current(err);
      } else {
        setSavedState('error');
      }
    }
  }

  async function submitCurrent(fromTimer = false) {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError('');
    setConfirmOpen(false);
    setSheetOpen(false);
    if (fromTimer) setTimeUp(true);
    try {
      const data = await api('/api/attempts/current/submit', {
        method: 'POST', token, body: { answers: answersRef.current },
      });
      onSubmittedRef.current(data.result, data.attempt);
    } catch (err) {
      submittingRef.current = false;
      setSubmitting(false);
      if (err.code === 'ATTEMPT_EXPIRED' || err.code === 'ALREADY_SUBMITTED') {
        await finishFromServer();
      } else if (err.code === 'SHARE_DISABLED' || err.code === 'ATTEMPT_UNAUTHORIZED') {
        onFatalRef.current(err);
      } else {
        setSubmitError(err.message || '交卷失败，请检查网络后重试。');
      }
    }
  }
  submitRef.current = submitCurrent;

  // 作答变更后自动保存（450ms 防抖）
  useEffect(() => {
    if (initialSkip.current) {
      initialSkip.current = false;
      return undefined;
    }
    setSavedState('saving');
    const seq = ++saveSeq.current;
    const timer = window.setTimeout(async () => {
      try {
        await api('/api/attempts/current', {
          method: 'PATCH', token, body: { answers: answersRef.current },
        });
        if (seq === saveSeq.current) setSavedState('saved');
      } catch (err) {
        if (seq !== saveSeq.current) return;
        if (err.code === 'ATTEMPT_EXPIRED' || err.code === 'ALREADY_SUBMITTED') {
          await finishFromServer();
        } else if (err.code === 'SHARE_DISABLED' || err.code === 'ATTEMPT_UNAUTHORIZED') {
          onFatalRef.current(err);
        } else {
          setSavedState('error');
        }
      }
    }, 450);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, token]);

  // 倒计时
  useEffect(() => {
    if (deadlineRef.current == null) return undefined;
    const tick = () => {
      const rem = Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000));
      setRemaining(rem);
      const prev = previousRemainingRef.current;
      previousRemainingRef.current = rem;
      // 只在跨过阈值时播报一次，避免读屏每秒被打断。
      if (prev != null && rem > 0) {
        if (prev > 300 && rem <= 300) setTimerAnnouncement('还剩 5 分钟，请注意时间。');
        else if (prev > 60 && rem <= 60) setTimerAnnouncement('还剩 1 分钟，请检查未答题目。');
        else if (prev > 10 && rem <= 10) setTimerAnnouncement('还剩 10 秒，时间到将自动交卷。');
      }
      // 时间到自动交卷；若网络失败，每 3 秒自动重试，同时保留“重新提交”按钮可立即重试。
      if (rem <= 0 && !submittingRef.current && Date.now() >= autoNextAtRef.current) {
        autoNextAtRef.current = Date.now() + 3000;
        submitRef.current?.(true);
      }
    };
    tick();
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, []);

  // 离开页面前提醒未保存的更改
  useEffect(() => {
    if (savedState === 'saved' && !submitting) return undefined;
    const handler = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [savedState, submitting]);

  function goTo(index) {
    if (index < 0 || index >= total) return;
    setSheetOpen(false);
    if (index === current) {
      stemRef.current?.focus({ preventScroll: true });
      return;
    }
    focusStemRef.current = true;
    setCurrent(index);
  }

  // 切题后把焦点移到新题题干，让键盘/读屏用户明确知道位置已变化。
  useEffect(() => {
    if (!focusStemRef.current) return undefined;
    focusStemRef.current = false;
    const frame = window.requestAnimationFrame(() => {
      stemRef.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: preferredScrollBehavior() });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [current]);

  // 移动端答题卡抽屉：焦点进入、Tab 循环、Esc 关闭、背景滚动锁与关闭后归还焦点。
  useEffect(() => {
    if (!sheetOpen) return undefined;
    const sheet = sheetRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const frame = window.requestAnimationFrame(() => sheetCloseRef.current?.focus());
    const getFocusable = () => Array.from(
      sheet?.querySelectorAll('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])') || [],
    ).filter((el) => el.getClientRects().length > 0);
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setSheetOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = getFocusable();
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !sheet?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (sheet?.contains(document.activeElement)) sheetToggleRef.current?.focus();
    };
  }, [sheetOpen]);

  function chooseSingle(key) {
    setAnswers((prev) => ({ ...prev, [question.id]: key }));
  }

  function selectOption(index) {
    const option = question.options[index];
    if (!option) return;
    chooseSingle(option.key);
    optionRefs.current.get(option.key)?.focus();
  }

  // 选项组按 ARIA radiogroup 模式：roving tabindex，方向键/Home/End 移动并选择，
  // A–D / 1–4 也可直接选择；事件在此处理后不再触发全局的 ← → 切题。
  function handleOptionKeyDown(event, index) {
    const count = question.options.length;
    let nextIndex = null;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') nextIndex = (index + 1) % count;
    else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') nextIndex = (index - 1 + count) % count;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = count - 1;
    if (nextIndex != null) {
      event.preventDefault();
      event.stopPropagation();
      selectOption(nextIndex);
      return;
    }
    const raw = event.key.length === 1 ? event.key.toUpperCase() : '';
    if (!raw || event.ctrlKey || event.metaKey || event.altKey) return;
    let targetIndex = -1;
    if ('ABCD'.includes(raw)) targetIndex = question.options.findIndex((option) => option.key === raw);
    else if ('1234'.includes(raw)) targetIndex = Number(raw) - 1;
    if (targetIndex >= 0 && targetIndex < count) {
      event.preventDefault();
      event.stopPropagation();
      selectOption(targetIndex);
    }
  }

  function changeShort(value) {
    setAnswers((prev) => ({ ...prev, [question.id]: value }));
  }

  // 键盘：A–D / 1–4 选择，← → 切题；焦点位于输入框/选项组时不拦截。
  useEffect(() => {
    const onKeyDown = (event) => {
      if (confirmOpen || submitting || sheetOpen || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (target && target.closest && target.closest('[role="radiogroup"]')) return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        goTo(current + 1);
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goTo(current - 1);
        return;
      }
      if (question.type !== 'single') return;
      const key = event.key.toUpperCase();
      const byLetter = 'ABCD'.includes(key) ? key : null;
      const byNumber = '1234'[Number(event.key) - 1] || null;
      if (byLetter || byNumber) {
        event.preventDefault();
        chooseSingle(byLetter || byNumber);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, confirmOpen, submitting, sheetOpen, question.id, question.type, total]);

  const progress = total ? Math.round((answeredCount / total) * 100) : 0;
  const dangerTime = remaining != null && remaining <= 60;
  const focusableOptionIndex = Math.max(0, question.options?.findIndex((option) => option.key === currentValue) ?? 0);

  return (
    <div className="quiz-page">
      <header className="quiz-topbar">
        <div className="quiz-topbar-inner">
          <Brand compact href="/" />
          <div className="quiz-topbar-title">
            <span>正在答题</span>
            <strong>{exam.title}</strong>
          </div>
          <div className="quiz-topbar-actions">
            <div
              className={`timer-chip ${dangerTime ? 'is-danger' : ''}`}
              role="timer"
              aria-label={remaining == null ? '不限时' : `剩余时间 ${formatCountdown(remaining)}`}
            >
              <Clock size={16} />
              <span>{remaining == null ? '不限时' : formatCountdown(remaining)}</span>
            </div>
            <button
              type="button"
              ref={sheetToggleRef}
              className="btn btn-ghost btn-sm sheet-toggle"
              onClick={() => setSheetOpen(true)}
              aria-label="打开答题卡"
              aria-expanded={sheetOpen}
              aria-controls="quiz-answer-sheet"
            >
              <Grid size={16} /> <span>答题卡</span>
            </button>
          </div>
        </div>
        <div className="quiz-progress-line" aria-hidden="true"><span style={{ width: `${progress}%` }} /></div>
      </header>

      <main className="quiz-layout" id="main-content" tabIndex={-1}>
        <section className="quiz-main" aria-label="答题区">
          <div className="visually-hidden" aria-live="assertive" aria-atomic="true">{timerAnnouncement}</div>
          <div className="visually-hidden" aria-live="polite" aria-atomic="true">
            {`第 ${current + 1} 题，共 ${total} 题，${question.type === 'single' ? '单项选择题' : '简答题'}，${currentAnswered ? '已作答' : '尚未作答'}`}
          </div>
          <div className="visually-hidden" aria-live="polite" aria-atomic="true">
            {savedState === 'saving' ? '正在保存答案' : savedState === 'saved' ? '答案已保存' : savedState === 'error' ? '答案保存失败，请重试' : ''}
          </div>
          {dangerTime && remaining > 0 && (
            <div className="time-warning-banner" role="note">
              <Clock size={15} />
              <span>最后 1 分钟：请尽快检查并提交，时间到会自动交卷。</span>
            </div>
          )}
          {savedState === 'error' && (
            <div className="quiz-error-banner" role="alert">
              <Info size={18} />
              <span>答案保存失败，可能是网络不稳定。当前作答仍在页面中，请重试保存后再交卷。</span>
              <button type="button" className="text-btn" onClick={() => saveNow()}>立即重试</button>
            </div>
          )}
          {submitError && (
            <div className="quiz-error-banner" role="alert">
              <Info size={18} />
              <span>{submitError}</span>
              <button type="button" className="text-btn" onClick={() => submitCurrent(timeUp)}>重新提交</button>
            </div>
          )}
          <div className="quiz-position">
            <span className="quiz-position-no">{String(current + 1).padStart(2, '0')}</span>
            <span className="quiz-position-total">/ {String(total).padStart(2, '0')}</span>
            <span className="quiz-position-section">{question.section}</span>
            <span className={`save-pill is-${savedState}`}>
              {savedState === 'saving' && <span className="mini-spinner" aria-hidden="true" />}
              {savedState === 'saved' && <Check size={13} />}
              {savedState === 'saved' ? '已保存' : savedState === 'saving' ? '保存中…' : (
                <button type="button" className="link-like" onClick={() => saveNow()}>保存失败，重试 <Refresh size={12} /></button>
              )}
            </span>
          </div>

          <article className="question-card">
            <div className="question-meta">
              <span className={`type-chip ${question.type === 'single' ? 'type-single' : 'type-short'}`}>
                {question.type === 'single' ? '单项选择' : '简答题'}
              </span>
              <span className="question-score">本题 {question.score} 分</span>
              <span className={`question-answer-state ${currentAnswered ? 'on' : ''}`}>{currentAnswered ? '已作答' : '尚未作答'}</span>
            </div>
            <h1 className="question-stem" ref={stemRef} tabIndex={-1}>{question.stem}</h1>

            {question.type === 'single' ? (
              <div className="options" role="radiogroup" aria-label={`第 ${current + 1} 题选项`}>
                {question.options.map((option, optIndex) => {
                  const selected = currentValue === option.key;
                  return (
                    <button
                      key={option.key}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      tabIndex={optIndex === focusableOptionIndex ? 0 : -1}
                      className={`option-card ${selected ? 'is-selected' : ''}`}
                      onClick={() => chooseSingle(option.key)}
                      onKeyDown={(event) => handleOptionKeyDown(event, optIndex)}
                      ref={(node) => {
                        if (node) optionRefs.current.set(option.key, node);
                        else optionRefs.current.delete(option.key);
                      }}
                    >
                      <span className="option-key">{option.key}</span>
                      <span className="option-text">{option.text}</span>
                      <span className="option-check" aria-hidden="true">{selected ? <Check size={16} /> : <span className="option-index">{optIndex + 1}</span>}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="short-answer-field">
                <label htmlFor="short-answer" className="visually-hidden">请输入简答题作答</label>
                <textarea
                  id="short-answer"
                  className="short-textarea"
                  value={currentValue}
                  onChange={(event) => changeShort(event.target.value)}
                  placeholder="请分点作答，尽量写清关键主体、阶段、对象和具体措施…"
                  maxLength={3000}
                  rows={8}
                  spellCheck="false"
                />
                <div className="short-answer-foot">
                  <span>{question.gradingNote || '简答题按知识要点参考评分，不替代人工阅卷。'}</span>
                  <span className="char-count">{String(currentValue || '').length} / 3000</span>
                </div>
              </div>
            )}
          </article>

          <nav className="quiz-nav" aria-label="题目切换">
            <button type="button" className="btn btn-ghost" disabled={current === 0} onClick={() => goTo(current - 1)}>
              <ChevronLeft size={17} /> 上一题
            </button>
            <span className="quiz-nav-count">第 <strong>{current + 1}</strong> / {total} 题</span>
            {current < total - 1 ? (
              <button type="button" className="btn btn-outline-gold" onClick={() => goTo(current + 1)}>
                下一题 <ChevronRight size={17} />
              </button>
            ) : (
              <button type="button" className="btn btn-gold" onClick={() => setConfirmOpen(true)}>
                提交答卷 <Check size={17} />
              </button>
            )}
          </nav>
          <p className="key-hint">
            {question.type === 'single'
              ? '选项聚焦时：方向键或 A–D / 1–4 选择；Tab 离开选项后可用 ← → 切题'
              : '快捷键：← → 切换题目'}
          </p>
        </section>

        <aside
          id="quiz-answer-sheet"
          ref={sheetRef}
          className={`quiz-side ${sheetOpen ? 'sheet-open' : ''}`}
          aria-label="答题卡"
          role={sheetOpen ? 'dialog' : undefined}
          aria-modal={sheetOpen ? 'true' : undefined}
        >
          <div className="sheet-head">
            <div>
              <span className="sheet-kicker">ANSWER SHEET</span>
              <h2>答题卡</h2>
            </div>
            <button type="button" ref={sheetCloseRef} className="icon-btn sheet-close" onClick={() => setSheetOpen(false)} aria-label="关闭答题卡"><Close size={18} /></button>
          </div>
          <div className="sheet-progress">
            <div className="sheet-progress-text"><span>已作答</span><strong>{answeredCount}<small> / {total}</small></strong></div>
            <div className="meter"><span style={{ width: `${progress}%` }} /></div>
          </div>
          <div className="sheet-grid" role="group" aria-label="题号列表">
            {questions.map((q, idx) => {
              const answered = isAnswered(q, answers);
              return (
                <button
                  key={q.id}
                  type="button"
                  className={`sheet-btn ${idx === current ? 'is-current' : ''} ${answered ? 'is-answered' : ''} ${q.type === 'short' ? 'is-short' : ''}`}
                  aria-label={`第 ${idx + 1} 题，${answered ? '已作答' : '未作答'}`}
                  aria-current={idx === current ? 'step' : undefined}
                  onClick={() => goTo(idx)}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
          <div className="sheet-legend">
            <span><i className="legend-dot answered" />已答</span>
            <span><i className="legend-dot current" />当前</span>
            <span><i className="legend-dot" />未答</span>
            <span><i className="legend-dot short" />简答</span>
          </div>
          <button type="button" className="btn btn-gold btn-block sheet-submit" onClick={() => { setSheetOpen(false); setConfirmOpen(true); }}>
            提交答卷 <Check size={17} />
          </button>
          <p className="sheet-note">{unansweredCount > 0 ? `还有 ${unansweredCount} 题未作答` : '全部题目已作答'}</p>
        </aside>
        <div className={`sheet-backdrop ${sheetOpen ? 'open' : ''}`} onClick={() => setSheetOpen(false)} aria-hidden="true" />
      </main>

      <Modal
        open={confirmOpen && !submitting}
        onClose={() => { if (!submitting) setConfirmOpen(false); }}
        ariaLabel="确认交卷"
        size="sm"
      >
        <div className="confirm-content">
          <span className="confirm-icon"><Check size={24} /></span>
          <p className="eyebrow">SUBMIT YOUR ANSWERS</p>
          <h2>确认交卷吗？</h2>
          <p className="confirm-desc">
            {unansweredCount > 0
              ? `还有 ${unansweredCount} 题尚未作答。提交后将立即评分，答卷不能再修改。`
              : '所有题目均已作答。提交后将立即评分，答卷不能再修改。'}
            {exam.allowRetake === false ? ' 本链接交卷后不提供「再测一次」入口。' : ''}
          </p>
          <div className="confirm-actions">
            <button type="button" className="btn btn-ghost" data-autofocus onClick={() => setConfirmOpen(false)}>再检查一下</button>
            <button type="button" className="btn btn-gold" onClick={() => submitCurrent(false)}>
              确认交卷 <Check size={17} />
            </button>
          </div>
        </div>
      </Modal>

      {submitting && (
        <div className="submit-overlay" role="status" aria-live="polite">
          <div className="submit-box">
            <span className="loading-ring" aria-hidden="true" />
            <strong>{timeUp ? '答题时间到，正在为你交卷…' : '正在核算你的成绩…'}</strong>
            <span>请稍候，很快就会揭晓</span>
          </div>
        </div>
      )}
    </div>
  );
}
