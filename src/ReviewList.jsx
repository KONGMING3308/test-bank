import { Check, Close, Info } from './icons.jsx';
import { formatNumber } from './utils.js';

function SingleReview({ item }) {
  const chosen = item.yourAnswer;
  const correct = item.correctAnswer;
  return (
    <article className={`review-card ${item.isCorrect ? 'is-correct' : 'is-wrong'}`}>
      <header className="review-head">
        <div className="review-head-left">
          <span className="review-no">{String(item.number).padStart(2, '0')}</span>
          <span className="review-type">单项选择</span>
          <span className={`review-judge ${item.isCorrect ? 'good' : 'bad'}`}>
            {item.isCorrect ? <Check size={14} /> : <Close size={14} />}
            {item.isCorrect ? '回答正确' : item.answered ? '回答错误' : '未作答'}
          </span>
        </div>
        <div className="review-score"><strong>{formatNumber(item.score)}</strong><span>/{formatNumber(item.maxScore)} 分</span></div>
      </header>
      <h3 className="review-stem">{item.stem}</h3>
      <div className="review-options" role="list">
        {item.options.map((option) => {
          const isCorrect = option.key === correct;
          const isChosen = option.key === chosen;
          const state = isChosen && isCorrect ? 'both' : isChosen ? 'wrong' : isCorrect ? 'answer' : 'plain';
          return (
            <div key={option.key} className={`review-option ${state}`} role="listitem">
              <span className="review-key">{option.key}</span>
              <span className="review-option-text">{option.text}</span>
              <span className="review-marks">
                {isChosen && <span className="mark chosen">你的选择</span>}
                {isCorrect && <span className="mark correct">正确答案</span>}
              </span>
            </div>
          );
        })}
      </div>
      {item.explanation && (
        <div className="review-explain">
          <span className="review-explain-label">解析</span>
          <p>{item.explanation}</p>
          {item.sourcePage && <span className="review-page">原文 {item.sourcePage}</span>}
        </div>
      )}
    </article>
  );
}

function ShortReview({ item }) {
  return (
    <article className="review-card short-review">
      <header className="review-head">
        <div className="review-head-left">
          <span className="review-no">{String(item.number).padStart(2, '0')}</span>
          <span className="review-type">简答题</span>
          <span className="review-judge reference"><Info size={14} />参考评分</span>
        </div>
        <div className="review-score"><strong>{formatNumber(item.score)}</strong><span>/{formatNumber(item.maxScore)} 分</span></div>
      </header>
      <h3 className="review-stem">{item.stem}</h3>
      <div className="short-answer-pair">
        <div className="short-block">
          <span className="short-label">你的作答</span>
          {item.yourAnswer ? <p className="short-your-answer">{item.yourAnswer}</p> : <p className="short-empty">未作答</p>}
        </div>
        <div className="short-block reference">
          <span className="short-label">参考答案</span>
          <ul>{item.referenceAnswer.map((text, idx) => <li key={idx}>{text}</li>)}</ul>
        </div>
      </div>
      {(item.hitGroups?.length > 0 || item.missedGroups?.length > 0) && (
        <div className="rubric-feedback">
          {item.hitGroups?.length > 0 && (
            <div className="rubric-line hit-line">
              <span className="rubric-label">命中要点</span>
              <span className="rubric-tags">
                {item.hitGroups.map((g, i) => <span className="rubric-tag hit" key={i}><Check size={12} />{g}</span>)}
              </span>
            </div>
          )}
          {item.missedGroups?.length > 0 && (
            <div className="rubric-line miss-line">
              <span className="rubric-label">未命中要点</span>
              <span className="rubric-tags">
                {item.missedGroups.map((g, i) => <span className="rubric-tag miss" key={i}>{g}</span>)}
              </span>
            </div>
          )}
        </div>
      )}
      <div className="review-explain short-note">
        <span className="review-explain-label">评分说明</span>
        <p>{item.gradingNote || '简答题按知识要点参考评分，不替代人工阅卷。'} {item.sourcePage ? `原文依据：${item.sourcePage}。` : ''}</p>
      </div>
    </article>
  );
}

export default function ReviewList({ review }) {
  if (!Array.isArray(review)) return null;
  return (
    <div className="review-list">
      {review.map((item) => (
        item.type === 'single'
          ? <SingleReview item={item} key={item.questionId} />
          : <ShortReview item={item} key={item.questionId} />
      ))}
    </div>
  );
}
