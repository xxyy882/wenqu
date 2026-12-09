import { useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Brain,
  ChartNoAxesColumn,
  Flame,
  FlaskConical,
  LibraryBig,
  Moon,
  Network,
  Play,
  Search,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useAppStore, getStore } from '../lib/store';
import { getStreak, getTodayOverview } from '../lib/selectors';
import { hasSeenServer } from '../lib/server';
import { cn } from '../lib/utils';
import { CommandPalette } from './CommandPalette';
import { Onboarding } from './Onboarding';
import { SyncConflictDialog } from './SyncConflictDialog';
import { Toaster } from './Toaster';

const primaryNav = [
  { to: '/today', label: '今日', icon: Play, sub: '开始一次提取' },
  { to: '/library', label: '资料', icon: LibraryBig, sub: '收进来，炼成题' },
  { to: '/memory', label: '记忆库', icon: Brain, sub: '看记忆的强度' },
  { to: '/tutor', label: '追问', icon: Sparkles, sub: '把不懂的拆开' },
  { to: '/graph', label: '图谱', icon: Network, sub: '概念之间的关系' },
];

const secondaryNav = [
  { to: '/stats', label: '统计', icon: ChartNoAxesColumn },
  { to: '/science', label: '学习科学', icon: FlaskConical },
  { to: '/settings', label: '设置', icon: Settings },
];

export function Layout() {
  const state = useAppStore();
  const location = useLocation();
  const navigate = useNavigate();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const overview = useMemo(() => getTodayOverview(state), [state]);
  const streak = useMemo(() => getStreak(state), [state]);

  useEffect(() => {
    document.documentElement.dataset.theme = state.settings.theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute('content', state.settings.theme === 'night' ? '#121815' : '#1c2b25');
  }, [state.settings.theme]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const dueBadge = overview.dueCount + overview.newCount;

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">跳到主要内容</a>
      <aside className="sidebar">
        <div className="sidebar-brand">
          <button type="button" className="brand-button" onClick={() => navigate('/today')} aria-label="回到今日">
            <img src="/icon.svg" alt="" className="brand-mark" />
            <span className="brand-text">
              <strong>问渠</strong>
              <small>WENQU · 学习引擎</small>
            </span>
          </button>
        </div>

        <button type="button" className="quick-search" onClick={() => setPaletteOpen(true)}>
          <Search size={16} />
          <span>快速查找</span>
          <kbd>⌘ K</kbd>
        </button>

        <nav className="sidebar-nav" aria-label="主导航">
          <p className="nav-label">学习</p>
          {primaryNav.map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => cn('nav-item', isActive && 'active')}>
              <item.icon size={18} strokeWidth={1.8} />
              <span className="nav-copy">
                <strong>{item.label}</strong>
                <small>{item.sub}</small>
              </span>
              {item.to === '/today' && dueBadge > 0 && <span className="nav-badge">{dueBadge}</span>}
            </NavLink>
          ))}

          <p className="nav-label nav-label-spaced">观察</p>
          {secondaryNav.map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => cn('nav-item nav-item-compact', isActive && 'active')}>
              <item.icon size={17} strokeWidth={1.8} />
              <span className="nav-copy">
                <strong>{item.label}</strong>
              </span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="streak-card">
            <span className="streak-icon"><Flame size={18} /></span>
            <div>
              <strong>{streak > 0 ? `${streak} 天` : '从今天开始'}</strong>
              <small>{streak > 0 ? '连续提取' : '今天做一道题就算开始'}</small>
            </div>
            <span className="streak-dots" aria-hidden="true">
              {[0, 1, 2].map((index) => <i key={index} className={index < Math.min(3, streak) ? 'on' : ''} />)}
            </span>
          </div>
          <div className="sidebar-foot">
            <span>FSRS-6 · 90% 保持率</span>
            <button type="button" className="theme-switch" onClick={() => getStore().toggleTheme()} aria-label="切换主题">
              {state.settings.theme === 'paper' ? <Moon size={15} /> : <Sun size={15} />}
            </button>
          </div>
        </div>
      </aside>

      <header className="mobile-topbar">
        <button type="button" className="brand-button" onClick={() => navigate('/today')} aria-label="回到今日">
          <img src="/icon.svg" alt="" className="brand-mark" />
          <strong>问渠</strong>
        </button>
        <div className="mobile-topbar-actions">
          <button type="button" className="icon-btn" onClick={() => setPaletteOpen(true)} aria-label="快速查找">
            <Search size={18} />
          </button>
          <button type="button" className="icon-btn" onClick={() => getStore().toggleTheme()} aria-label="切换主题">
            {state.settings.theme === 'paper' ? <Moon size={18} /> : <Sun size={18} />}
          </button>
          <button type="button" className="icon-btn" onClick={() => navigate('/settings')} aria-label="设置">
            <Settings size={18} />
          </button>
        </div>
      </header>

      <main id="main-content" className="app-main">
        {!getStore().isServerMode() && hasSeenServer() && (
          <div className="offline-banner">
            <span />
            <p>同步服务不可达，当前使用本机缓存。修改不会自动同步到手机或桌面。</p>
            <button type="button" onClick={() => navigate('/settings')}>查看设置</button>
          </div>
        )}
        <Outlet />
      </main>

      <nav className="mobile-nav" aria-label="移动端导航">
        <NavLink to="/today"><Play size={20} /><span>今日</span>{dueBadge > 0 && <i>{dueBadge}</i>}</NavLink>
        <NavLink to="/library"><BookOpen size={20} /><span>资料</span></NavLink>
        <NavLink to="/study" className="mobile-study"><Sparkles size={21} /><span>复习</span></NavLink>
        <NavLink to="/memory"><Brain size={20} /><span>记忆</span></NavLink>
        <NavLink to="/tutor"><Sparkles size={20} /><span>追问</span></NavLink>
      </nav>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <SyncConflictDialog />
      <Toaster />
      <Onboarding />
    </div>
  );
}
