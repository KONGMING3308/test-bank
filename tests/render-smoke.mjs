import React from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from 'vite';

const server = await createServer({
  root: process.cwd(),
  appType: 'custom',
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, watch: null },
});

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
  console.log('PASS', msg);
}

try {
  const { default: QuizScreen } = await server.ssrLoadModule('/src/QuizScreen.jsx');
  const { default: ResultScreen } = await server.ssrLoadModule('/src/ResultScreen.jsx');
  const { default: Home } = await server.ssrLoadModule('/src/pages/Home.jsx');
  const { default: Share } = await server.ssrLoadModule('/src/pages/Share.jsx');
  const { default: Admin } = await server.ssrLoadModule('/src/pages/Admin.jsx');

  const exam = {
    title: '渲染冒烟测试', allowRetake: false, durationMinutes: 10, totalScore: 12,
    questions: [
      { id: 'q1', type: 'single', section: '单选题', stem: '第一题题干', score: 2, options: [{ key: 'A', text: '选项甲' }, { key: 'B', text: '选项乙' }, { key: 'C', text: '选项丙' }, { key: 'D', text: '选项丁' }] },
      { id: 'q2', type: 'short', section: '简答题', stem: '第二题题干', score: 10, gradingNote: '参考评分，不替代人工阅卷。' },
    ],
  };
  const attempt = { id: 1, name: '测试员', status: 'in_progress', startedAt: new Date().toISOString(), deadlineAt: new Date(Date.now() + 600000).toISOString(), submittedAt: null, lastSavedAt: null, remainingSeconds: 600 };
  const quizHtml = renderToString(React.createElement(QuizScreen, { session: { exam, attempt, token: 'x'.repeat(32), answers: {} }, onSubmitted() {}, onFatal() {} }));
  assert(quizHtml.includes('role="radiogroup"'), 'QuizScreen 渲染出 radiogroup');
  assert(quizHtml.includes('role="radio"') && quizHtml.includes('tabindex="0"') && quizHtml.includes('tabindex="-1"'), '选项具备 roving tabindex');
  assert(quizHtml.includes('id="main-content"') && quizHtml.includes('id="quiz-answer-sheet"'), '答题主区域与答题卡锚点存在');
  assert(quizHtml.includes('aria-live="assertive"'), '倒计时读屏播报区存在');
  assert(quizHtml.includes('role="timer"'), '倒计时具备 timer 语义');

  const result = {
    totalScore: 7, maxScore: 12, percent: 58.33, questionCount: 2, answeredCount: 2, unansweredCount: 0,
    objectiveScore: 2, objectiveMax: 2, objectiveCorrect: 1, objectiveCount: 1,
    shortScore: 5, shortMax: 10, autoSubmitted: true,
    review: [
      { id: 'q1', type: 'single', stem: '第一题题干', score: 2, userAnswer: 'B', answer: 'A', correct: false, explanation: '解析', sourcePage: '第1页', options: [{ key: 'A', text: '选项甲' }, { key: 'B', text: '选项乙' }] },
      { id: 'q2', type: 'short', stem: '第二题题干', score: 10, userAnswer: '作答', referenceAnswer: ['要点'], matched: [], missed: [], scoreAwarded: 0, gradingNote: '参考评分', sourcePage: '第2页' },
    ],
  };
  const finishedAttempt = { ...attempt, status: 'submitted', submittedAt: new Date().toISOString() };
  const resultHtml = renderToString(React.createElement(ResultScreen, { session: { exam: { ...exam, allowRetake: true }, attempt: finishedAttempt, result }, onRetake() {} }));
  assert(resultHtml.includes('答题时间已到，本次成绩按截止时已保存的答案自动结算'), '成绩单渲染超时自动结算提示');
  assert(resultHtml.includes('简答题由系统按参考要点即时评分'), '成绩单保留简答题参考评分披露');
  assert(resultHtml.includes('aria-expanded="false"') && resultHtml.includes('id="review-list"'), '解析折叠按钮 ARIA 关联存在');

  const homeHtml = renderToString(React.createElement(Home));
  assert(
    homeHtml.includes('把题目答完')
      && homeHtml.includes('id="main-content"')
      && homeHtml.includes('测试题库')
      && homeHtml.includes('TEST BANK')
      && !homeHtml.includes('玄金题库')
      && !homeHtml.includes('AURUM'),
    '首页 SSR 渲染正常、含主内容锚点并已更名测试题库 / TEST BANK',
  );
  const shareHtml = renderToString(React.createElement(Share, { token: 'xxxx' }));
  assert(shareHtml.includes('正在加载') || shareHtml.includes('正在准备'), '分享页 SSR 渲染正常');
  const adminHtml = renderToString(React.createElement(Admin));
  assert(adminHtml.includes('正在检查') || adminHtml.includes('登录'), '管理台 SSR 渲染正常');
  console.log('RENDER SMOKE OK');
} catch (err) {
  console.error('RENDER FAILURE', err);
  process.exitCode = 1;
} finally {
  await server.close();
}
