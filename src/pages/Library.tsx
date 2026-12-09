import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  FileText,
  FolderOpen,
  LibraryBig,
  ListChecks,
  LoaderCircle,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { Button } from '../components/Button';
import { DistillDialog } from '../components/DistillDialog';
import { EmptyState } from '../components/EmptyState';
import { MasteryRing } from '../components/MasteryRing';
import { Modal } from '../components/Modal';
import { NewSourceDialog } from '../components/NewSourceDialog';
import { QuestionBankDialog } from '../components/QuestionBankDialog';
import { AIImportDialog } from '../components/AIImportDialog';
import { getStore, useAppStore } from '../lib/store';
import {
  getCardMastery,
  getSourceCards,
  getSourceConcepts,
  isDueCard,
  isNewCard,
} from '../lib/selectors';
import { importFiles, pickFiles, pickFolder, type ImportProgress } from '../lib/import';
import type { Source, SourceKind } from '../lib/types';
import { cn, fmtRelativeTime, stripMarkdown, truncate } from '../lib/utils';
import { toast } from '../lib/toast';

function kindLabel(kind: SourceKind): string {
  if (kind === 'pdf') return 'PDF';
  if (kind === 'docx') return 'Word';
  if (kind === 'markdown') return 'Markdown';
  if (kind === 'text') return '文本';
  if (kind === 'import') return '导入';
  return '笔记';
}

function sourceMastery(source: Source, state: ReturnType<typeof useAppStore>): number {
  const cards = getSourceCards(state, source.id).filter((card) => !card.suspended);
  if (!cards.length) return 0;
  return cards.reduce((sum, card) => sum + getCardMastery(card), 0) / cards.length;
}

export function LibraryPage() {
  const state = useAppStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [newOpen, setNewOpen] = useState(false);
  const [bankOpen, setBankOpen] = useState(false);
  const [aiImportOpen, setAiImportOpen] = useState(false);
  const [distillSource, setDistillSource] = useState<Source | null>(null);
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState<'recent' | 'due' | 'cards'>('recent');
  const [importing, setImporting] = useState<ImportProgress | null>(null);
  const [importResult, setImportResult] = useState<{ created: Source[]; errors: string[] } | null>(null);
  const handledParam = useRef('');

  const topTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const source of state.sources) {
      for (const sourceTag of source.tags) counts.set(sourceTag, (counts.get(sourceTag) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  }, [state.sources]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = state.sources.filter((source) => {
      if (tag && !source.tags.includes(tag)) return false;
      if (!q) return true;
      return `${source.title} ${source.content} ${source.tags.join(' ')}`.toLowerCase().includes(q);
    });
    return [...list].sort((a, b) => {
      if (sort === 'due') {
        const dueA = getSourceCards(state, a.id).filter((card) => isDueCard(card)).length;
        const dueB = getSourceCards(state, b.id).filter((card) => isDueCard(card)).length;
        return dueB - dueA;
      }
      if (sort === 'cards') return getSourceCards(state, b.id).length - getSourceCards(state, a.id).length;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [state, query, tag, sort]);

  useEffect(() => {
    const param = searchParams.get('new') ? 'new' : searchParams.get('import') ? 'import' : '';
    if (!param || handledParam.current === param) return;
    handledParam.current = param;
    setSearchParams({}, { replace: true });
    if (param === 'new') setNewOpen(true);
    if (param === 'import') setAiImportOpen(true);
    // handleImport is stable enough for this one-shot URL action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, setSearchParams]);

  async function handleImport(mode: 'files' | 'folder') {
    if (importing) return;
    const files = mode === 'folder' ? await pickFolder() : await pickFiles();
    if (!files.length) return;
    setImporting({ current: 0, total: files.length, label: '准备导入…' });
    try {
      const result = await importFiles(files, {
        folderMode: mode === 'folder',
        onProgress: (progress) => setImporting(progress),
      });
      const created = result.sources.length ? getStore().addSources(result.sources) : [];
      setImporting(null);
      if (!created.length) {
        toast(result.errors[0] ?? '没有导入可读的资料。', 'error');
        return;
      }
      setImportResult({ created, errors: result.errors });
      toast(`导入了 ${created.length} 篇资料。去提炼问题吧。`, 'success');
    } catch (error) {
      setImporting(null);
      toast(error instanceof Error ? error.message : '导入失败。', 'error');
    }
  }

  return (
    <div className="page library-page">
      <header className="page-head">
        <div>
          <p className="eyebrow"><LibraryBig size={14} /> 你的资料库</p>
          <h1>把源头活水放进来。</h1>
          <p className="page-sub">笔记、书摘、PDF、Obsidian 文件夹。先收进来，再提炼成能训练记忆的问题。</p>
        </div>
        <div className="head-actions library-actions">
          <Button variant="ghost" icon={<Sparkles size={16} />} onClick={() => setAiImportOpen(true)}>AI 整理文件</Button>
          <Button variant="secondary" icon={<ListChecks size={16} />} onClick={() => setAiImportOpen(true)}>AI 整理题库</Button>
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => setNewOpen(true)}>新建资料</Button>
        </div>
      </header>

      <div className="library-summary">
        <span><strong>{state.sources.length}</strong> 篇资料</span>
        <i />
        <span><strong>{state.concepts.length}</strong> 个概念</span>
        <i />
        <span><strong>{state.cards.length}</strong> 张卡</span>
        <i />
        <span><strong>{state.cards.filter((card) => isDueCard(card)).length}</strong> 张到期</span>
        <span className="library-summary-hint"><FolderOpen size={13} /> 支持 .md / .txt / .pdf / .docx</span>
      </div>

      <div className="library-toolbar">
        <label className="search-box">
          <Search size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索资料标题、正文或标签…" />
        </label>
        <select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} aria-label="排序">
          <option value="recent">最近更新</option>
          <option value="due">待复习优先</option>
          <option value="cards">卡片最多</option>
        </select>
      </div>

      {topTags.length > 0 && (
        <div className="tag-row">
          <button type="button" className={cn('tag-chip', !tag && 'active')} onClick={() => setTag('')}>全部</button>
          {topTags.map(([name, count]) => (
            <button type="button" key={name} className={cn('tag-chip', tag === name && 'active')} onClick={() => setTag(tag === name ? '' : name)}>
              {name}<small>{count}</small>
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          icon={<BookOpen size={32} />}
          title={state.sources.length ? '没有匹配的资料' : '资料库还是空的'}
          body={state.sources.length ? '换一个关键词，或清空标签筛选。' : '把你正在学的内容放进来。问渠会从标题、定义和关键术语中提炼问题。'}
          action={
            <div className="empty-actions">
              <Button variant="primary" icon={<Plus size={16} />} onClick={() => setNewOpen(true)}>新建资料</Button>
              <Button variant="secondary" icon={<Sparkles size={16} />} onClick={() => setAiImportOpen(true)}>AI 整理资料/题库</Button>
            </div>
          }
        />
      ) : (
        <div className="source-grid">
          {filtered.map((source) => {
            const cards = getSourceCards(state, source.id);
            const concepts = getSourceConcepts(state, source.id);
            const due = cards.filter((card) => isDueCard(card)).length;
            const fresh = cards.filter((card) => isNewCard(card)).length;
            const mastery = sourceMastery(source, state);
            return (
              <article
                key={source.id}
                className="source-card"
                tabIndex={0}
                role="link"
                onClick={() => navigate(`/library/${source.id}`)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    navigate(`/library/${source.id}`);
                  }
                }}
              >
                <div className="source-card-top">
                  <span className={`source-kind kind-${source.kind}`}><FileText size={14} /> {kindLabel(source.kind)}</span>
                  <span className="source-updated">{fmtRelativeTime(source.updatedAt)}</span>
                </div>
                <h2>{source.title}</h2>
                <p className="source-excerpt">{truncate(stripMarkdown(source.content), 104)}</p>
                <div className="source-tags">
                  {source.tags.slice(0, 3).map((item) => <span key={item}>#{item}</span>)}
                  {source.tags.length > 3 && <span>+{source.tags.length - 3}</span>}
                </div>
                <div className="source-card-foot">
                  <div className="source-metrics">
                    <span><strong>{cards.length}</strong> 张卡</span>
                    <span><strong>{concepts.length}</strong> 概念</span>
                    {cards.length === 0
                      ? <span className="muted">尚未提炼</span>
                      : due > 0
                        ? <span className="due-text"><strong>{due}</strong> 到期</span>
                        : fresh > 0
                          ? <span>{fresh} 张新卡</span>
                          : <span className="ok-text">已排程</span>}
                  </div>
                  <div className="source-actions">
                    <button
                      type="button"
                      className="mini-action"
                      onClick={(event) => { event.stopPropagation(); setDistillSource(source); }}
                    >
                      <Sparkles size={13} /> 提炼
                    </button>
                    <button
                      type="button"
                      className="icon-btn danger-hover"
                      aria-label={`删除${source.title}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (!window.confirm(`删除《${source.title}》以及它的 ${cards.length} 张卡片和复习记录？`)) return;
                        getStore().deleteSource(source.id);
                        toast('资料已删除。', 'info');
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
                <div className="source-mastery">
                  <MasteryRing value={mastery} size={36} stroke={3} />
                  <span>记忆强度</span>
                </div>
              </article>
            );
          })}

          <button type="button" className="source-card add-source-card" onClick={() => setNewOpen(true)}>
            <span className="add-source-icon"><Plus size={22} /></span>
            <strong>再放进一份资料</strong>
            <small>手写、粘贴，或从文件导入</small>
          </button>
        </div>
      )}

      <NewSourceDialog
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onSaved={(id, distill) => navigate(`/library/${id}${distill ? '?distill=1' : ''}`)}
      />

      <QuestionBankDialog
        open={bankOpen}
        onClose={() => setBankOpen(false)}
        onImported={(id) => navigate(`/library/${id}`)}
      />

      <AIImportDialog
        open={aiImportOpen}
        onClose={() => setAiImportOpen(false)}
        onImported={(id) => navigate(`/library/${id}`)}
      />

      {distillSource && (
        <DistillDialog source={distillSource} open={Boolean(distillSource)} onClose={() => setDistillSource(null)} />
      )}

      <Modal
        open={Boolean(importing)}
        onClose={() => undefined}
        closeOnBackdrop={false}
        size="sm"
        title="正在导入"
        subtitle={importing ? `${importing.current} / ${importing.total}` : ''}
      >
        {importing && (
          <div className="import-progress">
            <div className="import-progress-icon"><LoaderCircle size={22} className="spin" /></div>
            <strong>{importing.label}</strong>
            <div className="progress-track"><i style={{ width: `${(importing.current / Math.max(1, importing.total)) * 100}%` }} /></div>
            <p>PDF 会按页拆成多个部分；Obsidian 文件夹会按路径生成标签。请稍等。</p>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(importResult)}
        onClose={() => setImportResult(null)}
        size="md"
        title="导入完成"
        subtitle={importResult ? `新增 ${importResult.created.length} 篇资料` : ''}
        footer={
          <div className="modal-footer-row">
            <span className="modal-footer-meta">{importResult?.errors.length ? `${importResult.errors.length} 个文件失败` : '全部读取成功'}</span>
            <div className="modal-footer-actions">
              <Button variant="ghost" onClick={() => setImportResult(null)}>留在这里</Button>
              {importResult?.created[0] && (
                <Button
                  variant="primary"
                  icon={<Sparkles size={16} />}
                  onClick={() => {
                    const first = importResult.created[0];
                    setImportResult(null);
                    navigate(`/library/${first.id}?distill=1`);
                  }}
                >
                  去提炼第一篇
                </Button>
              )}
            </div>
          </div>
        }
      >
        <div className="import-result">
          {importResult?.created.slice(0, 8).map((source) => (
            <Link to={`/library/${source.id}`} key={source.id} onClick={() => setImportResult(null)}>
              <span><FileText size={15} /> {source.title}</span>
              <small>{source.tags.slice(0, 2).join(' · ')}</small>
              <ChevronRight size={14} />
            </Link>
          ))}
          {importResult && importResult.created.length > 8 && <p className="muted">还有 {importResult.created.length - 8} 篇，在资料库里查看。</p>}
          {importResult?.errors.length ? (
            <details className="import-errors">
              <summary>查看失败原因</summary>
              {importResult.errors.map((error) => <p key={error}>{error}</p>)}
            </details>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
