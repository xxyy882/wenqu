import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FlaskConical,
  Lightbulb,
  MessageCircle,
  RotateCcw,
  Sparkles,
  Target,
  X,
  XCircle,
} from 'lucide-react';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Markdown } from '../components/Markdown';
import { useAppStore, getStore } from '../lib/store';
import {
  buildQueue,
  getConcept,
  getSource,
  getTodayOverview,
  type QueueOptions,
} from '../lib/selectors';
import {
  confidenceLabel,
  evaluateCard,
  ratingHint,
  ratingLabel,
  suggestRating,
  verdictTitle,
} from '../lib/evaluate';
import { previewSchedule } from '../lib/fsrs';
import { gradeWithAI } from '../lib/ai';
import type { AutoGrade, Card, Confidence, Rating } from '../lib/types';
import { cn, fmtDuration, fmtRelativeDue } from '../lib/utils';
import { toast } from '../lib/toast';

interface Attempt {
  cardId: string;
  rating: Rating;
  grade: AutoGrade;
  response: string;
  elapsedSec: number;
  at: string;
}

function typeLabel(card: Card): string {
  if (card.type === 'cloze') return '填空';
  if (card.type === 'choice') return '选择';
  if (card.type === 'explain') return '解释';
  return '自由回忆';
}

function ClozePrompt({ prompt, revealed }: { prompt: string; revealed: boolean }) {
  const parts = prompt.split(/(\{\{c1::.*?\}\})/g);
  return (
    <div className="cloze-prompt">
      {parts.map((part, index) => {
        const match = part.match(/^\{\{c1::(.*?)\}\}$/);
        if (!match) return <span key={index}>{part}</span>;
        return revealed ? (
          <mark key={index} className="cloze-filled">{match[1]}</mark>
        ) : (
          <span key={index} className="cloze-blank" aria-label="空格">{'\u00A0'}</span>
        );
      })}
    </div>
  );
}

export function StudyPage() {
  const state = useAppStore();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const options = useMemo<QueueOptions>(() => ({
    onlyCardId: searchParams.get('card') ?? undefined,
    cardIds: (searchParams.get('cards') ?? '').split(',').map((value) => value.trim()).filter(Boolean),
    conceptId: searchParams.get('concept') ?? undefined,
    sourceId: searchParams.get('source') ?? undefined,
    includeUpcoming: searchParams.get('upcoming') === '1',
    allCards: searchParams.get('all') === '1',
  }), [searchParams]);

  const modeLabel = options.cardIds?.length
    ? '闭环专练'
    : options.onlyCardId
    ? '单卡练习'
    : options.conceptId
      ? '概念加练'
      : options.sourceId
        ? '资料加练'
        : options.includeUpcoming
          ? '提前复习'
          : options.allCards
            ? '自由练习'
            : '今日复习';

  const buildInitialQueue = () => buildQueue(state, options);
  const [queue, setQueue] = useState<string[]>(() => buildInitialQueue().map((card) => card.id));
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Attempt[]>([]);
  const [response, setResponse] = useState('');
  const [selectedIndex, setSelectedIndex] = useState<number | undefined>(undefined);
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [grade, setGrade] = useState<AutoGrade | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [aiGrade, setAiGrade] = useState<AutoGrade | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const startedAt = useRef(Date.now());
  const cardStartedAt = useRef(Date.now());
  const answerRef = useRef<HTMLDivElement>(null);
  const retryCount = useRef(new Map<string, number>());
  const signature = searchParams.toString();
  const signatureRef = useRef(signature);

  const currentCard = queue[index] ? state.cards.find((card) => card.id === queue[index]) : undefined;
  const hasClozeMarker = Boolean(currentCard?.prompt.includes('{{c1::'));

  useEffect(() => {
    if (signatureRef.current === signature) return;
    signatureRef.current = signature;
    const next = buildQueue(state, options);
    setQueue(next.map((card) => card.id));
    setIndex(0);
    setResults([]);
    setRevealed(false);
    setGrade(null);
    setAiGrade(null);
    setResponse('');
    setSelectedIndex(undefined);
    setConfidence(null);
    startedAt.current = Date.now();
    cardStartedAt.current = Date.now();
  }, [signature, state, options]);

  useEffect(() => {
    if (!currentCard) return;
    setRevealed(false);
    setGrade(null);
    setAiGrade(null);
    setResponse('');
    setSelectedIndex(undefined);
    setConfidence(null);
    setElapsedSec(0);
    cardStartedAt.current = Date.now();
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [currentCard?.id, index]);

  useEffect(() => {
    if (!revealed) return;
    window.setTimeout(() => answerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }, [revealed]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        if (!revealed) submit(false);
        return;
      }
      if (!revealed) return;
      if (['1', '2', '3', '4'].includes(event.key)) {
        event.preventDefault();
        rate(Number(event.key) as Rating);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!queue.length) {
    return (
      <div className="study-shell">
        <StudyHeader onExit={() => navigate('/today')} progress={0} label={modeLabel} detail="没有待复习的卡片" />
        <div className="study-empty">
          <EmptyState
            icon={<CheckCircle2 size={34} />}
            title={options.includeUpcoming ? '接下来没有可提前复习的卡' : '现在没有到期的卡片'}
            body={options.includeUpcoming ? '再等一等，或者去添加新的资料。' : '记忆需要间隔。你可以提前复习，或把下一份资料放进来。'}
            action={
              <div className="empty-actions">
                <Button variant="primary" onClick={() => navigate('/study?upcoming=1')} icon={<Clock3 size={16} />}>提前复习</Button>
                <Button variant="secondary" onClick={() => navigate('/library?new=1')} icon={<BookOpen size={16} />}>添加资料</Button>
                <Button variant="ghost" onClick={() => navigate('/today')}>回到今日</Button>
              </div>
            }
          />
        </div>
      </div>
    );
  }

  if (!currentCard) {
    return (
      <SessionSummary
        results={results}
        state={state}
        elapsed={Math.max(1, Math.round((Date.now() - startedAt.current) / 1000))}
        onAgain={() => {
          const next = buildQueue(getStore().getSnapshot(), options);
          if (!next.length) {
            toast('暂时没有更多卡片了。', 'info');
            return;
          }
          setQueue(next.map((card) => card.id));
          setIndex(0);
          setResults([]);
          retryCount.current.clear();
          setRevealed(false);
          setGrade(null);
          setResponse('');
          setSelectedIndex(undefined);
          startedAt.current = Date.now();
        }}
        onExit={() => navigate('/today')}
        onMemory={() => navigate('/memory')}
        modeLabel={modeLabel}
      />
    );
  }

  const source = getSource(state, currentCard.sourceId);
  const concept = getConcept(state, currentCard.conceptId);
  const preview = previewSchedule(currentCard.memory);
  const suggested = grade ? suggestRating(grade, currentCard, confidence, elapsedSec) : null;
  const isNew = currentCard.memory.reps === 0;
  const isLeech = currentCard.stats.again >= 4 || currentCard.memory.lapses >= 3;
  const hasAI = state.settings.ai.enabled && Boolean(state.settings.ai.baseUrl && state.settings.ai.model);

  function submit(forceBlank: boolean) {
    if (!currentCard || revealed) return;
    if (currentCard.type === 'choice' && selectedIndex === undefined && !forceBlank) {
      toast('先选一个选项，或者直接看答案。', 'info');
      return;
    }
    if (currentCard.type !== 'choice' && !response.trim() && !forceBlank) {
      toast('先写下你的回忆；想不出来也可以直接看答案。', 'info');
      return;
    }
    const elapsed = Math.max(0, (Date.now() - cardStartedAt.current) / 1000);
    const value = currentCard.type === 'choice'
      ? currentCard.options?.[selectedIndex ?? -1] ?? ''
      : forceBlank
        ? ''
        : response;
    const result = evaluateCard(currentCard, value, currentCard.type === 'choice' ? selectedIndex : undefined);
    setElapsedSec(elapsed);
    setResponse(value);
    setGrade(result);
    setRevealed(true);
  }

  function rate(rating: Rating) {
    if (!currentCard || !grade) return;
    const event = getStore().recordReview({
      cardId: currentCard.id,
      rating,
      verdict: grade.verdict,
      correct: grade.verdict === 'correct',
      response,
      confidence,
      elapsedSec,
      autoScore: grade.score,
    });
    setResults((current) => [
      ...current,
      {
        cardId: currentCard.id,
        rating,
        grade,
        response,
        elapsedSec,
        at: event.at,
      },
    ]);
    if (rating === 1) {
      const count = retryCount.current.get(currentCard.id) ?? 0;
      if (count < 1) {
        retryCount.current.set(currentCard.id, count + 1);
        setQueue((current) => {
          const next = [...current];
          const insertAt = Math.min(next.length, index + 4);
          next.splice(insertAt, 0, currentCard.id);
          return next;
        });
        toast('已放回本轮队列，过几张再来一次。', 'info');
      }
    }
    setIndex((current) => current + 1);
  }

  async function askAI() {
    if (!currentCard || !hasAI) return;
    setAiLoading(true);
    try {
      const result = await gradeWithAI(state.settings.ai, currentCard, response);
      setAiGrade(result);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'AI 批改失败。', 'error');
    } finally {
      setAiLoading(false);
    }
  }

  return (
    <div className="study-shell">
      <StudyHeader
        onExit={() => navigate('/today')}
        progress={(index + 1) / queue.length}
        label={modeLabel}
        detail={source ? source.title : '自由练习'}
        meta={`${index + 1} / ${queue.length}`}
      />

      <main className="study-main">
        <div className="study-context">
          <div className="study-badges">
            <span className="type-badge">{typeLabel(currentCard)}</span>
            {isNew && <span className="soft-badge">第一次见</span>}
            {isLeech && <span className="warn-badge">需要拆开</span>}
            {concept && <span className="concept-badge"><Target size={12} /> {concept.name}</span>}
          </div>
          <div className="study-context-links">
            {source && <Link to={`/library/${source.id}`}><BookOpen size={13} /> {source.title}</Link>}
            {concept && <Link to={`/memory?concept=${concept.id}`}>记忆强度 <ChevronRight size={13} /></Link>}
          </div>
        </div>

        <section className="question-card">
          <div className="question-number">Q{String(index + 1).padStart(2, '0')}</div>
          {currentCard.qualityIssue && (
            <div className="question-quality-warning">
              <span>题目质量提醒：{currentCard.qualityIssue}</span>
              <Link to={`/library/${currentCard.sourceId}`}>去修正 <ChevronRight size={13} /></Link>
            </div>
          )}

          {hasClozeMarker ? (
            <ClozePrompt prompt={currentCard.prompt} revealed={revealed} />
          ) : (
            <h1 className="question-text">{currentCard.prompt}</h1>
          )}

          {currentCard.type === 'choice' ? (
            <div className="choice-list" role="radiogroup" aria-label="选项">
              {(currentCard.options ?? []).map((option, optionIndex) => {
                const isSelected = selectedIndex === optionIndex;
                const isCorrect = revealed && optionIndex === currentCard.correctIndex;
                const isWrong = revealed && isSelected && optionIndex !== currentCard.correctIndex;
                return (
                  <button
                    type="button"
                    key={option}
                    className={cn('choice-option', isSelected && 'selected', isCorrect && 'correct', isWrong && 'wrong')}
                    onClick={() => !revealed && setSelectedIndex(optionIndex)}
                    disabled={revealed}
                    role="radio"
                    aria-checked={isSelected}
                  >
                    <span className="choice-letter">{String.fromCharCode(65 + optionIndex)}</span>
                    <span>{option}</span>
                    {isCorrect && <Check size={17} />}
                    {isWrong && <X size={17} />}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="answer-input-wrap">
              <textarea
                className={cn('answer-input', currentCard.type === 'explain' && 'answer-input-tall')}
                value={response}
                onChange={(event) => setResponse(event.target.value)}
                placeholder={currentCard.type === 'explain' ? '用自己的话解释，最好举一个例子…' : '先别翻资料，把你能想起来的写下来…'}
                disabled={revealed}
                rows={currentCard.type === 'explain' ? 6 : 4}
                autoFocus
              />
              <div className="answer-input-meta">
                <span>写得粗糙没关系，提取本身才是关键</span>
                <span>{response.length} 字</span>
              </div>
            </div>
          )}

          <div className="question-tools">
            <Link to={`/library/${currentCard.sourceId}`}>题目或答案有误？去修正</Link>
          </div>

          {!revealed && (
            <>
              <div className="confidence-row">
                <span><Lightbulb size={14} /> 答之前，估一下把握（可选）</span>
                <div className="segmented">
                  {([1, 2, 3] as Confidence[]).map((level) => (
                    <button
                      type="button"
                      key={level}
                      className={cn(confidence === level && 'active')}
                      onClick={() => setConfidence(confidence === level ? null : level)}
                    >
                      {confidenceLabel(level)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="question-actions">
                <Button variant="primary" size="lg" onClick={() => submit(false)} disabled={currentCard.type === 'choice' ? selectedIndex === undefined : !response.trim()}>
                  提交并看答案 <ArrowRight size={17} />
                </Button>
                <button type="button" className="text-action" onClick={() => submit(true)}>
                  想不出来，直接看答案
                </button>
                <span className="keyboard-tip"><kbd>Ctrl</kbd> + <kbd>Enter</kbd></span>
              </div>
            </>
          )}
        </section>

        {revealed && grade && (
          <section className="feedback" ref={answerRef}>
            <div className={cn('feedback-banner', `feedback-${grade.verdict}`)}>
              <div className="feedback-icon">
                {grade.verdict === 'correct' ? <CheckCircle2 size={24} /> : grade.verdict === 'partial' ? <Target size={24} /> : <XCircle size={24} />}
              </div>
              <div>
                <h2>{verdictTitle(grade)}</h2>
                <p>{grade.note}</p>
              </div>
              {currentCard.type !== 'choice' && !grade.verdict.startsWith('blank') && (
                <div className="feedback-score">
                  <strong>{Math.round(grade.score * 100)}%</strong>
                  <span>参考匹配</span>
                </div>
              )}
            </div>

            <div className="feedback-grid">
              <div className="answer-block">
                <p className="block-label">参考答案</p>
                {currentCard.type === 'choice' ? (
                  <div className="choice-answer">
                    <span className="answer-letter">{String.fromCharCode(65 + (currentCard.correctIndex ?? 0))}</span>
                    <strong>{currentCard.options?.[currentCard.correctIndex ?? 0] ?? currentCard.answer}</strong>
                  </div>
                ) : (
                  <Markdown>{currentCard.answer}</Markdown>
                )}

                {currentCard.explanation && (
                  <div className="explanation">
                    <p className="block-label">为什么</p>
                    <Markdown>{currentCard.explanation}</Markdown>
                  </div>
                )}

                {(grade.matched.length > 0 || grade.missing.length > 0) && currentCard.type !== 'choice' && (
                  <div className="keyword-check">
                    {grade.matched.length > 0 && (
                      <div>
                        <span className="keyword-label good">你提到了</span>
                        <div className="keyword-chips">
                          {grade.matched.slice(0, 6).map((item) => <span key={item} className="keyword good">{item}</span>)}
                        </div>
                      </div>
                    )}
                    {grade.missing.length > 0 && (
                      <div>
                        <span className="keyword-label missing">参考答案里的要点</span>
                        <div className="keyword-chips">
                          {grade.missing.slice(0, 6).map((item) => <span key={item} className="keyword missing">{item}</span>)}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <aside className="feedback-side">
                {currentCard.sourceQuote && (
                  <div className="source-quote">
                    <p className="block-label"><BookOpen size={13} /> 原文依据</p>
                    <blockquote>{currentCard.sourceQuote}</blockquote>
                    {source && <Link to={`/library/${source.id}`}>查看《{source.title}》 <ArrowRight size={13} /></Link>}
                  </div>
                )}

                <div className="feedback-tools">
                  <button
                    type="button"
                    className="tool-action"
                    onClick={() => navigate(`/tutor?card=${currentCard.id}&q=${encodeURIComponent(`这道题我还是不太懂：${currentCard.prompt}`)}`)}
                  >
                    <MessageCircle size={16} />
                    <span>追问导师</span>
                    <ChevronRight size={14} />
                  </button>
                  {hasAI && currentCard.type !== 'choice' && (
                    <button type="button" className="tool-action" onClick={askAI} disabled={aiLoading}>
                      <Sparkles size={16} />
                      <span>{aiLoading ? 'AI 正在对照…' : '让 AI 再对照一次'}</span>
                      <ChevronRight size={14} />
                    </button>
                  )}
                </div>

                {aiGrade && (
                  <div className="ai-grade">
                    <p className="block-label"><Sparkles size={13} /> AI 对照 <span>仅供参考</span></p>
                    <div className="ai-grade-head"><strong>{Math.round(aiGrade.score * 100)}%</strong><span>{aiGrade.verdict === 'correct' ? '概念正确' : aiGrade.verdict === 'partial' ? '部分正确' : '需要再看'}</span></div>
                    <p>{aiGrade.note}</p>
                    {aiGrade.missing.length > 0 && <small>还可补充：{aiGrade.missing.join('、')}</small>}
                    {aiGrade.verdict !== grade.verdict && <small>AI 与自动对照的判断不同。请回看原文，再决定自己的评分。</small>}
                  </div>
                )}

                <div className="next-review">
                  <p className="block-label"><Clock3 size={13} /> 记忆稳定度</p>
                  <strong>{currentCard.memory.stability < 1 ? '刚刚建立' : `${Math.round(currentCard.memory.stability)} 天`}</strong>
                  <span>评分后会重新计算下一次复习</span>
                </div>
              </aside>
            </div>

            <div className="rating-section">
              <div className="rating-head">
                <div>
                  <p className="block-label">这次回忆有多难？</p>
                  <h3>诚实评分，记忆曲线才会准。</h3>
                </div>
                {suggested && <span className="suggested-note">根据你的回答，建议「{ratingLabel(suggested)}」</span>}
              </div>
              <div className="rating-grid">
                {([1, 2, 3, 4] as Rating[]).map((rating) => (
                  <button
                    type="button"
                    key={rating}
                    className={cn('rating-btn', `rating-${rating}`, suggested === rating && 'suggested')}
                    onClick={() => rate(rating)}
                  >
                    <span className="rating-key">{rating}</span>
                    <span className="rating-copy">
                      <strong>{ratingLabel(rating)}</strong>
                      <small>{ratingHint(rating)}</small>
                    </span>
                    <span className="rating-interval">{preview[rating].label}</span>
                  </button>
                ))}
              </div>
              <p className="rating-foot"><FlaskConical size={13} /> 间隔由 FSRS-6 根据稳定度、难度与目标保持率计算。理论保持率 90%。</p>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function StudyHeader({
  onExit,
  progress,
  label,
  detail,
  meta,
}: {
  onExit: () => void;
  progress: number;
  label: string;
  detail: string;
  meta?: string;
}) {
  return (
    <header className="study-header">
      <button type="button" className="icon-btn" onClick={onExit} aria-label="退出学习">
        <X size={19} />
      </button>
      <div className="study-header-title">
        <span>{label}</span>
        <strong>{detail}</strong>
      </div>
      <div className="study-progress">
        <div className="study-progress-track"><i style={{ width: `${Math.min(100, Math.max(0, progress * 100))}%` }} /></div>
        {meta && <span>{meta}</span>}
      </div>
      <div className="study-header-hint"><kbd>1</kbd>–<kbd>4</kbd> 评分 · <kbd>Ctrl</kbd>+<kbd>Enter</kbd> 提交</div>
    </header>
  );
}

function SessionSummary({
  results,
  state,
  elapsed,
  onAgain,
  onExit,
  onMemory,
  modeLabel,
}: {
  results: Attempt[];
  state: ReturnType<typeof useAppStore>;
  elapsed: number;
  onAgain: () => void;
  onExit: () => void;
  onMemory: () => void;
  modeLabel: string;
}) {
  const navigate = useNavigate();
  const unique = new Map<string, Attempt>();
  for (const attempt of results) {
    if (!unique.has(attempt.cardId)) unique.set(attempt.cardId, attempt);
  }
  const firstAttempts = [...unique.values()];
  const remembered = firstAttempts.filter((attempt) => attempt.rating >= 3).length;
  const rememberedRate = firstAttempts.length ? remembered / firstAttempts.length : 0;
  const weak = firstAttempts.filter((attempt) => attempt.rating <= 2).slice(0, 5);
  const dueCards = state.cards
    .filter((card) => card.memory.reps > 0 && new Date(card.memory.dueAt).getTime() > Date.now())
    .sort((a, b) => new Date(a.memory.dueAt).getTime() - new Date(b.memory.dueAt).getTime());
  const overview = getTodayOverview(state);

  if (!results.length) {
    return (
      <div className="study-shell">
        <StudyHeader onExit={onExit} progress={0} label={modeLabel} detail="本轮结束" />
        <div className="study-empty">
          <EmptyState
            icon={<RotateCcw size={30} />}
            title="这一轮没有记录"
            body="可能是卡片已被移除，或你提前退出了。回到今日重新开始即可。"
            action={<Button variant="primary" onClick={onExit}>回到今日</Button>}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="study-shell summary-shell">
      <header className="summary-top">
        <button type="button" className="icon-btn" onClick={onExit} aria-label="回到今日"><ArrowLeft size={19} /></button>
        <span>本轮结算</span>
        <span>{modeLabel}</span>
      </header>
      <main className="summary-main">
        <div className="summary-hero">
          <div className="summary-mark"><CheckCircle2 size={30} /></div>
          <p className="eyebrow">提取完成</p>
          <h1>{rememberedRate >= 0.7 ? '这一轮，记忆又稳了一点。' : '暴露缺口，也是有效学习。'}</h1>
          <p>
            {firstAttempts.length} 张卡，{results.length} 次提取，{fmtDuration(elapsed)}。
            {overview.dueCount > 0
              ? `还有 ${overview.dueCount} 张到期卡，可以再来一组。`
              : overview.newCount > 0
                ? `今天的到期卡处理完了，还有 ${overview.newCount} 张新卡可以继续。`
                : '今天的到期卡和新卡都已经处理完。'}
          </p>
        </div>

        <div className="summary-stats">
          <div><strong>{firstAttempts.length}</strong><span>完成卡片</span></div>
          <div><strong>{Math.round(rememberedRate * 100)}%</strong><span>自评想起率</span></div>
          <div><strong>{fmtDuration(elapsed)}</strong><span>本轮用时</span></div>
          <div><strong>{dueCards[0] ? fmtRelativeDue(dueCards[0].memory.dueAt) : '—'}</strong><span>下次复习</span></div>
        </div>

        {weak.length > 0 && (
          <section className="summary-section">
            <div className="summary-section-head">
              <h2>值得再拆开的地方</h2>
              <span>评分“忘记了 / 有点难”的卡</span>
            </div>
            <div className="summary-weak">
              {weak.map((attempt) => {
                const card = state.cards.find((item) => item.id === attempt.cardId);
                if (!card) return null;
                const concept = state.concepts.find((item) => item.id === card.conceptId);
                return (
                  <button key={attempt.cardId} type="button" onClick={() => navigate(`/tutor?card=${card.id}&q=${encodeURIComponent(`我还是不太懂：${card.prompt}`)}`)}>
                    <span className={`weak-dot rating-${attempt.rating}`} />
                    <span><strong>{concept?.name ?? '概念'}</strong><small>{card.prompt}</small></span>
                    <ChevronRight size={15} />
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <div className="summary-actions">
          <Button variant="primary" size="lg" icon={<RotateCcw size={17} />} onClick={onAgain}>再来一组</Button>
          <Button variant="secondary" size="lg" icon={<Target size={17} />} onClick={onMemory}>查看记忆库</Button>
          <Button variant="ghost" size="lg" onClick={onExit}>回到今日</Button>
        </div>
        <p className="summary-foot"><FlaskConical size={14} /> 隔一段时间再回来，比连续刷十遍更有用。</p>
      </main>
    </div>
  );
}
