import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown, LoaderCircle, RefreshCw, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { Modal } from './Modal';
import { getStore, useAppStore } from '../lib/store';
import { generateLocalCards } from '../lib/generator';
import { generateCardsWithAI, isAIConfigured } from '../lib/ai';
import { stripCloze } from '../lib/evaluate';
import type { GeneratedCard, Source } from '../lib/types';
import { cn, truncate } from '../lib/utils';
import { toast } from '../lib/toast';

interface DistillDialogProps {
  source: Source;
  open: boolean;
  onClose: () => void;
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

export function DistillDialog({ source, open, onClose }: DistillDialogProps) {
  const state = useAppStore();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'local' | 'ai'>('local');
  const [cards, setCards] = useState<GeneratedCard[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiProgress, setAiProgress] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const runLocal = () => {
    setLoading(true);
    window.setTimeout(() => {
      const generated = generateLocalCards(source, 14);
      setCards(generated);
      setSelected(new Set(generated.map(cardKey)));
      setAiError('');
      setAiProgress('');
      setLoading(false);
    }, 120);
  };

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      return;
    }
    setMode('local');
    setExpanded(null);
    setLoading(true);
    const timer = window.setTimeout(() => {
      const generated = generateLocalCards(source, 14);
      setCards(generated);
      setSelected(new Set(generated.map(cardKey)));
      setAiError('');
      setAiProgress('');
      setLoading(false);
    }, 100);
    return () => window.clearTimeout(timer);
  }, [open, source]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const runAI = async () => {
    if (!isAIConfigured(state.settings.ai)) {
      toast('先在设置里接入一个 OpenAI 兼容模型，再使用 AI 提炼。', 'info');
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setAiError('');
    setAiProgress('准备拆分资料…');
    try {
      const generated = await generateCardsWithAI(
        state.settings.ai,
        source,
        12,
        controller.signal,
        (current, total, label) => setAiProgress(`第 ${current}/${total} 段：${label}`),
      );
      setCards(generated);
      setSelected(new Set(generated.map(cardKey)));
      setMode('ai');
    } catch (error) {
      if (controller.signal.aborted) return;
      setAiError(error instanceof Error ? error.message : 'AI 提炼失败。');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setAiProgress('');
      }
    }
  };

  const switchMode = (next: 'local' | 'ai') => {
    if (next === mode) return;
    setMode(next);
    setExpanded(null);
    if (next === 'local') {
      runLocal();
    } else {
      abortRef.current?.abort();
      setCards([]);
      setSelected(new Set());
      setLoading(false);
      setAiError('');
      setAiProgress('');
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
  const allSelected = cards.length > 0 && selectedCards.length === cards.length;

  const addToLibrary = () => {
    if (!selectedCards.length) {
      toast('至少选择一张卡片。', 'info');
      return;
    }
    const result = getStore().addGeneratedCards(source.id, selectedCards);
    toast(`加入了 ${result.added} 张卡${result.skipped ? `，跳过 ${result.skipped} 张重复或无效卡` : ''}。`, 'success');
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="提炼问题"
      subtitle={`《${source.title}》 · 先确认，再进入记忆库`}
      footer={
        <div className="modal-footer-row">
          <span className="modal-footer-meta">已选 {selectedCards.length} / {cards.length} 张</span>
          <div className="modal-footer-actions">
            <Button variant="ghost" onClick={onClose}>先不提炼</Button>
            <Button variant="primary" icon={<Check size={16} />} onClick={addToLibrary} disabled={!selectedCards.length}>
              加入记忆库
            </Button>
          </div>
        </div>
      }
    >
      <div className="distill">
        <div className="distill-toolbar">
          <div className="segmented mode-tabs">
            <button type="button" className={mode === 'local' ? 'active' : ''} onClick={() => switchMode('local')}>
              <Wand2 size={14} /> 本地规则
            </button>
            <button type="button" className={mode === 'ai' ? 'active' : ''} onClick={() => switchMode('ai')}>
              <Sparkles size={14} /> AI 提炼
            </button>
          </div>
          <div className="distill-toolbar-actions">
            {cards.length > 0 && (
              <button
                type="button"
                className="text-action"
                onClick={() => setSelected(allSelected ? new Set() : new Set(cards.map(cardKey)))}
              >
                {allSelected ? '取消全选' : '全选'}
              </button>
            )}
            <Button
              variant="secondary"
              size="sm"
              icon={mode === 'ai' ? <Sparkles size={14} /> : <RefreshCw size={14} />}
              loading={loading}
              onClick={mode === 'ai' ? runAI : runLocal}
            >
              {mode === 'ai' ? (cards.length ? '重新让 AI 提炼' : '开始 AI 提炼') : '重新提炼'}
            </Button>
          </div>
        </div>

        <div className="distill-note">
          {mode === 'local'
            ? '本地规则会从标题、定义句、加粗术语和因果句中提取问题。适合快速起步；建议你逐张检查后再加入。'
            : 'AI 会更偏向理解、区别和应用题。它会严格基于资料生成，但仍可能出错；请逐张检查。'}
        </div>

        {mode === 'ai' && !isAIConfigured(state.settings.ai) && (
          <div className="distill-error">
            <p>还没有配置 AI 导师。你仍然可以使用免费的本地规则提炼。</p>
            <Button variant="secondary" size="sm" onClick={() => { onClose(); navigate('/settings'); }}>去设置</Button>
          </div>
        )}

        {aiError && (
          <div className="distill-error">
            <p>{aiError}</p>
            <Button variant="secondary" size="sm" onClick={runAI}>重试</Button>
          </div>
        )}

        {loading ? (
          <div className="distill-loading">
            <LoaderCircle className="spin" size={24} />
            <strong>{aiProgress || (mode === 'ai' ? 'AI 正在读懂这份资料…' : '正在拆解资料…')}</strong>
            <span>长资料会自动按章节拆分，逐段提炼。</span>
          </div>
        ) : cards.length === 0 ? (
          <EmptyState
            icon={<Sparkles size={28} />}
            title={mode === 'ai' ? '还没有 AI 提炼结果' : '还没有可提炼的内容'}
            body={mode === 'ai' ? '点击上方「开始 AI 提炼」。' : '这份资料可能太短，或缺少清晰的小标题。补充一些解释性内容后再试。'}
            action={mode === 'ai' ? <Button variant="primary" onClick={runAI}>开始 AI 提炼</Button> : <Button variant="secondary" onClick={runLocal}>重新试一次</Button>}
          />
        ) : (
          <div className="distill-list">
            {cards.map((card, index) => {
              const key = cardKey(card);
              const checked = selected.has(key);
              return (
                <div className={cn('distill-card', checked && 'selected')} key={key}>
                  <label className="distill-check">
                    <input type="checkbox" checked={checked} onChange={() => toggle(key)} />
                    <span className="custom-check">{checked && <Check size={12} />}</span>
                  </label>
                  <div className="distill-card-main">
                    <div className="distill-card-meta">
                      <span className={`type-badge type-${card.type}`}>{typeLabel(card.type)}</span>
                      <span className="concept-badge">{card.concept}</span>
                      <span className="origin-badge">{card.origin === 'ai' ? 'AI' : '本地'}</span>
                      <span className="distill-index">#{index + 1}</span>
                    </div>
                    <p className="distill-prompt">{card.type === 'cloze' ? stripCloze(card.prompt) : card.prompt}</p>
                    <p className="distill-answer"><span>答案</span>{truncate(card.answer, 120)}</p>
                    <button type="button" className="distill-expand" onClick={() => setExpanded(expanded === key ? null : key)}>
                      看解析与原文 <ChevronDown size={13} className={expanded === key ? 'rotate' : ''} />
                    </button>
                    {expanded === key && (
                      <div className="distill-detail">
                        <p><strong>解析：</strong>{card.explanation || '暂无解析'}</p>
                        {card.sourceQuote && <blockquote>{card.sourceQuote}</blockquote>}
                        {card.type === 'choice' && card.options && (
                          <div className="distill-options">
                            {card.options.map((option, optionIndex) => (
                              <span key={option} className={optionIndex === card.correctIndex ? 'correct' : ''}>
                                {String.fromCharCode(65 + optionIndex)}. {option}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <button type="button" className="icon-btn distill-remove" onClick={() => setCards((current) => current.filter((item) => cardKey(item) !== key))} aria-label="移除这张卡">
                    <Trash2 size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
