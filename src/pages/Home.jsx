import { useEffect, useState } from 'react';
import { Ambient, Brand, SiteFooter } from '../components.jsx';
import { ArrowRight, ArrowUpRight, BookOpen, Check, LinkIcon, Shield } from '../icons.jsx';
import { api } from '../api.js';

const workflow = [
  {
    no: '01',
    tag: 'IMPORT',
    title: '导入题库',
      desc: '上传 Excel 模板或标准 JSON，按表头填写题干、选项、答案、解析与评分规则。',
  },
  {
    no: '02',
    tag: 'PUBLISH',
    title: '创建链接',
    desc: '选择试卷范围、答题时长与有效期，一键生成专属答题入口，发给谁都可以直接打开。',
  },
  {
    no: '03',
    tag: 'SCORE',
    title: '即时反馈',
    desc: '提交立即出分，选择与简答分别计分；还能逐题回看正确答案、解析和评分要点。',
  },
];

export default function Home() {
  const [overview, setOverview] = useState(null);

  useEffect(() => {
    let alive = true;
    api('/api/public/overview')
      .then((data) => { if (alive) setOverview(data); })
      .catch(() => { if (alive) setOverview({ hasBank: false }); });
    return () => { alive = false; };
  }, []);

  const hasBank = overview?.hasBank;
  const stats = [
    { value: hasBank ? overview.questionCount : '—', unit: '题', label: '题库总量' },
    { value: hasBank ? overview.singleCount : '—', unit: '题', label: '单项选择题' },
    { value: hasBank ? overview.shortCount : '—', unit: '题', label: '简答题' },
    { value: hasBank ? overview.totalScore : '—', unit: '分', label: '试卷满分' },
  ];

  return (
    <div className="home-page">
      <Ambient variant="home" />
      <header className="site-header">
        <Brand />
        <nav className="site-nav" aria-label="主导航">
          <a href="#workflow">工作流程</a>
          <a href="#principles">设计原则</a>
          <a className="nav-admin" href="/admin">
            管理台 <ArrowUpRight size={15} />
          </a>
        </nav>
      </header>

      <main id="main-content" tabIndex={-1}>
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow"><span className="eyebrow-dot" /> LOCAL-FIRST ASSESSMENT ENGINE</p>
            <h1 className="hero-title">
              把题目答完，
              <span className="gold-grad">让分数即刻回响。</span>
            </h1>
            <p className="hero-lead">
              面向内部培训与知识考核的轻量答题平台。导入你的题库，生成一个链接；
              对方作答结束，马上看到分数与解析。
            </p>
            <div className="hero-actions">
              <a className="btn btn-gold btn-lg" href="/admin">进入管理台 <ArrowRight size={18} /></a>
              <a className="text-link" href="#workflow">了解它如何工作 <span className="text-link-arrow">↓</span></a>
            </div>
            <div className="hero-trust">
              <span><Shield size={15} /> 本地存储</span>
              <span><Check size={15} /> 即时评分</span>
              <span><Check size={15} /> 无需注册</span>
            </div>
          </div>

          <div className="hero-visual" aria-hidden="true">
            <div className="orbit-halo" />
            <svg className="orbit-svg" viewBox="0 0 520 520" fill="none">
              <defs>
                <linearGradient id="goldArc" x1="80" y1="460" x2="450" y2="80" gradientUnits="userSpaceOnUse">
                  <stop offset="0" stopColor="#8f6d32" />
                  <stop offset=".48" stopColor="#f6df9e" />
                  <stop offset="1" stopColor="#b98d41" />
                </linearGradient>
                <radialGradient id="coreFade" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(260 260) rotate(90) scale(168)">
                  <stop stopColor="#d8b25b" stopOpacity=".15" />
                  <stop offset=".62" stopColor="#d8b25b" stopOpacity=".035" />
                  <stop offset="1" stopColor="#d8b25b" stopOpacity="0" />
                </radialGradient>
              </defs>
              <circle cx="260" cy="260" r="240" stroke="rgba(214,181,104,.17)" />
              <circle cx="260" cy="260" r="220" stroke="rgba(214,181,104,.13)" strokeDasharray="2 9" />
              <circle cx="260" cy="260" r="188" stroke="url(#goldArc)" strokeWidth="2.2" strokeDasharray="811 1181" strokeLinecap="round" transform="rotate(-76 260 260)" />
              <circle cx="260" cy="260" r="150" stroke="rgba(238,226,190,.08)" />
              <circle cx="260" cy="260" r="162" fill="url(#coreFade)" />
              <g className="orbit-ticks">
                {Array.from({ length: 72 }).map((_, i) => (
                  <line
                    key={i}
                    x1="260" y1={i % 6 === 0 ? 34 : 39}
                    x2="260" y2={i % 6 === 0 ? 45 : 42}
                    stroke="rgba(231,204,132,.5)"
                    strokeWidth={i % 6 === 0 ? 1.5 : 1}
                    transform={`rotate(${i * 5} 260 260)`}
                  />
                ))}
              </g>
              <g className="orbit-spin">
                <circle cx="260" cy="260" r="204" stroke="rgba(230,200,120,.45)" strokeWidth="1.1" strokeDasharray="2 212" />
              </g>
              <circle cx="354" cy="114" r="4" fill="#f4d994" />
              <circle cx="354" cy="114" r="10" stroke="rgba(244,217,148,.3)" />
            </svg>
            <div className="orbit-center">
              <span className="orbit-kicker">INSTANT SCORE</span>
              <span className="orbit-title">即时出分</span>
              <span className="orbit-sub">作答 · 评分 · 解析</span>
            </div>
            <div className="orbit-chip orbit-chip-left">
              <span className="chip-index">QUESTION BANK</span>
              <strong>{hasBank ? `${overview.title} · ${overview.questionCount} 题` : '题库就绪 · 随时开测'}</strong>
            </div>
            <div className="orbit-chip orbit-chip-right">
              <span className="chip-index">AUTO GRADING</span>
              <strong>提交即得分数与解析</strong>
            </div>
          </div>
        </section>

        <div className="hero-stats-wrap">
          <section className="hero-stats" aria-label="当前题库概览">
            {stats.map((s) => (
              <div className="hero-stat" key={s.label}>
                <div className="stat-number">{s.value}<span>{s.unit}</span></div>
                <div className="stat-label">{s.label}</div>
              </div>
            ))}
          </section>
        </div>

        <section className="home-section" id="workflow">
          <div className="section-heading">
            <p className="eyebrow"><span className="eyebrow-dot" /> SMOOTH BY DESIGN</p>
            <h2>从题库到成绩单，<span className="serif-em">只需三步。</span></h2>
            <p className="section-desc">没有复杂的配置，也没有多余的步骤。把精力留给题目本身。</p>
          </div>
          <div className="workflow-grid">
            {workflow.map((step) => (
              <article className="workflow-card" key={step.no}>
                <div className="workflow-top">
                  <span className="workflow-no">{step.no}</span>
                  <span className="workflow-tag">{step.tag}</span>
                </div>
                <h3>{step.title}</h3>
                <p>{step.desc}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="principles-section" id="principles">
          <div className="principles-lead">
            <p className="eyebrow"><span className="eyebrow-dot" /> PRIVATE BY DESIGN</p>
            <h2>你的题库，<br /><span className="serif-em">留在你的电脑。</span></h2>
            <p>轻量、可自托管。不依赖外部数据库，也不需要把试卷交给第三方平台。</p>
          </div>
          <div className="principles-list">
            <div className="principle">
              <span className="principle-icon"><BookOpen size={20} /></span>
            <div><h3>灵活导入</h3><p>按模板整理成 Excel（.xlsx）或标准 JSON 都可以导入；题库更新不会影响已经发出的链接。</p></div>
            </div>
            <div className="principle">
              <span className="principle-icon"><LinkIcon size={20} /></span>
              <div><h3>一链直达</h3><p>答题者打开链接、输入称呼即可作答，无需注册，也无需安装任何应用。</p></div>
            </div>
            <div className="principle">
              <span className="principle-icon"><Shield size={20} /></span>
              <div><h3>服务端判分</h3><p>正确答案保存在服务端，提交后才返回解析；分数由服务端核算，不依赖浏览器。</p></div>
            </div>
          </div>
        </section>

        <section className="closing-band">
          <div>
            <span className="closing-kicker">READY WHEN YOU ARE</span>
            <h2>准备好，出第一份题了吗？</h2>
          </div>
          <a className="btn btn-gold btn-lg" href="/admin">进入管理台 <ArrowRight size={18} /></a>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
