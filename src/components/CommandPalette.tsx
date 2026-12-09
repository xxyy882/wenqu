import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Brain,
  ChartNoAxesColumn,
  FilePlus2,
  FlaskConical,
  FolderInput,
  Moon,
  Network,
  Play,
  Search,
  Settings,
  Sun,
} from 'lucide-react';
import { getStore, useAppStore } from '../lib/store';
import { searchLibrary } from '../lib/selectors';
import { cn } from '../lib/utils';

interface PaletteItem {
  id: string;
  label: string;
  sub?: string;
  icon: ReactNode;
  href?: string;
  run?: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const state = useAppStore();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const items = useMemo<PaletteItem[]>(() => {
    const pages: PaletteItem[] = [
      { id: 'today', label: '今日处方', sub: '开始今天的学习', icon: <Play size={17} />, href: '/today' },
      { id: 'library', label: '资料库', sub: '收进来、炼成题', icon: <BookOpen size={17} />, href: '/library' },
      { id: 'memory', label: '记忆库', sub: '看记忆强度和薄弱点', icon: <Brain size={17} />, href: '/memory' },
      { id: 'graph', label: '知识图谱', sub: '概念与资料的关系', icon: <Network size={17} />, href: '/graph' },
      { id: 'tutor', label: '追问导师', sub: '把不懂的地方拆开', icon: <Search size={17} />, href: '/tutor' },
      { id: 'stats', label: '学习统计', sub: '保持率、校准、热力图', icon: <ChartNoAxesColumn size={17} />, href: '/stats' },
      { id: 'science', label: '学习科学', sub: '这些设计背后的依据', icon: <FlaskConical size={17} />, href: '/science' },
      { id: 'settings', label: '设置', sub: 'AI、数据与学习节奏', icon: <Settings size={17} />, href: '/settings' },
    ];
    const actions: PaletteItem[] = [
      { id: 'new-source', label: '新建资料', sub: '粘贴笔记或写一篇新资料', icon: <FilePlus2 size={17} />, href: '/library?new=1' },
      { id: 'import', label: '导入文件 / Obsidian 库', sub: 'Markdown、PDF、DOCX', icon: <FolderInput size={17} />, href: '/library?import=1' },
      {
        id: 'theme',
        label: state.settings.theme === 'paper' ? '切换到夜读模式' : '切换到纸感模式',
        sub: '换一个光线继续',
        icon: state.settings.theme === 'paper' ? <Moon size={17} /> : <Sun size={17} />,
        run: () => {
          getStore().toggleTheme();
        },
      },
    ];
    return [...pages, ...actions];
  }, [state.settings.theme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = q
      ? items.filter((item) => `${item.label} ${item.sub ?? ''}`.toLowerCase().includes(q))
      : items;
    const hits = q
      ? searchLibrary(state, query).map<PaletteItem>((hit) => ({
          id: `${hit.kind}-${hit.id}`,
          label: hit.title,
          sub: hit.subtitle,
          icon: hit.kind === 'source' ? <BookOpen size={17} /> : hit.kind === 'concept' ? <Brain size={17} /> : <Search size={17} />,
          href: hit.href,
        }))
      : [];
    return [...base, ...hits].slice(0, 12);
  }, [items, query, state]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    window.setTimeout(() => inputRef.current?.focus(), 30);
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  if (!open) return null;

  const choose = (item: PaletteItem | undefined) => {
    if (!item) return;
    if (item.run) item.run();
    if (item.href) navigate(item.href);
    onClose();
  };

  return (
    <div
      className="palette-layer"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="palette" role="dialog" aria-modal="true" aria-label="快速查找">
        <div className="palette-search">
          <Search size={18} />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索资料、概念、卡片，或跳转…"
            aria-label="搜索"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
              }
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActive((current) => (current + 1) % Math.max(1, filtered.length));
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((current) => (current - 1 + filtered.length) % Math.max(1, filtered.length));
              }
              if (event.key === 'Enter') {
                event.preventDefault();
                choose(filtered[active]);
              }
            }}
          />
          <kbd>ESC</kbd>
        </div>
        <div className="palette-list">
          {filtered.length === 0 && <div className="palette-empty">没有找到。试试资料标题或概念名。</div>}
          {filtered.map((item, index) => (
            <button
              type="button"
              key={item.id}
              className={cn('palette-item', index === active && 'active')}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(item)}
            >
              <span className="palette-icon">{item.icon}</span>
              <span className="palette-text">
                <strong>{item.label}</strong>
                {item.sub && <small>{item.sub}</small>}
              </span>
              {index === active ? <ArrowRight size={15} /> : <span className="palette-kind">↵</span>}
            </button>
          ))}
        </div>
        <div className="palette-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
          <span><kbd>↵</kbd> 打开</span>
          <span><kbd>⌘</kbd><kbd>K</kbd> 随时唤起</span>
        </div>
      </div>
    </div>
  );
}
