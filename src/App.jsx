import { Component } from 'react';
import Home from './pages/Home.jsx';
import Admin from './pages/Admin.jsx';
import Share from './pages/Share.jsx';
import { Brand, SiteFooter, SkipLink } from './components.jsx';

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error) {
    // 仅记录消息，避免把可能包含用户输入的堆栈直接显示给访客
    console.error('[ui error]', error?.message || error);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="error-page">
          <header className="share-header"><Brand /></header>
          <main className="error-main" id="main-content" tabIndex={-1}>
            <span className="error-code">SOMETHING WENT WRONG</span>
            <h1>页面遇到了一点问题。</h1>
            <p>刷新一下再试，或者返回首页重新进入。</p>
            <div className="error-actions">
              <button type="button" className="btn btn-gold" onClick={() => window.location.reload()}>刷新页面</button>
              <a className="btn btn-ghost" href="/">返回首页</a>
            </div>
          </main>
          <SiteFooter />
        </div>
      );
    }
    return this.props.children;
  }
}

function NotFound() {
  return (
    <div className="error-page">
      <header className="share-header"><Brand /></header>
      <main className="error-main" id="main-content" tabIndex={-1}>
        <span className="error-code">404 · PAGE NOT FOUND</span>
        <h1>这里只有一片留白。</h1>
        <p>你访问的页面不存在。可以回到首页，或通过邀请链接进入测评。</p>
        <div className="error-actions"><a className="btn btn-gold" href="/">返回首页</a></div>
      </main>
      <SiteFooter />
    </div>
  );
}

export default function App() {
  let path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/') {
    return <><SkipLink /><AppErrorBoundary><Home /></AppErrorBoundary></>;
  }
  if (path === '/admin') {
    return <><SkipLink /><AppErrorBoundary><Admin /></AppErrorBoundary></>;
  }
  const match = path.match(/^\/s\/([^/]+)$/);
  if (match) {
    let token = '';
    try { token = decodeURIComponent(match[1]); } catch { token = ''; }
    return <><SkipLink /><AppErrorBoundary><Share token={token} /></AppErrorBoundary></>;
  }
  return <><SkipLink /><AppErrorBoundary><NotFound /></AppErrorBoundary></>;
}
