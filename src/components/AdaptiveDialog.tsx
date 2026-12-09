import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Brain,
  Check,
  LoaderCircle,
  RefreshCw,
  Sparkles,
  Target,
  Wand2,
} from 'lucide-react';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { Modal } from './Modal';
import { getStore, useAppStore } from '../lib/store';
import { getConceptCards, queueWeakConcepts } from '../lib/selectors';
import { generateAdaptiveCards, isAIConfigured } from '../lib/ai';
import type { GeneratedCard } from '../lib/types';
import { toast } from '../lib/toast';

interface AdaptiveDialogProps {
  open: boolean;
  onClose: () => void;
  initialConceptId?: string | null;
}

function cardKey(card: GeneratedCard): string {
  return `${card.type}::${card.prompt}`;
}

function typeLabel(type: GeneratedCard['type']): string {
  if (type === 'cloze') return '填空';
  if (type === 'choice') return '选择';
  if (type === 'explain') return '解释';
  return '回忆';
}

export function AdaptiveDialog({ open, onClose, initialConceptId }: AdaptiveDialogProps) {
  const state = useAppStore();
  const navigate = useNavigate();
  const weak = useMemo(() => queueWeakConcepts(state, 12), [state]);
  const [conceptId, setConceptId] = useState<string>('');
  const [cards, setCards] = useState<GeneratedCard[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const concept = weak.find((item) => item.concept.id === conceptId)?.concept
    ?? state.concepts.find((item) => item.id === conceptId);
  const source = concept ? state.sources.find((item) => item.id === concept.sourceId) : undefined;
  const weakCards = useMemo(
    () => (concept ? getConceptCards(state, concept.id).filter((card) => card.stats.attempts > 0) : []),
    [state, concept],
  );
  const mastery = weak.find((item) => item.concept.id === concept?.id)?.mastery ?? 0;

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      return;
    }
    setCards([]);
    setSelected(new Set());
    setError('');
    setExpanded(null);
    setConceptId(initialConceptId || weak[0]?.concept.id || '');
    // Only reset when the dialog opens or the caller requests another concept.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialConceptId]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const generate = async () => {
    if (!concept || !source) return;
    if (!isAIConfigured(state.settings.ai)) {
      toast('先在设置里接入一个模型，才能生成新题；也可以先用现有卡练。', 'info');
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const generated = await generateAdaptiveCards(
        state.settings.ai,
        source,
        concept.name,
        weakCards,
        5,
        controller.signal,
      );
      setCards(generated);
      setSelected(new Set(generated.map(cardKey)));
      setExpanded(generated[0] ? cardKey(generated[0]) : null);
    } catch (caught) {
      if (controller.signal.aborted) return;
      setError(caught instanceof Error ? caught.message : 'AI 生成失败。');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const toggle = (key: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectedCards = cards.filter((card) => selected.has(cardKey(card)));

  const startExisting = () => {
    if (!concept) return;
    onClose();
    navigate(`/study?concept=${concept.id}`);
  };

  const importAndStart = () => {
    if (!concept) return;
    if (!selectedCards.length) {
      toast('至少选一张题。', 'info');
      return;
    }
    const result = getStore().addTargetedCards(concept.id, selectedCards);
    if (!result.added) {
      toast('这些题和现有题目重复，没有新增。', 'info');
      return;
    }
    toast(`已加入 ${result.added} 道变式题，开始专练。`, 'success');
    onClose();
    navigate(`/study?cards=${result.cardIds.join(',')}`);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="薄弱点闭环"
      subtitle="诊断 → 出题 → 确认入库 → 作答 → 记忆更新"
      footer={
        <div className="modal-footer-row">
          <span className="modal-footer-meta">
            {cards.length ? `已选 ${selectedCards.length} / ${cards.length} 道` : concept ? '先选薄弱概念，再生成或直接练' : '暂无薄弱概念'}
          </span>
          <div className="modal-footer-actions">
            <Button variant="ghost" onClick={onClose}>关闭</Button>
            {concept && (
              <Button variant="secondary" icon={<ArrowRight size={15} />} onClick={startExisting}>
                练现有卡
              </Button>
            )}
            {cards.length > 0 && (
              <Button variant="primary" icon={<Check size={16} />} onClick={importAndStart} disabled={!selectedCards.length}>
                入库并专练
              </Button>
            )}
          </div>
        </div>
      }
    >
      {weak.length === 0 ? (
        <EmptyState
          icon={<Brain size={26} />}
          title="还没有足够的表现数据"
          body="先完成一轮复习。出现过错误、遗忘或掌握度偏低的概念，才会进入薄弱点闭环。"
          action={<Button variant="secondary" size="sm" onClick={onClose}>先去复习</Button>}
        />
      ) : !concept || !source ? (
        <EmptyState icon={<Target size={24} />} title="这个薄弱点暂时不可用" body="它可能已经被删除，或还没有关联资料。" />
      ) : (
        <div className="adaptive">
          <div className="adaptive-diagnosis">
            <div>
              <p className="eyebrow"><Target size={14} /> 诊断</p>
              <h3>{concept.name}</h3>
              <p>{source.title} · 掌握度 {Math.round(mastery)} · {weakCards.length} 张卡有作答记录</p>
            </div>
            <div className="adaptive-stats">
              <strong>{weakCards.reduce((sum, card) => sum + card.stats.attempts, 0)}</strong>
              <span>次作答</span>
              <strong>{weakCards.reduce((sum, card) => sum + card.stats.again, 0)}</strong>
              <span>次错误</span>
              <strong>{weakCards.reduce((sum, card) => sum + card.memory.lapses, 0)}</strong>
              <span>次遗忘</span>
            </div>
          </div>

          <div className="adaptive-concepts">
            {weak.map((item) => (
              <button
                type="button"
                key={item.concept.id}
                className={item.concept.id === concept.id ? 'adaptive-concept active' : 'adaptive-concept'}
                onClick={() => {
                  abortRef.current?.abort();
                  setConceptId(item.concept.id);
                  setCards([]);
                  setSelected(new Set());
                  setError('');
                }}
              >
                {item.concept.name}
                <small>{Math.round(item.mastery)}</small>
              </button>
            ))}
          </div>

          <div className="adaptive-actions">
            <Button
              variant="primary"
              icon={loading ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />}
              onClick={generate}
              disabled={loading}
            >
              {loading ? '正在针对薄弱点出题…' : 'AI 生成 5 道变式题'}
            </Button>
            <Button variant="secondary" icon={<Wand2 size={15} />} onClick={startExisting}>
              先用现有卡练一轮
            </Button>
          </div>
          <p className="adaptive-note">
            生成的是候选题，入库前需要你确认。答完这一轮后，FSRS 会更新记忆；下次薄弱点分析会重新计算。
          </p>

          {error && <p className="adaptive-error">{error}</p>}

          {cards.length > 0 && (
            <div className="adaptive-preview">
              <div className="adaptive-preview-head">
                <div>
                  <p className="eyebrow"><Sparkles size={14} /> 候选题</p>
                  <strong>先看答案，再决定要不要入库。</strong>
                </div>
                <button
                  type="button"
                  className="text-action"
                  onClick={() => setSelected(selectedCards.length === cards.length ? new Set() : new Set(cards.map(cardKey)))}
                >
                  {selectedCards.length === cards.length ? '取消全选' : '全选'}
                </button>
              </div>
              <div className="adaptive-card-list">
                {cards.map((card) => {
                  const key = cardKey(card);
                  const isOpen = expanded === key;
                  return (
                    <article className={selected.has(key) ? 'adaptive-card selected' : 'adaptive-card'} key={key}>
                      <div className="adaptive-card-top">
                        <label className="check-row">
                          <input type="checkbox" checked={selected.has(key)} onChange={() => toggle(key)} />
                          <span className="type-badge">{typeLabel(card.type)}</span>
                        </label>
                        <button type="button" className="text-action" onClick={() => setExpanded(isOpen ? null : key)}>
                          {isOpen ? '收起' : '看答案'}
                        </button>
                      </div>
                      <p className="adaptive-prompt">{isOpen ? card.prompt : card.prompt.length > 110 ? `${card.prompt.slice(0, 110)}…` : card.prompt}</p>
                      {isOpen && (
                        <div className="adaptive-answer">
                          {card.type === 'choice' && card.options && (
                            <ol>
                              {card.options.map((option, optionIndex) => (
                                <li key={option} className={optionIndex === card.correctIndex ? 'correct' : ''}>
                                  {option}
                                </li>
                              ))}
                            </ol>
                          )}
                          <strong>答案：{card.answer}</strong>
                          {card.explanation && <p>{card.explanation}</p>}
                          {card.sourceQuote && <blockquote>{card.sourceQuote}</blockquote>}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
              {cards.length > 0 && (
                <div className="adaptive-preview-footer">
                  <Button variant="ghost" size="sm" icon={<RefreshCw size={14} />} onClick={generate} disabled={loading}>
                    重新生成
                  </Button>
                  <Button variant="primary" icon={<ArrowRight size={16} />} onClick={importAndStart} disabled={!selectedCards.length}>
                    入库并开始专练
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
