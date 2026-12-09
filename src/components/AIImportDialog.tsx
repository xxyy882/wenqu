import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  FileText,
  LoaderCircle,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Button } from './Button';
import { Modal } from './Modal';
import { getStore, useAppStore } from '../lib/store';
import { fileToSources, pickFiles } from '../lib/import';
import { ingestContentWithAI, isAIConfigured, type AIIngestResult } from '../lib/ai';
import type { GeneratedCard } from '../lib/types';
import { parseTags, truncate } from '../lib/utils';
import { toast } from '../lib/toast';

interface AIImportDialogProps {
  open: boolean;
  onClose: () => void;
  onImported?: (sourceId: string) => void;
}

function cardKey(card: GeneratedCard): string {
  return `${card.type}:${card.prompt}`;
}

function typeLabel(type: GeneratedCard['type']): string {
  if (type === 'cloze') return '填空';
  if (type === 'choice') return '选择';
  if (type === 'explain') return '解释';
  return '回忆';
}

export function AIImportDialog({ open, onClose, onImported }: AIImportDialogProps) {
  const state = useAppStore();
  const [sourceKind, setSourceKind] = useState<'file' | 'paste'>('file');
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState('AI整理');
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [reading, setReading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [progress, setProgress] = useState('');
  const [result, setResult] = useState<AIIngestResult | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const configured = isAIConfigured(state.settings.ai);
  const selectedCards = useMemo(
    () => result?.cards.filter((card) => selected.has(cardKey(card))) ?? [],
    [result, selected],
  );

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      return;
    }
    setSourceKind('file');
    setTitle('');
    setTags('AI整理');
    setText('');
    setFileName('');
    setReading(false);
    setAnalyzing(false);
    setProgress('');
    setResult(null);
    setSelected(new Set());
    setError('');
    setExpanded(null);
  }, [open]);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function chooseFile() {
    setReading(true);
    setError('');
    try {
      const files = await pickFiles();
      const file = files[0];
      if (!file) return;
      const sources = await fileToSources(file);
      const content = sources.map((source) => source.content).join('\n\n');
      if (!content.trim()) throw new Error('这个文件没有可读取的文字；扫描版 PDF 需要先 OCR。');
      setText(content);
      setTitle((current) => current.trim() || sources[0]?.title || file.name.replace(/\.[^.]+$/u, ''));
      setFileName(file.name);
      setSourceKind('file');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '读取文件失败。');
    } finally {
      setReading(false);
    }
  }

  async function analyze() {
    if (!configured) {
      setError('请先在「设置 → AI 导师」接入模型。所有上传现在都强制走 AI，没有本地整理回退。');
      return;
    }
    if (!text.trim()) {
      setError('先上传文件或粘贴资料/题库。');
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setAnalyzing(true);
    setError('');
    setProgress('准备拆分章节…');
    setResult(null);
    setSelected(new Set());
    try {
      const next = await ingestContentWithAI(
        state.settings.ai,
        { title: title.trim() || fileName || '未命名资料', text, tags: parseTags(tags) },
        controller.signal,
        (current, total, label) => setProgress(`第 ${current}/${total} 段：${label}`),
      );
      setResult(next);
      setTitle(next.title || title);
      setTags([...new Set([...parseTags(tags), ...next.tags])].join(', '));
      setSelected(new Set(next.cards.map(cardKey)));
      setExpanded(next.cards[0] ? cardKey(next.cards[0]) : null);
    } catch (caught) {
      if (controller.signal.aborted) return;
      setError(caught instanceof Error ? caught.message : 'AI 整理失败。');
    } finally {
      if (!controller.signal.aborted) setAnalyzing(false);
    }
  }

  function toggle(key: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function importCards() {
    if (!result || !selectedCards.length) {
      toast('至少选择一张卡片。', 'info');
      return;
    }
    const source = getStore().addSource({
      title: result.title || title || fileName || 'AI 导入资料',
      content: text.trim(),
      kind: 'import',
      tags: [...new Set([...parseTags(tags), ...result.tags])],
    });
    const added = getStore().addGeneratedCards(source.id, selectedCards);
    if (!added.added) {
      getStore().deleteSource(source.id);
      toast('没有新增卡片：题目可能重复或未通过质量检查。', 'error');
      return;
    }
    toast(
      `已导入 ${added.added} 张卡${added.skipped ? `，跳过 ${added.skipped} 张` : ''}。`,
      'success',
    );
    onClose();
    onImported?.(source.id);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="AI 整理并生成卡片"
      subtitle="所有上传强制走模型；生成后先确认，再进入记忆库"
      footer={
        <div className="modal-footer-row">
          <span className="modal-footer-meta">
            {result ? `${result.mode === 'question_bank' ? '题库' : '资料'} · 已选 ${selectedCards.length} / ${result.cards.length} 张` : '上传 → AI 整理 → 预览 → 入库'}
          </span>
          <div className="modal-footer-actions">
            <Button variant="ghost" onClick={onClose}>取消</Button>
            {!result ? (
              <Button
                variant="primary"
                icon={analyzing ? <LoaderCircle size={16} className="spin" /> : <Sparkles size={16} />}
                onClick={() => void analyze()}
                disabled={analyzing || reading || !text.trim()}
              >
                {analyzing ? (progress || 'AI 正在整理…') : '开始 AI 整理'}
              </Button>
            ) : (
              <Button variant="primary" icon={<Check size={16} />} onClick={importCards} disabled={!selectedCards.length}>
                入库并生成记忆
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="ai-import">
        {!configured && (
          <div className="ai-import-warning">
            <AlertTriangle size={15} />
            <span>还没有接入模型。先去「设置 → AI 导师」配置；现在没有本地整理回退。</span>
          </div>
        )}

        {!result ? (
          <>
            <div className="ai-import-tabs">
              <button type="button" className={sourceKind === 'file' ? 'active' : ''} onClick={() => setSourceKind('file')}>
                <Upload size={14} /> 上传文件
              </button>
              <button type="button" className={sourceKind === 'paste' ? 'active' : ''} onClick={() => setSourceKind('paste')}>
                <FileText size={14} /> 粘贴资料/题库
              </button>
            </div>

            {sourceKind === 'file' ? (
              <button type="button" className="ai-import-drop" onClick={() => void chooseFile()} disabled={reading}>
                <Upload size={22} />
                <strong>{reading ? '正在读取文件…' : fileName || '选择 PDF / Word / Markdown / TXT'}</strong>
                <span>PDF 只提取文字；扫描版和图片需要先 OCR</span>
              </button>
            ) : (
              <textarea
                className="ai-import-textarea"
                value={text}
                onChange={(event) => setText(event.target.value)}
                rows={10}
                placeholder="粘贴资料、讲义或题库。AI 会自动判断是资料还是题库。"
              />
            )}

            <div className="ai-import-meta-grid">
              <label className="field">
                <span>资料标题</span>
                <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="例如：刑法总论第三章" />
              </label>
              <label className="field">
                <span>标签</span>
                <input value={tags} onChange={(event) => setTags(event.target.value)} placeholder="考研, 刑法" />
              </label>
            </div>

            {fileName && sourceKind === 'file' && (
              <p className="ai-import-file-meta">{fileName} · {text.length.toLocaleString()} 字符</p>
            )}
            {error && <p className="ai-import-error"><AlertTriangle size={13} /> {error}</p>}
          </>
        ) : (
          <>
            <div className="ai-import-result-head">
              <div>
                <p className="eyebrow"><Sparkles size={14} /> AI 整理结果</p>
                <h3>{result.title}</h3>
                <p>{result.mode === 'question_bank' ? '识别为题库：原题优先，答案/选项已结构化。' : '识别为资料：概念、摘要和卡片已生成。'}</p>
              </div>
              <button type="button" className="text-action" onClick={() => { setResult(null); setSelected(new Set()); }}>
                重新整理
              </button>
            </div>

            {result.summary && <p className="ai-import-summary">{result.summary}</p>}
            {result.warnings.length > 0 && (
              <div className="ai-import-warning">
                <AlertTriangle size={15} />
                <span>{result.warnings.slice(0, 3).join('；')}{result.warnings.length > 3 ? `；另有 ${result.warnings.length - 3} 条` : ''}</span>
              </div>
            )}
            {result.concepts.length > 0 && (
              <div className="ai-import-concepts">
                {result.concepts.slice(0, 12).map((concept) => (
                  <span key={concept.name} title={concept.summary}>{concept.name}</span>
                ))}
              </div>
            )}

            <div className="ai-import-actions">
              <button
                type="button"
                className="text-action"
                onClick={() => setSelected(selectedCards.length === result.cards.length ? new Set() : new Set(result.cards.map(cardKey)))}
              >
                {selectedCards.length === result.cards.length ? '取消全选' : '全选'}
              </button>
              <span>{result.cards.length} 张卡 · 已选 {selectedCards.length} 张</span>
            </div>

            <div className="ai-import-cards">
              {result.cards.map((card) => {
                const key = cardKey(card);
                const isOpen = expanded === key;
                return (
                  <article className={selected.has(key) ? 'ai-import-card selected' : 'ai-import-card'} key={key}>
                    <div className="ai-import-card-head">
                      <label className="check-row">
                        <input type="checkbox" checked={selected.has(key)} onChange={() => toggle(key)} />
                        <span className="type-badge">{typeLabel(card.type)}</span>
                      </label>
                      <span className="ai-import-concept">{card.concept}</span>
                      <button type="button" className="text-action" onClick={() => setExpanded(isOpen ? null : key)}>
                        {isOpen ? '收起' : '看答案'}
                      </button>
                    </div>
                    <p className="ai-import-prompt">{isOpen ? card.prompt : truncate(card.prompt, 130)}</p>
                    {isOpen && (
                      <div className="ai-import-answer">
                        {card.type === 'choice' && card.options && (
                          <ol>
                            {card.options.map((option, index) => (
                              <li key={option} className={index === card.correctIndex ? 'correct' : ''}>{option}</li>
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

            {error && <p className="ai-import-error"><AlertTriangle size={13} /> {error}</p>}
          </>
        )}
      </div>
    </Modal>
  );
}
