import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Brain,
  Filter,
  Maximize2,
  Minus,
  Network,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { MasteryRing } from '../components/MasteryRing';
import { useAppStore } from '../lib/store';
import {
  getConceptCards,
  getConceptDueCount,
  getConceptMastery,
  getSourceCards,
  getSourceConcepts,
  getSource,
  getWikiLinks,
  findSourceByTitle,
} from '../lib/selectors';
import { layoutGraph, type GraphEdge, type GraphNode } from '../lib/graph';
import { clamp, cn, fmtRelativeDue, truncate } from '../lib/utils';

type GraphFilter = 'all' | 'weak' | 'due';

interface ViewState {
  x: number;
  y: number;
  scale: number;
}

export function GraphPage() {
  const state = useAppStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = useState<GraphFilter>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [view, setView] = useState<ViewState>({ x: 0, y: 0, scale: 1 });
  const [layoutKey, setLayoutKey] = useState(0);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{ x: number; y: number; originX: number; originY: number; moved: boolean } | null>(null);
  const sourceFilter = searchParams.get('source');
  const filteredSource = getSource(state, sourceFilter ?? undefined);

  const conceptMetrics = useMemo(() => state.concepts.map((concept) => ({
    concept,
    mastery: getConceptMastery(concept, state),
    due: getConceptDueCount(concept, state),
    cards: getConceptCards(state, concept.id),
    source: getSource(state, concept.sourceId),
  })), [state]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conceptMetrics.filter((item) => {
      if (sourceFilter && item.concept.sourceId !== sourceFilter) return false;
      if (filter === 'weak' && item.mastery >= 50) return false;
      if (filter === 'due' && item.due === 0) return false;
      if (q && !`${item.concept.name} ${item.concept.summary} ${item.source?.title ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [conceptMetrics, filter, query, sourceFilter]);

  const graph = useMemo(() => {
    const sourceIds = new Set(visible.map((item) => item.concept.sourceId));
    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    for (const sourceId of sourceIds) {
      const source = getSource(state, sourceId);
      if (!source) continue;
      const sourceCards = getSourceCards(state, sourceId);
      nodes.push({
        id: `source:${source.id}`,
        kind: 'source',
        label: source.title,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        radius: 24 + Math.min(10, Math.sqrt(sourceCards.length) * 2),
        meta: `${sourceCards.length} 张卡`,
      });
    }
    for (const item of visible) {
      nodes.push({
        id: `concept:${item.concept.id}`,
        kind: 'concept',
        label: item.concept.name,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        radius: 9 + Math.min(10, item.mastery / 10) + Math.min(3, Math.sqrt(item.cards.length)),
        meta: item.source?.title,
        value: item.mastery,
      });
      edges.push({ source: `source:${item.concept.sourceId}`, target: `concept:${item.concept.id}`, kind: 'contains' });
    }
    for (const sourceId of sourceIds) {
      const source = getSource(state, sourceId);
      if (!source) continue;
      for (const targetTitle of getWikiLinks(source)) {
        const target = findSourceByTitle(state, targetTitle);
        if (target && sourceIds.has(target.id)) {
          edges.push({ source: `source:${source.id}`, target: `source:${target.id}`, kind: 'wiki' });
        }
      }
    }
    return { nodes: layoutGraph(nodes, edges), edges };
    // layoutKey intentionally forces a fresh layout on demand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, visible, layoutKey]);

  const nodeMap = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes]);
  const selected = selectedId ? nodeMap.get(selectedId) : null;
  const hovered = hoveredId ? nodeMap.get(hoveredId) : null;
  const activeId = selectedId ?? hoveredId;
  const connected = useMemo(() => {
    if (!activeId) return new Set<string>();
    const set = new Set<string>([activeId]);
    for (const edge of graph.edges) {
      if (edge.source === activeId) set.add(edge.target);
      if (edge.target === activeId) set.add(edge.source);
    }
    return set;
  }, [activeId, graph.edges]);

  useEffect(() => {
    const element = svgRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const mouseX = event.clientX - rect.left;
      const mouseY = event.clientY - rect.top;
      setView((current) => {
        const factor = event.deltaY < 0 ? 1.12 : 0.89;
        const nextScale = clamp(current.scale * factor, 0.38, 2.5);
        const ratio = nextScale / current.scale;
        return {
          x: mouseX - (mouseX - current.x) * ratio,
          y: mouseY - (mouseY - current.y) * ratio,
          scale: nextScale,
        };
      });
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  const activeConcept = activeId?.startsWith('concept:')
    ? conceptMetrics.find((item) => item.concept.id === activeId.slice(8))
    : null;
  const activeSource = activeId?.startsWith('source:') ? getSource(state, activeId.slice(7)) : null;

  const resetView = () => { setView({ x: 0, y: 0, scale: 1 }); setSelectedId(null); setHoveredId(null); };

  if (!state.concepts.length) {
    return (
      <div className="page graph-page">
        <header className="page-head">
          <div>
            <p className="eyebrow"><Network size={14} /> 知识图谱</p>
            <h1>看见概念之间的连接。</h1>
            <p className="page-sub">每个概念是一颗节点，每篇资料是一片水域。连接越多，提取的路径越多。</p>
          </div>
        </header>
        <EmptyState
          icon={<Network size={32} />}
          title="图谱还没有节点"
          body="提炼资料并生成概念后，这里会自动长出你的知识网络。"
          action={<Button variant="primary" onClick={() => navigate('/library')}>去资料库</Button>}
        />
      </div>
    );
  }

  return (
    <div className="page graph-page">
      <header className="page-head graph-head">
        <div>
          <p className="eyebrow"><Network size={14} /> 知识图谱</p>
          <h1>看见概念之间的连接。</h1>
          <p className="page-sub">{visible.length} 个概念 · {new Set(visible.map((item) => item.concept.sourceId)).size} 篇资料 · {graph.edges.length} 条连接。单击查看，双击打开。</p>
        </div>
        <div className="head-actions">
          <label className="search-box graph-search">
            <Search size={15} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="定位概念或资料…" />
          </label>
          <Button variant="secondary" icon={<RotateCcw size={15} />} onClick={() => { resetView(); setLayoutKey((key) => key + 1); }}>重排</Button>
        </div>
      </header>

      {filteredSource && (
        <div className="graph-filter-chip">
          只看《{filteredSource.title}》
          <button type="button" onClick={() => { const next = new URLSearchParams(searchParams); next.delete('source'); setSearchParams(next, { replace: true }); }} aria-label="清除资料筛选"><X size={13} /></button>
        </div>
      )}

      <div className="graph-layout">
        <section className="graph-canvas">
          <div className="graph-toolbar">
            <div className="segmented">
              {([['all', '全部'], ['weak', '薄弱'], ['due', '到期']] as Array<[GraphFilter, string]>).map(([value, label]) => (
                <button type="button" key={value} className={cn(filter === value && 'active')} onClick={() => setFilter(value)}>
                  {value === 'all' ? <Network size={13} /> : <Filter size={13} />} {label}
                </button>
              ))}
            </div>
            <span className="graph-hint">拖拽移动 · 滚轮缩放</span>
          </div>

          <svg
            ref={svgRef}
            viewBox="0 0 1000 640"
            className="graph-svg"
            role="img"
            aria-label="概念与资料的知识图谱"
            onPointerDown={(event) => {
              if ((event.target as Element).closest('[data-node]')) return;
              dragRef.current = { x: event.clientX, y: event.clientY, originX: view.x, originY: view.y, moved: false };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const drag = dragRef.current;
              if (!drag) return;
              const dx = event.clientX - drag.x;
              const dy = event.clientY - drag.y;
              if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
              setView((current) => ({ ...current, x: drag.originX + dx, y: drag.originY + dy }));
            }}
            onPointerUp={() => { dragRef.current = null; }}
            onPointerCancel={() => { dragRef.current = null; }}
            onDoubleClick={(event) => {
              if ((event.target as Element).closest('[data-node]')) return;
              setView({ x: 0, y: 0, scale: 1 });
            }}
          >
            <defs>
              <pattern id="graph-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                <path d="M 32 0 L 0 0 0 32" fill="none" stroke="var(--line)" strokeWidth=".7" />
              </pattern>
              <radialGradient id="graph-aura" cx="50%" cy="50%" r="50%">
                <stop offset="0" stopColor="var(--jade)" stopOpacity=".12" />
                <stop offset="1" stopColor="var(--jade)" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="1000" height="640" fill="url(#graph-grid)" />
            <circle cx="500" cy="320" r="290" fill="url(#graph-aura)" />
            <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
              {graph.edges.map((edge, index) => {
                const a = nodeMap.get(edge.source);
                const b = nodeMap.get(edge.target);
                if (!a || !b) return null;
                const active = activeId ? activeId === edge.source || activeId === edge.target : false;
                return (
                  <line
                    key={`${edge.source}-${edge.target}-${index}`}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    className={cn('graph-edge', `edge-${edge.kind}`, active && 'active')}
                  />
                );
              })}
              {graph.nodes.map((node) => {
                const isActive = activeId === node.id;
                const isConnected = connected.has(node.id);
                const isDimmed = Boolean(activeId) && !isConnected;
                const isSelected = selectedId === node.id;
                const isMatch = query.trim() && node.label.toLowerCase().includes(query.trim().toLowerCase());
                const isSource = node.kind === 'source';
                const color = isSource
                  ? 'var(--ink)'
                  : (node.value ?? 0) >= 70
                    ? 'var(--jade)'
                    : (node.value ?? 0) >= 35
                      ? 'var(--amber)'
                      : (node.value ?? 0) > 0
                        ? 'var(--red)'
                        : '#2b4438';
                return (
                  <g
                    key={node.id}
                    data-node
                    className={cn('graph-node', isSource ? 'node-source' : 'node-concept', isDimmed && 'dimmed', isActive && 'active')}
                    transform={`translate(${node.x} ${node.y})`}
                    onPointerEnter={() => setHoveredId(node.id)}
                    onPointerLeave={() => setHoveredId(null)}
                    onClick={(event) => { event.stopPropagation(); setSelectedId(node.id); }}
                    onDoubleClick={(event) => {
                      event.stopPropagation();
                      if (isSource) navigate(`/library/${node.id.slice(7)}`);
                      else navigate(`/memory?concept=${node.id.slice(8)}`);
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') setSelectedId(node.id);
                    }}
                  >
                    {(isSelected || isMatch) && <circle r={node.radius + 6} className="node-halo" />}
                    {isSource ? (
                      <>
                        <rect x={-node.radius} y={-node.radius} width={node.radius * 2} height={node.radius * 2} rx={9} fill={color} className="node-shape" />
                        <text textAnchor="middle" dy="5" className="node-source-glyph">源</text>
                      </>
                    ) : (
                      <circle r={node.radius} fill={color} className="node-shape" stroke="rgba(235,230,216,.35)" />
                    )}
                    <text y={node.radius + 15} textAnchor="middle" className="node-label">
                      {truncate(node.label, isSource ? 18 : 14)}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>

          <div className="graph-zoom">
            <button type="button" className="icon-btn" onClick={() => setView((current) => ({ ...current, scale: clamp(current.scale * 1.2, 0.38, 2.5) }))} aria-label="放大"><Plus size={16} /></button>
            <span>{Math.round(view.scale * 100)}%</span>
            <button type="button" className="icon-btn" onClick={() => setView((current) => ({ ...current, scale: clamp(current.scale / 1.2, 0.38, 2.5) }))} aria-label="缩小"><Minus size={16} /></button>
            <button type="button" className="icon-btn" onClick={resetView} aria-label="复位"><Maximize2 size={15} /></button>
          </div>

          <div className="graph-legend">
            <span><i className="graph-dot source" /> 资料</span>
            <span><i className="graph-dot jade" /> 70%+</span>
            <span><i className="graph-dot amber" /> 35–69%</span>
            <span><i className="graph-dot red" /> &lt;35%</span>
            <span><i className="graph-line wiki" /> 双向链接</span>
          </div>
        </section>

        <aside className="graph-inspector">
          {activeConcept ? (
            <div className="graph-inspect">
              <p className="eyebrow"><Brain size={13} /> 概念</p>
              <h2>{activeConcept.concept.name}</h2>
              <p className="graph-inspect-sub">{activeConcept.source?.title}</p>
              <div className="graph-inspect-mastery">
                <MasteryRing value={activeConcept.mastery} size={66} stroke={5} />
                <div><strong>{activeConcept.cards.length}</strong><span>张卡</span><strong>{activeConcept.due}</strong><span>张到期</span></div>
              </div>
              <p className="graph-inspect-summary">{activeConcept.concept.summary}</p>
              <Button variant="primary" size="sm" full onClick={() => navigate(`/memory?concept=${activeConcept.concept.id}`)}>打开记忆详情</Button>
              <Button variant="secondary" size="sm" full onClick={() => navigate(`/study?concept=${activeConcept.concept.id}`)}>练这个概念</Button>
              <Button variant="ghost" size="sm" full onClick={() => navigate(`/tutor?concept=${activeConcept.concept.id}`)}>追问导师</Button>
            </div>
          ) : activeSource ? (
            <div className="graph-inspect">
              <p className="eyebrow"><Network size={13} /> 资料</p>
              <h2>{activeSource.title}</h2>
              <p className="graph-inspect-sub">{activeSource.tags.map((tag) => `#${tag}`).join(' ') || '无标签'}</p>
              <div className="graph-source-stats">
                <div><strong>{getSourceCards(state, activeSource.id).length}</strong><span>张卡</span></div>
                <div><strong>{getSourceConcepts(state, activeSource.id).length}</strong><span>个概念</span></div>
              </div>
              <p className="graph-inspect-summary">{truncate(activeSource.content.replace(/[#*>`]/g, ''), 160)}</p>
              <Button variant="primary" size="sm" full onClick={() => navigate(`/library/${activeSource.id}`)}>打开资料 <ArrowRight size={14} /></Button>
              <Button variant="secondary" size="sm" full onClick={() => navigate(`/study?source=${activeSource.id}`)}>学习这篇</Button>
            </div>
          ) : (
            <div className="graph-inspect-empty">
              <div className="graph-inspect-mark"><Network size={26} /></div>
              <h2>点击一个节点</h2>
              <p>查看概念的记忆强度，或打开资料原文。双击节点可直接跳转。</p>
              <div className="weak-mini">
                <p className="block-label">记忆最弱</p>
                {conceptMetrics.some((item) => item.cards.some((card) => card.stats.attempts > 0)) ? (
                  conceptMetrics
                    .filter((item) => item.cards.some((card) => card.stats.attempts > 0))
                    .sort((a, b) => a.mastery - b.mastery)
                    .slice(0, 4)
                    .map((item) => (
                      <button key={item.concept.id} type="button" onClick={() => setSelectedId(`concept:${item.concept.id}`)}>
                        <span>{item.concept.name}</span>
                        <strong>{Math.round(item.mastery)}%</strong>
                      </button>
                    ))
                ) : (
                  <p className="graph-no-data">还没有复习数据。完成第一轮后，这里会按真实表现标出最弱的概念。</p>
                )}
              </div>
            </div>
          )}
          <div className="graph-inspector-foot">
            <span>{hovered ? `悬停：${hovered.label}` : '单击查看 · 双击打开'}</span>
            <span>{Math.round(view.scale * 100)}%</span>
          </div>
        </aside>
      </div>
    </div>
  );
}
