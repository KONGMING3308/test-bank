import { useRef, useState } from 'react';
import { Ambient, Brand, SiteFooter } from './components.jsx';
import ReviewList from './ReviewList.jsx';
import { ArrowRight, Check, Copy, Info, Refresh, Sparkle } from './icons.jsx';
import { copyText, formatDateTime, formatDuration, formatNumber, preferredScrollBehavior, summaryFromDuration } from './utils.js';

function verdict(percent) {
  if (percent >= 90) return { title: '锋芒毕露，学有所成。', note: '知识点掌握得很扎实，继续保持。' };
  if (percent >= 75) return { title: '根基扎实，更进一步。', note: '整体掌握不错，把失分点再复盘一遍。' };
  if (percent >= 60) return { title: '基础已立，查漏补缺。', note: '主线已经掌握，重点回看错题与未作答的题目。' };
  return { title: '知不足，而后进。', note: '别着急，逐题对照解析，把要点一点点补齐。' };
}

function ScoreRing({ percent, totalScore, maxScore }) {
  const radius = 104;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div className="score-ring-wrap">
      <svg className="score-ring" viewBox="0 0 260 260" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="scoreGold" x1="40" y1="220" x2="220" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#8e6d32" />
            <stop offset=".5" stopColor="#f5dc98" />
            <stop offset="1" stopColor="#d2a650" />
          </linearGradient>
        </defs>
        <circle cx="130" cy="130" r="122" stroke="rgba(214,181,104,.12)" />
        <circle cx="130" cy="130" r="112" stroke="rgba(214,181,104,.17)" strokeDasharray="1.5 8" />
        <circle cx="130" cy="130" r={radius} stroke="rgba(238,226,190,.08)" strokeWidth="9" />
        <circle
          cx="130" cy="130" r={radius}
          stroke="url(#scoreGold)" strokeWidth="9" strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped / 100)}
          transform="rotate(-90 130 130)"
          className="score-ring-arc"
        />
      </svg>
      <div className="score-ring-center">
        <span className="score-ring-label">TOTAL SCORE</span>
        <strong>{formatNumber(totalScore)}</strong>
        <span className="score-ring-max">/ {formatNumber(maxScore)} 分</span>
        <span className="score-ring-percent">{formatNumber(percent)}%</span>
      </div>
    </div>
  );
}

export default function ResultScreen({ session, onRetake }) {
  const { exam, attempt, result } = session;
  const [showReview, setShowReview] = useState(false);
  const [copied, setCopied] = useState(false);
  const reviewRef = useRef(null);
  const v = verdict(result.percent);
  const durationSeconds = summaryFromDuration(attempt.startedAt, attempt.submittedAt);
  const hasShort = result.shortMax > 0;
  const hasObjective = result.objectiveCount > 0;
  const hasUnanswered = result.unansweredCount > 0;
  async function handleCopy() {
    const lines = [
      `《${exam.title}》成绩单`,
      `姓名：${attempt.name}`,
      `得分：${formatNumber(result.totalScore)} / ${formatNumber(result.maxScore)}（${formatNumber(result.percent)}%）`,
    ];
    if (hasObjective) lines.push(`单项选择题：${formatNumber(result.objectiveScore)} / ${formatNumber(result.objectiveMax)}`);
    if (hasShort) lines.push(`简答题参考分：${formatNumber(result.shortScore)} / ${formatNumber(result.shortMax)}`);
    if (hasShort) lines.push('注：简答题按知识要点参考评分，不替代人工阅卷。');
    const ok = await copyText(lines.join('\n'));
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  function toggleReview() {
    const next = !showReview;
    setShowReview(next);
    if (next) window.setTimeout(() => reviewRef.current?.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'start' }), 60);
  }

  return (
    <div className="report-page">
      <Ambient variant="result" />
      <header className="report-topbar">
        <Brand compact href="/" />
        <span className="report-top-pill"><Sparkle size={14} /> 成绩单 · ASSESSMENT REPORT</span>
      </header>
      <main className="report-main" id="main-content" tabIndex={-1}>
        <section className="report-hero">
          <ScoreRing percent={result.percent} totalScore={result.totalScore} maxScore={result.maxScore} />
          <div className="report-summary">
            <p className="eyebrow"><span className="eyebrow-dot" /> 恭喜完成 · {exam.title}</p>
            <h1>{v.title}</h1>
            <p className="report-note">{v.note}</p>
            <div className="report-meta">
              <span><strong>{attempt.name}</strong> 的成绩单</span>
              <span>提交于 {formatDateTime(attempt.submittedAt)}</span>
            </div>
            <div className={`breakdown-grid ${hasShort ? '' : 'two-only'}`}>
              {hasObjective && (
                <div className="breakdown-card">
                  <span className="breakdown-label">单项选择题</span>
                  <strong>{formatNumber(result.objectiveScore)}<small> / {formatNumber(result.objectiveMax)}</small></strong>
                  <span className="breakdown-sub">答对 {result.objectiveCorrect} / {result.objectiveCount} 题</span>
                </div>
              )}
              {hasShort && (
                <div className="breakdown-card">
                  <span className="breakdown-label">简答题参考分</span>
                  <strong>{formatNumber(result.shortScore)}<small> / {formatNumber(result.shortMax)}</small></strong>
                  <span className="breakdown-sub">按知识要点即时参考评分</span>
                </div>
              )}
              <div className="breakdown-card">
                <span className="breakdown-label">总得分率</span>
                <strong>{formatNumber(result.percent)}<small>%</small></strong>
                <span className="breakdown-sub">共 {result.questionCount} 题 · 已答 {result.answeredCount} 题{hasUnanswered ? ` · 未答 ${result.unansweredCount} 题` : ''}</span>
              </div>
              <div className="breakdown-card">
                <span className="breakdown-label">答题用时</span>
                <strong>{durationSeconds == null ? '—' : formatDuration(durationSeconds)}</strong>
                <span className="breakdown-sub">答卷编号 #{String(attempt.id).padStart(4, '0')}</span>
              </div>
            </div>
            {hasShort && (
              <p className="score-disclaimer">
                <Info size={16} />
                <span>简答题由系统按参考要点即时评分，仅用于学习反馈，不替代人工阅卷。</span>
              </p>
            )}
            {result.autoSubmitted && (
              <p className="score-disclaimer is-warning" role="note">
                <Info size={16} />
                <span>答题时间已到，本次成绩按截止时已保存的答案自动结算；截止后未保存的修改不会计入。</span>
              </p>
            )}
            <div className="report-actions">
              <button type="button" className="btn btn-gold" onClick={toggleReview} aria-expanded={showReview} aria-controls="review-list">
                {showReview ? '收起逐题解析' : '查看逐题解析'} <ArrowRight size={17} className={showReview ? 'icon-up' : ''} />
              </button>
              {exam.allowRetake && (
                <button type="button" className="btn btn-ghost" onClick={onRetake}>
                  <Refresh size={16} /> 再测一次
                </button>
              )}
              <button type="button" className="btn btn-text" onClick={handleCopy}>
                {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? '已复制成绩' : '复制成绩'}
              </button>
            </div>
          </div>
        </section>

        <section id="review-list" className={`report-review ${showReview ? 'is-open' : ''}`} ref={reviewRef}>
          {showReview && (
            <>
              <div className="review-heading">
                <div>
                  <p className="eyebrow"><span className="eyebrow-dot" /> REVIEW & LEARN</p>
                  <h2>逐题解析</h2>
                </div>
                <p>对照正确答案与评分要点，把每一题都变成下一次的把握。</p>
              </div>
              <ReviewList review={result.review} />
            </>
          )}
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
