import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Brain,
  CalendarDays,
  ChevronRight,
  Clock3,
  Flame,
  FlaskConical,
  MessageCircle,
  Plus,
  Sparkles,
  Target,
} from 'lucide-react';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Heatmap } from '../components/Heatmap';
import { MasteryRing } from '../components/MasteryRing';
import { AdaptiveDialog } from '../components/AdaptiveDialog';
import { useAppStore } from '../lib/store';
import {
  getConceptCards,
  getExamPlan,
  getSource,
  getStreak,
  getTodayOverview,
  queueWeakConcepts,
} from '../lib/selectors';
import { fmtDateLong, fmtRelativeDue, fmtRelativeTime, truncate } from '../lib/utils';

function greeting(now = new Date()): string {
  const hour = now.getHours();
  if (hour < 6) return '还没睡？先学一点点。';
  if (hour < 11) return '早上好，先取一次记忆。';
  if (hour < 14) return '中午好，来做一道题。';
  if (hour < 18) return '下午好，把记忆捞出来。';
  return '晚上好，今天的记忆还没结算。';
}

export function TodayPage() {
  const state = useAppStore();
  const navigate = useNavigate();
  const overview = useMemo(() => getTodayOverview(state), [state]);
  const streak = useMemo(() => getStreak(state), [state]);
  const weak = useMemo(() => queueWeakConcepts(state, 4), [state]);
  const exam = useMemo(() => getExamPlan(state), [state]);
  const [adaptiveOpen, setAdaptiveOpen] = useState(false);
  const [adaptiveConceptId, setAdaptiveConceptId] = useState<string | null>(null);
  const openAdaptive = (conceptId?: string) => {
    setAdaptiveConceptId(conceptId ?? null);
    setAdaptiveOpen(true);
  };
  const plan = overview.dueCount + overview.newCount;
  const planned = Math.max(1, overview.completedUnique + overview.dueCount + overview.newCount);
  const progress = overview.completedUnique / planned;

  const start = () => {
    if (plan > 0) navigate('/study');
    else if (overview.nextDue) navigate('/study?upcoming=1');
    else navigate('/library?new=1');
  };

  const recentChats = state.chats.filter((thread) => thread.messages.length).slice(0, 3);

  return (
    <div className="page today-page">
      <header className="page-head today-head">
        <div>
          <p className="eyebrow">{fmtDateLong()}</p>
          <h1>{greeting()}</h1>
          <p className="page-sub">
            {state.settings.displayName ? `${state.settings.displayName}，` : ''}
            今天不需要“看完”，只需要把该记的取出来。
          </p>
        </div>
        <div className="head-actions">
          <div className="streak-pill"><Flame size={15} /> {streak > 0 ? `连续 ${streak} 天` : '今天开始'}</div>
          <Button variant="secondary" icon={<Plus size={16} />} onClick={() => navigate('/library?new=1')}>
            添加资料
          </Button>
        </div>
      </header>

      {exam && (
        <div className="exam-strip">
          <CalendarDays size={18} />
          <div>
            <strong>{exam.title}</strong>
            <span>
              还有 {exam.daysLeft} 天 · 未学 {exam.unseen} 张
              {exam.unseen > 0 ? ` · 建议每天新学 ${exam.perDay} 张` : ' · 已全部进入记忆循环'}
            </span>
          </div>
          <Link to="/settings">调整目标 <ChevronRight size={14} /></Link>
        </div>
      )}

      <section className="today-hero">
        <div className="hero-orbit" aria-hidden="true">
          <i /><i /><i />
        </div>
        <div className="hero-copy">
          <p className="eyebrow"><Sparkles size={14} /> 今日处方</p>
          <h2>{plan > 0 ? '先回忆，再看答案。' : overview.nextDue ? '今天的到期卡已经清空。' : '从一份资料开始。'}</h2>
          <p className="hero-lede">
            {plan > 0
              ? `有 ${overview.dueCount} 张卡到期待复习，${overview.newCount} 张新卡可以开始。预计 ${overview.estimatedMinutes || 1} 分钟，不需要一次做完。`
              : overview.nextDue
                ? `下一次复习在 ${fmtRelativeDue(overview.nextDue.memory.dueAt)}。你可以提前复习，也可以趁现在放进新资料。`
                : '把你要学的内容放进来，问渠会帮你拆成问题，并按记忆曲线安排复习。'}
          </p>
          <div className="hero-actions">
            <Button variant="primary" size="lg" icon={<ArrowRight size={18} />} onClick={start}>
              {plan > 0 ? '开始今日学习' : overview.nextDue ? '提前复习' : '添加第一份资料'}
            </Button>
            {plan > 0 && overview.nextDue && (
              <button type="button" className="text-action" onClick={() => navigate('/study?upcoming=1')}>
                提前看接下来的卡 <ArrowUpRight size={14} />
              </button>
            )}
            {plan === 0 && <button type="button" className="text-action" onClick={() => navigate('/memory')}>打开记忆库 <ArrowUpRight size={14} /></button>}
          </div>
          <div className="hero-meta">
            <span><i className="dot dot-jade" /> {overview.dueCount} 待复习</span>
            <span><i className="dot dot-amber" /> {overview.newCount} 新卡</span>
            <span><Clock3 size={14} /> 约 {overview.estimatedMinutes || 0} 分钟</span>
          </div>
        </div>
        <div className="hero-progress">
          <MasteryRing value={progress * 100} size={142} stroke={8} tone="jade" label={`今日进度 ${Math.round(progress * 100)}%`} />
          <strong>{overview.completedUnique} / {planned === 1 && overview.completedUnique === 0 ? 0 : planned}</strong>
          <span>今日已完成的提取</span>
          {overview.reviewCount > 0 && <small>{overview.reviewCount} 次作答 · {overview.minutes} 分钟</small>}
        </div>
      </section>

      <section className="stat-grid" aria-label="今日概览">
        <div className="stat-card">
          <span className="stat-icon jade"><Brain size={18} /></span>
          <div><strong>{overview.dueCount}</strong><span>到期待复习</span></div>
          <small>{overview.dueCount > 0 ? '先处理它们' : '暂无到期'}</small>
        </div>
        <div className="stat-card">
          <span className="stat-icon amber"><Sparkles size={18} /></span>
          <div><strong>{overview.newCount}</strong><span>今天可学新卡</span></div>
          <small>{overview.totalNewRemaining} 张未学</small>
        </div>
        <div className="stat-card">
          <span className="stat-icon ink"><Clock3 size={18} /></span>
          <div><strong>{overview.estimatedMinutes}</strong><span>预计分钟</span></div>
          <small>按当前队列估算</small>
        </div>
        <div className="stat-card">
          <span className="stat-icon red"><Flame size={18} /></span>
          <div><strong>{streak}</strong><span>连续天数</span></div>
          <small>{streak > 0 ? '别断掉今天的链' : '今天做一张就点亮'}</small>
        </div>
      </section>

      <AdaptiveDialog open={adaptiveOpen} onClose={() => setAdaptiveOpen(false)} initialConceptId={adaptiveConceptId} />

      <div className="today-grid">
        <section className="panel weak-panel">
          <header className="panel-head">
            <div>
              <p className="eyebrow"><Target size={14} /> 记忆的薄弱处</p>
              <h2>先把最松的地方拧紧</h2>
            </div>
            <div className="weak-panel-tools">
              {weak.length > 0 && (
                <Button variant="secondary" size="sm" icon={<Sparkles size={14} />} onClick={() => openAdaptive()}>
                  弱点闭环
                </Button>
              )}
              <Link to="/memory" className="link-more">查看记忆库 <ChevronRight size={14} /></Link>
            </div>
          </header>
          {weak.length === 0 ? (
            <EmptyState
              icon={<Brain size={26} />}
              title={!state.cards.length ? '还没有概念' : state.reviews.length === 0 ? '第一批记忆还没开始' : '暂时没有明显的薄弱概念'}
              body={
                !state.cards.length
                  ? '导入资料并提炼问题后，这里会长出你的记忆地图。'
                  : state.reviews.length === 0
                    ? '今天的卡还没开始。做完第一轮，这里会按真实表现标出需要回头处理的地方。'
                    : '继续复习，记忆库会根据你的表现更新薄弱点。'
              }
              action={
                !state.cards.length
                  ? <Button variant="secondary" size="sm" onClick={() => navigate('/library?new=1')}>添加资料</Button>
                  : state.reviews.length === 0
                    ? <Button variant="primary" size="sm" onClick={() => navigate('/study')}>开始第一轮</Button>
                    : undefined
              }
            />
          ) : (
            <div className="weak-list">
              {weak.map(({ concept, mastery, due }) => {
                const source = getSource(state, concept.sourceId);
                const cardCount = getConceptCards(state, concept.id).length;
                return (
                  <div className="weak-row" key={concept.id}>
                    <MasteryRing value={mastery} size={42} stroke={3.5} />
                    <div className="weak-copy">
                      <Link to={`/memory?concept=${concept.id}`}>{concept.name}</Link>
                      <span>{source?.title ?? '未知资料'} · {cardCount} 张卡 {due > 0 ? `· ${due} 张到期` : ''}</span>
                    </div>
                    <div className="weak-actions">
                      <button type="button" className="mini-action" onClick={() => navigate(`/study?concept=${concept.id}`)}>练一下</button>
                      <button type="button" className="mini-action" onClick={() => openAdaptive(concept.id)}>AI 出题</button>
                      <button type="button" className="icon-btn" aria-label={`追问${concept.name}`} onClick={() => navigate(`/tutor?concept=${concept.id}`)}>
                        <MessageCircle size={16} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="panel heat-panel">
          <header className="panel-head">
            <div>
              <p className="eyebrow"><CalendarDays size={14} /> 节奏</p>
              <h2>记忆不是一天练成的</h2>
            </div>
            <Link to="/stats" className="link-more">完整统计 <ChevronRight size={14} /></Link>
          </header>
          <Heatmap weeks={14} />
          <div className="heat-note">
            <span><i className="dot dot-jade" /> 每一次提取，都会让记忆更稳定一点</span>
            <Link to="/science">为什么这样安排？ <ArrowUpRight size={13} /></Link>
          </div>
        </section>
      </div>

      <div className="today-bottom-grid">
        <section className="panel today-chat-panel">
          <header className="panel-head">
            <div>
              <p className="eyebrow"><Sparkles size={14} /> 继续追问</p>
              <h2>还有哪里没通？</h2>
            </div>
            <Link to="/tutor" className="link-more">新追问 <ChevronRight size={14} /></Link>
          </header>
          {recentChats.length ? (
            <div className="recent-chats">
              {recentChats.map((thread) => {
                const last = thread.messages[thread.messages.length - 1];
                return (
                  <button key={thread.id} type="button" className="recent-chat" onClick={() => navigate(`/tutor?thread=${thread.id}`)}>
                    <span className="chat-dot" />
                    <span>
                      <strong>{thread.title}</strong>
                      <small>{truncate(last?.content ?? '', 60)}</small>
                    </span>
                    <time>{fmtRelativeTime(thread.updatedAt)}</time>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="question-chips">
              <p>不知道从哪问起？试试：</p>
              <button type="button" onClick={() => navigate('/tutor?q=' + encodeURIComponent('为什么间隔重复比集中复习更有效？'))}>为什么间隔重复有效？</button>
              <button type="button" onClick={() => navigate('/tutor?q=' + encodeURIComponent('检索练习和重读的区别是什么？'))}>检索 vs 重读</button>
              <button type="button" onClick={() => navigate('/tutor?q=' + encodeURIComponent('举一个合意困难的例子'))}>什么是合意困难？</button>
            </div>
          )}
        </section>

        <section className="panel method-panel">
          <p className="eyebrow"><FlaskConical size={14} /> 学习科学</p>
          <blockquote>“提取，而不是重读，是让记忆变牢的动作。”</blockquote>
          <p>问渠的每一次答题都遵循：先回忆 → 看答案 → 自我评估 → 调整下一次间隔。这套流程结合了检索练习、间隔重复与元认知校准。</p>
          <Link to="/science" className="text-action">看看背后的研究 <ArrowUpRight size={14} /></Link>
        </section>
      </div>
    </div>
  );
}

