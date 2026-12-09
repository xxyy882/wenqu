import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarDays,
  ChevronRight,
  Edit3,
  FileText,
  FolderOpen,
  Link2,
  MessageCircle,
  Plus,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { Button } from '../components/Button';
import { CardEditor } from '../components/CardEditor';
import { DistillDialog } from '../components/DistillDialog';
import { EmptyState } from '../components/EmptyState';
import { Markdown } from '../components/Markdown';
import { MasteryRing } from '../components/MasteryRing';
import { Modal } from '../components/Modal';
import { getStore, useAppStore } from '../lib/store';
import {
  getBacklinks,
  getCardMastery,
  getConceptMastery,
  getSourceCards,
  getSourceConcepts,
  getWikiLinks,
  isDueCard,
  isNewCard,
} from '../lib/selectors';
import { downloadText, fmtDateTime, fmtRelativeDue, fmtRelativeTime, parseTags, stripMarkdown, truncate } from '../lib/utils';
import type { Card, Source } from '../lib/types';
import { toast } from '../lib/toast';

function typeLabel(card: Card): string {
  if (card.type === 'cloze') return '填空';
  if (card.type === 'choice') return '选择';
  if (card.type === 'explain') return '解释';
  return '回忆';
}

export function SourceDetailPage() {
  const { id } = useParams();
  const state = useAppStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const source = state.sources.find((item) => item.id === id);
  const [distillOpen, setDistillOpen] = useState(false);
  const [distillSnapshot, setDistillSnapshot] = useState<Source | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<Card | undefined>(undefined);
  const [editOpen, setEditOpen] = useState(false);
  const handledDistill = useRef(false);

  useEffect(() => {
    if (!source || searchParams.get('distill') !== '1' || handledDistill.current) return;
    handledDistill.current = true;
    setDistillSnapshot(source);
    setDistillOpen(true);
    setSearchParams({}, { replace: true });
  }, [source, searchParams, setSearchParams]);

  const cards = useMemo(() => {
    if (!source) return [];
    return [...getSourceCards(state, source.id)].sort((a, b) => {
      if (isDueCard(a) !== isDueCard(b)) return isDueCard(a) ? -1 : 1;
      if (isNewCard(a) !== isNewCard(b)) return isNewCard(a) ? 1 : -1;
      return getCardMastery(a) - getCardMastery(b);
    });
  }, [state, source]);
  const concepts = source ? getSourceConcepts(state, source.id) : [];
  const backlinks = source ? getBacklinks(state, source) : [];
  const wikiLinks = source ? getWikiLinks(source) : [];
  const mastery = cards.length ? cards.reduce((sum, card) => sum + getCardMastery(card), 0) / cards.length : 0;
  const dueCount = cards.filter((card) => isDueCard(card)).length;
  const newCount = cards.filter((card) => isNewCard(card)).length;
  const attempts = cards.reduce((sum, card) => sum + card.stats.attempts, 0);
  const correct = cards.reduce((sum, card) => sum + card.stats.correct, 0);
  const accuracy = attempts ? correct / attempts : 0;

  if (!source) {
    return (
      <div className="page">
        <EmptyState
          icon={<BookOpen size={30} />}
          title="找不到这篇资料"
          body="它可能已经被删除。回到资料库看看其他内容。"
          action={<Button variant="primary" onClick={() => navigate('/library')}>回到资料库</Button>}
        />
      </div>
    );
  }

  const openDistill = () => {
    setDistillSnapshot(source);
    setDistillOpen(true);
  };

  return (
    <div className="page source-detail-page">
      <header className="source-detail-head">
        <button type="button" className="back-link" onClick={() => navigate('/library')}><ArrowLeft size={15} /> 资料库</button>
        <div className="source-detail-title-row">
          <div>
            <div className="source-detail-meta">
              <span className={`source-kind kind-${source.kind}`}><FileText size={13} /> {source.kind === 'pdf' ? 'PDF' : source.kind === 'docx' ? 'Word' : source.kind === 'markdown' ? 'Markdown' : '笔记'}</span>
              <span><CalendarDays size={13} /> {fmtDateTime(source.createdAt)}</span>
              {source.folder && <span><FolderOpen size={13} /> {source.folder}</span>}
            </div>
            <h1>{source.title}</h1>
            <div className="source-tags">
              {source.tags.map((tag) => <span key={tag}>#{tag}</span>)}
            </div>
          </div>
          <div className="source-detail-actions">
            <Button variant="secondary" icon={<Edit3 size={15} />} onClick={() => setEditOpen(true)}>编辑</Button>
            <Button variant="secondary" icon={<Plus size={15} />} onClick={() => { setEditingCard(undefined); setEditorOpen(true); }}>加卡片</Button>
            <Button variant="primary" icon={<Sparkles size={16} />} onClick={openDistill}>提炼问题</Button>
          </div>
        </div>
      </header>

      <div className="source-detail-grid">
        <main className="source-content-panel">
          <div className="source-content-head">
            <span>{stripMarkdown(source.content).length} 字</span>
            <span>更新于 {fmtRelativeTime(source.updatedAt)}</span>
            <button
              type="button"
              className="text-action"
              onClick={() => {
                downloadText(source.content, `${source.title.replace(/[\\/:*?"<>|]/g, '-')}.md`, 'text/markdown;charset=utf-8');
                toast('已导出 Markdown。', 'success');
              }}
            >
              导出 .md
            </button>
          </div>
          <Markdown className="source-prose">{source.content}</Markdown>
        </main>

        <aside className="source-side">
          <section className="panel side-panel">
            <div className="side-mastery">
              <MasteryRing value={mastery} size={66} stroke={5} />
              <div>
                <p className="eyebrow">记忆强度</p>
                <strong>{Math.round(mastery)}%</strong>
                <span>{cards.length} 张卡 · {attempts} 次提取</span>
              </div>
            </div>
            <div className="side-stats">
              <div><strong>{cards.length}</strong><span>卡片</span></div>
              <div><strong>{concepts.length}</strong><span>概念</span></div>
              <div><strong>{dueCount}</strong><span>到期</span></div>
              <div><strong>{Math.round(accuracy * 100)}%</strong><span>答对率</span></div>
            </div>
            <div className="side-actions">
              <Button variant="primary" size="sm" full onClick={() => navigate(`/study?source=${source.id}`)} disabled={!cards.length}>
                学习这篇 <ArrowRight size={14} />
              </Button>
              {newCount > 0 && <p>{newCount} 张新卡会按每日上限进入队列</p>}
            </div>
          </section>

          <section className="panel side-panel">
            <div className="side-panel-head">
              <h2>概念 <span>{concepts.length}</span></h2>
              <Link to={`/graph?source=${source.id}`}>图谱 <ChevronRight size={13} /></Link>
            </div>
            {concepts.length === 0 ? (
              <p className="panel-empty">提炼问题后，概念会出现在这里。</p>
            ) : (
              <div className="concept-side-list">
                {concepts.map((concept) => {
                  const conceptCards = cards.filter((card) => card.conceptId === concept.id);
                  return (
                    <Link key={concept.id} to={`/memory?concept=${concept.id}`} className="concept-side-row">
                      <MasteryRing value={getConceptMastery(concept, state)} size={34} stroke={3} />
                      <span>
                        <strong>{concept.name}</strong>
                        <small>{conceptCards.length} 张卡{conceptCards.some((card) => isDueCard(card)) ? ' · 有到期' : ''}</small>
                      </span>
                      <ChevronRight size={14} />
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          <section className="panel side-panel">
            <div className="side-panel-head">
              <h2>卡片 <span>{cards.length}</span></h2>
              <button type="button" className="text-action" onClick={() => { setEditingCard(undefined); setEditorOpen(true); }}><Plus size={13} /> 添加</button>
            </div>
            {cards.length === 0 ? (
              <div className="side-empty">
                <p>还没有问题。</p>
                <button type="button" className="text-action" onClick={openDistill}>从这篇资料提炼 <Sparkles size={13} /></button>
              </div>
            ) : (
              <div className="card-side-list">
                {cards.slice(0, 12).map((card) => (
                  <div className="card-side-row" key={card.id}>
                    <div className="card-side-copy">
                      <span className={`type-badge type-${card.type}`}>{typeLabel(card)}</span>
                      <button type="button" onClick={() => navigate(`/study?card=${card.id}`)}>{truncate(card.prompt.replace(/\{\{c1::(.*?)\}\}/g, '____'), 78)}</button>
                      <small>{isNewCard(card) ? '未学' : `下次 ${fmtRelativeDue(card.memory.dueAt)}`} · {Math.round(getCardMastery(card))}%</small>
                    </div>
                    <div className="card-side-actions">
                      <button type="button" className="icon-btn" aria-label="编辑卡片" onClick={() => { setEditingCard(card); setEditorOpen(true); }}><Edit3 size={14} /></button>
                      <button
                        type="button"
                        className="icon-btn danger-hover"
                        aria-label="删除卡片"
                        onClick={() => {
                          if (!window.confirm('删除这张卡片及其复习记录？')) return;
                          getStore().deleteCard(card.id);
                          toast('卡片已删除。', 'info');
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
                {cards.length > 12 && <p className="panel-more">还有 {cards.length - 12} 张卡，去记忆库查看。</p>}
              </div>
            )}
          </section>

          {(backlinks.length > 0 || wikiLinks.length > 0) && (
            <section className="panel side-panel">
              <div className="side-panel-head"><h2>连接 <span>{backlinks.length}</span></h2></div>
              {backlinks.length > 0 && (
                <div className="backlink-list">
                  <p className="block-label"><Link2 size={13} /> 反向链接</p>
                  {backlinks.map((link) => <Link key={link.id} to={`/library/${link.id}`}>{link.title} <ChevronRight size={13} /></Link>)}
                </div>
              )}
              {wikiLinks.length > 0 && (
                <div className="backlink-list">
                  <p className="block-label"><Link2 size={13} /> 这篇提到</p>
                  {wikiLinks.map((title) => <span key={title} className="wiki-target">{title}</span>)}
                </div>
              )}
            </section>
          )}
        </aside>
      </div>

      {distillSnapshot && (
        <DistillDialog source={distillSnapshot} open={distillOpen} onClose={() => setDistillOpen(false)} />
      )}

      <CardEditor
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        sourceId={source.id}
        card={editingCard}
        defaultConcept={concepts[0]?.name}
      />

      <EditSourceDialog source={source} open={editOpen} onClose={() => setEditOpen(false)} />
    </div>
  );
}

function EditSourceDialog({ source, open, onClose }: { source: Source; open: boolean; onClose: () => void }) {
  const [title, setTitle] = useState(source.title);
  const [content, setContent] = useState(source.content);
  const [tags, setTags] = useState(source.tags.join(', '));

  useEffect(() => {
    if (!open) return;
    setTitle(source.title);
    setContent(source.content);
    setTags(source.tags.join(', '));
  }, [open, source]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="编辑资料"
      subtitle="修改内容不会自动重做已有卡片；你可以重新提炼并去重。"
      footer={
        <div className="modal-footer-row">
          <span className="modal-footer-meta">{content.replace(/\s/g, '').length} 字</span>
          <div className="modal-footer-actions">
            <Button variant="ghost" onClick={onClose}>取消</Button>
            <Button
              variant="primary"
              onClick={() => {
                if (!content.trim()) {
                  toast('资料内容不能为空。', 'info');
                  return;
                }
                getStore().updateSource(source.id, { title: title.trim() || source.title, content: content.trim(), tags: parseTags(tags) });
                toast('资料已更新。', 'success');
                onClose();
              }}
            >
              保存
            </Button>
          </div>
        </div>
      }
    >
      <div className="source-editor">
        <div className="field">
          <label htmlFor="edit-title">标题</label>
          <input id="edit-title" value={title} onChange={(event) => setTitle(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="edit-tags">标签</label>
          <input id="edit-tags" value={tags} onChange={(event) => setTags(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="edit-content">内容</label>
          <textarea id="edit-content" className="source-textarea" value={content} onChange={(event) => setContent(event.target.value)} rows={15} />
        </div>
      </div>
    </Modal>
  );
}
