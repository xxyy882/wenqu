import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Brain,
  ChevronRight,
  Clock3,
  MessageCircle,
  Search,
  Sparkles,
  Target,
  TrendingDown,
} from 'lucide-react';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { MasteryRing } from '../components/MasteryRing';
import { useAppStore } from '../lib/store';
import {
  getConceptAccuracy,
  getConceptCards,
  getConceptDueCount,
  getConceptLastReviewed,
  getConceptMastery,
  getConceptState,
  getSource,
} from '../lib/selectors';
import { retrievability } from '../lib/fsrs';
import type { Card, Concept, ReviewEvent } from '../lib/types';
import { addDays, cn, fmtRelativeDue, fmtRelativeTime, truncate } from '../lib/utils';

type Filter = 'all' | 'due' | 'weak' | 'new' | 'mastered';

function typeLabel(card: Card): string {
  if (card.type === 'cloze') return '填空';
  if (card.type === 'choice') return '选择';
  if (card.type === 'explain') return '解释';
  return '回忆';
}

function statusLabel(status: string): string {
  if (status === 'due') return '该复习了';
  if (status === 'new') return '尚未开始';
  if (status === 'mastered') return '比较稳固';
  if (status === 'suspended') return '已暂停';
  return '正在建立';
}

function MemoryCurve({ cards }: { cards: Card[] }) {
  const reviewed = cards.filter((card) => card.memory.reps > 0 && card.memory.lastReviewAt);
  const values = useMemo(() => {
    if (!reviewed.length) return [];
    return Array.from({ length: 31 }, (_, day) => {
      const date = addDays(new Date(), day);
      const total = reviewed.reduce((sum, card) => sum + retrievability(card.memory, date), 0);
      return total / reviewed.length;
    });
  }, [reviewed]);

  if (!reviewed.length || !values.length) {
    return <div className="curve-empty">完成第一次复习后，这里会出现预测的遗忘曲线。</div>;
  }

  const width = 340;
  const height = 120;
  const pad = 8;
  const points = values.map((value, index) => {
    const x = pad + (index / (values.length - 1)) * (width - pad * 2);
    const y = height - pad - value * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const area = `${pad},${height - pad} ${points.join(' ')} ${width - pad},${height - pad}`;

  return (
    <div className="memory-curve">
      <div className="curve-head">
        <span>预测可提取概率</span>
        <strong>{Math.round(values[0] * 100)}%</strong>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="未来 30 天的记忆保持曲线">
        <defs>
          <linearGradient id="curveFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--jade)" stopOpacity=".24" />
            <stop offset="1" stopColor="var(--jade)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} className="curve-axis" />
        <line x1={pad} y1={height - pad - (height - pad * 2) * 0.9} x2={width - pad} y2={height - pad - (height - pad * 2) * 0.9} className="curve-axis faint" />
        <polygon points={area} fill="url(#curveFill)" />
        <polyline points={points.join(' ')} fill="none" stroke="var(--jade)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={pad} cy={height - pad - values[0] * (height - pad * 2)} r="3.5" fill="var(--jade)" />
      </svg>
      <div className="curve-labels"><span>今天</span><span>30 天后</span></div>
    </div>
  );
}

function reviewVerdict(review: ReviewEvent): string {
  if (review.verdict === 'correct') return '答对';
  if (review.verdict === 'partial') return '部分';
  return '未答对';
}

export function MemoryPage() {
  const state = useAppStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useSearchParamsValue();
  const [filter, setFilter] = useSearchParamsFilter();
  const selectedId = searchParams.get('concept');

  const concepts = useMemo(() => {
    return state.concepts
      .map((concept) => {
        const cards = getConceptCards(state, concept.id);
        return {
          concept,
          cards,
          mastery: getConceptMastery(concept, state),
          due: getConceptDueCount(concept, state),
          accuracy: getConceptAccuracy(concept, state),
          last: getConceptLastReviewed(concept, state),
          status: getConceptState(concept, state),
          source: getSource(state, concept.sourceId),
          attempted: cards.some((card) => card.stats.attempts > 0),
        };
      })
      .filter((item) => item.cards.length > 0)
      .sort((a, b) => b.due - a.due || Number(b.attempted) - Number(a.attempted) || a.mastery - b.mastery);
  }, [state]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return concepts.filter((item) => {
      if (q && !`${item.concept.name} ${item.concept.summary} ${item.source?.title ?? ''}`.toLowerCase().includes(q)) return false;
      if (filter === 'due') return item.due > 0;
      if (filter === 'weak') return item.cards.some((card) => card.stats.attempts > 0) && item.mastery < 50;
      if (filter === 'new') return item.cards.every((card) => card.memory.reps === 0);
      if (filter === 'mastered') return item.mastery >= 75;
      return true;
    });
  }, [concepts, query, filter]);

  const selected = concepts.find((item) => item.concept.id === selectedId) ?? null;
  const started = concepts.filter((item) => item.attempted);
  const overall = started.length ? started.reduce((sum, item) => sum + item.mastery, 0) / started.length : 0;
  const dueTotal = concepts.reduce((sum, item) => sum + item.due, 0);
  const weakTotal = concepts.filter((item) => item.mastery < 50 && item.attempted).length;

  const choose = (concept: Concept) => {
    const next = new URLSearchParams(searchParams);
    next.set('concept', concept.id);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="page memory-page">
      <header className="page-head">
        <div>
          <p className="eyebrow"><Brain size={14} /> 记忆库</p>
          <h1>记忆不是分数，是正在变化的强度。</h1>
          <p className="page-sub">每个概念根据 FSRS 稳定度、当前可提取概率和你的作答历史聚合。它会自然下降，也会被下一次提取重新加固。</p>
        </div>
        <div className="memory-overview">
          <MasteryRing value={overall} size={74} stroke={6} />
          <div>
            <strong>{Math.round(overall)}%</strong>
            <span>已开始概念的平均强度</span>
            <small>{started.length} / {concepts.length} 个概念已开始 · {dueTotal} 张到期 · {weakTotal} 个薄弱</small>
          </div>
        </div>
      </header>

      <div className="memory-toolbar">
        <div className="segmented filter-tabs">
          {([
            ['all', `全部 ${concepts.length}`],
            ['due', `该复习 ${dueTotal}`],
            ['weak', `薄弱 ${weakTotal}`],
            ['new', '未开始'],
            ['mastered', '较稳固'],
          ] as Array<[Filter, string]>).map(([value, label]) => (
            <button key={value} type="button" className={cn(filter === value && 'active')} onClick={() => setFilter(value)}>
              {label}
            </button>
          ))}
        </div>
        <label className="search-box memory-search">
          <Search size={15} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索概念…" />
        </label>
      </div>

      {concepts.length === 0 ? (
        <EmptyState
          icon={<Brain size={32} />}
          title="记忆库还在等待第一批概念"
          body="从资料里提炼问题，做完第一次复习后，这里会显示每个概念的强度、下次复习和遗忘曲线。"
          action={<Button variant="primary" onClick={() => navigate('/library')}>去资料库</Button>}
        />
      ) : (
        <div className="memory-layout">
          <div className="memory-list panel">
            {filtered.length === 0 ? (
              <p className="panel-empty">没有符合筛选的概念。</p>
            ) : (
              filtered.map((item) => (
                <button
                  type="button"
                  key={item.concept.id}
                  className={cn('memory-row', selected?.concept.id === item.concept.id && 'selected')}
                  onClick={() => choose(item.concept)}
                >
                  <MasteryRing value={item.mastery} size={46} stroke={4} />
                  <div className="memory-row-copy">
                    <strong>{item.concept.name}</strong>
                    <span>{item.source?.title ?? '未知资料'} · {item.cards.length} 张卡</span>
                  </div>
                  <div className="memory-row-meta">
                    {item.due > 0 ? <span className="due-text"><Clock3 size={12} /> {item.due} 到期</span> : <span className={item.status === 'mastered' ? 'ok-text' : 'muted'}>{statusLabel(item.status)}</span>}
                    {item.last && <small>{fmtRelativeTime(item.last)}</small>}
                  </div>
                  <ChevronRight size={15} />
                </button>
              ))
            )}
          </div>

          <aside className="memory-detail panel">
            {!selected ? (
              <div className="memory-detail-empty">
                <span className="detail-watermark"><Brain size={40} /></span>
                <h2>选一个概念，看看它的记忆轨迹</h2>
                <p>右侧会显示预测遗忘曲线、相关卡片和最近的复习记录。</p>
                <div className="memory-legend">
                  <span><i className="dot dot-jade" /> 70% 以上较稳固</span>
                  <span><i className="dot dot-amber" /> 35–69% 正在建立</span>
                  <span><i className="dot dot-red" /> 35% 以下需要关注</span>
                </div>
              </div>
            ) : (
              <div className="memory-detail-inner">
                <div className="memory-detail-head">
                  <div>
                    <p className="eyebrow"><Target size={13} /> {statusLabel(selected.status)}</p>
                    <h2>{selected.concept.name}</h2>
                    <Link to={`/library/${selected.concept.sourceId}`}>{selected.source?.title} <ArrowRight size={13} /></Link>
                  </div>
                  <MasteryRing value={selected.mastery} size={72} stroke={6} />
                </div>

                <p className="memory-summary">{selected.concept.summary}</p>

                <div className="memory-kpis">
                  <div><strong>{selected.cards.length}</strong><span>卡片</span></div>
                  <div><strong>{selected.due}</strong><span>到期</span></div>
                  <div><strong>{Math.round(selected.accuracy * 100)}%</strong><span>答对率</span></div>
                  <div><strong>{selected.last ? fmtRelativeTime(selected.last) : '—'}</strong><span>上次复习</span></div>
                </div>

                <MemoryCurve cards={selected.cards} />

                <div className="memory-detail-actions">
                  <Button variant="primary" size="sm" icon={<ArrowRight size={14} />} onClick={() => navigate(`/study?concept=${selected.concept.id}`)}>
                    练这个概念
                  </Button>
                  <Button variant="secondary" size="sm" icon={<MessageCircle size={14} />} onClick={() => navigate(`/tutor?concept=${selected.concept.id}`)}>
                    追问导师
                  </Button>
                </div>

                <div className="memory-card-list">
                  <p className="block-label">概念下的卡片</p>
                  {selected.cards.map((card) => (
                    <div className="memory-card-row" key={card.id}>
                      <span className={`type-badge type-${card.type}`}>{typeLabel(card)}</span>
                      <button type="button" onClick={() => navigate(`/study?card=${card.id}`)}>
                        {truncate(card.prompt.replace(/\{\{c1::(.*?)\}\}/g, '____'), 90)}
                      </button>
                      <span className="memory-card-next">{card.memory.reps === 0 ? '未学' : fmtRelativeDue(card.memory.dueAt)}</span>
                    </div>
                  ))}
                </div>

                <div className="memory-history">
                  <p className="block-label">最近的提取</p>
                  {state.reviews.filter((review) => review.conceptId === selected.concept.id).slice(0, 4).map((review) => (
                    <div key={review.id} className="history-row">
                      <span className={`history-dot verdict-${review.verdict}`} />
                      <span>{reviewVerdict(review)} · 评 {review.rating}</span>
                      <time>{fmtRelativeTime(review.at)}</time>
                    </div>
                  ))}
                  {!state.reviews.some((review) => review.conceptId === selected.concept.id) && (
                    <p className="muted">还没有复习记录。先练一次，记忆曲线才会开始变化。</p>
                  )}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function useSearchParamsValue(): [string, (value: string) => void] {
  const [params, setParams] = useSearchParams();
  return [
    params.get('q') ?? '',
    (value: string) => {
      const next = new URLSearchParams(params);
      if (value) next.set('q', value);
      else next.delete('q');
      setParams(next, { replace: true });
    },
  ];
}

function useSearchParamsFilter(): [Filter, (value: Filter) => void] {
  const [params, setParams] = useSearchParams();
  const value = (params.get('filter') as Filter) || 'all';
  return [
    ['all', 'due', 'weak', 'new', 'mastered'].includes(value) ? value : 'all',
    (nextValue: Filter) => {
      const next = new URLSearchParams(params);
      if (nextValue === 'all') next.delete('filter');
      else next.set('filter', nextValue);
      setParams(next, { replace: true });
    },
  ];
}
