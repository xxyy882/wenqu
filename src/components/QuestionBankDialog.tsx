import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardList,
  FileUp,
  LoaderCircle,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { Button } from './Button';
import { Modal } from './Modal';
import { getStore } from '../lib/store';
import { fileToSources } from '../lib/import';
import {
  parseBookQuestionBank,
  parseQuestionBank,
  type BookQuestionBankResult,
  type ParsedBankQuestion,
} from '../lib/questionBank';
import type { GeneratedCard } from '../lib/types';
import { parseTags } from '../lib/utils';
import { toast } from '../lib/toast';

interface QuestionBankDialogProps {
  open: boolean;
  onClose: () => void;
  onImported: (sourceId: string) => void;
}

const SAMPLE_BOOK = `第一章 宪法基本理论

1. 宪法的根本法地位主要体现在哪里？
A. 制定和修改程序更严格
B. 规定国家根本制度
C. 具有最高法律效力
D. 以上都是
2. 判断：宪法只调整公民之间的关系。
3. 简答：简述宪法的最高法律效力。

参考答案

1-2 DB
3. 宪法是国家的根本法，具有最高法律效力；一切法律、行政法规和地方性法规都不得同宪法相抵触。`;

const SAMPLE = `1. 甲知道乙要杀丙，仍向乙提供刀具。甲的行为如何认定？
A. 故意杀人罪的帮助犯
B. 故意杀人罪的教唆犯
C. 不构成犯罪
D. 故意伤害罪的帮助犯
答案：A
解析：甲明知乙的杀人故意，仍提供帮助，具有帮助故意，成立故意杀人罪的帮助犯。
考点：共同犯罪

2. 判断：法律规则与法律原则在适用上完全相同。
答案：错误
解析：法律原则的适用条件更严格，且可以权衡。`;

function typeLabel(type: ParsedBankQuestion['type']): string {
  if (type === 'choice') return '选择题';
  if (type === 'cloze') return '填空';
  if (type === 'explain') return '解释';
  return '简答/回忆';
}

function statusLabel(status: ParsedBankQuestion['status']): string {
  if (status === 'ready') return '可导入';
  if (status === 'warning') return '需修正';
  return '暂不支持';
}

export function QuestionBankDialog({ open, onClose, onImported }: QuestionBankDialogProps) {
  const [mode, setMode] = useState<'bank' | 'book'>('bank');
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState('题库');
  const [text, setText] = useState('');
  const [questions, setQuestions] = useState<ParsedBankQuestion[]>([]);
  const [book, setBook] = useState<BookQuestionBankResult | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [parsed, setParsed] = useState(false);
  const [fileName, setFileName] = useState('');
  const [reading, setReading] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setMode('bank');
    setTitle('');
    setTags('题库');
    setText('');
    setQuestions([]);
    setBook(null);
    setSelected(new Set());
    setParsed(false);
    setFileName('');
    setReading(false);
    setImporting(false);
  }, [open]);

  const readyQuestions = questions.filter((question) => question.status === 'ready');
  const selectedQuestions = readyQuestions.filter((question) => selected.has(question.id));
  const allSelected = readyQuestions.length > 0 && selectedQuestions.length === readyQuestions.length;

  function applyParse(content: string, nextTitle = title) {
    const parsedOptions = {
      tags: parseTags(tags),
      defaultConcept: nextTitle.trim() || '未分类',
    };
    const result = mode === 'book'
      ? parseBookQuestionBank(content, parsedOptions)
      : parseQuestionBank(content, parsedOptions);
    setQuestions(result.questions);
    setBook(mode === 'book' ? (result as BookQuestionBankResult) : null);
    setSelected(new Set(result.questions.filter((question) => question.status === 'ready').map((question) => question.id)));
    setParsed(true);
    if (!result.questions.length) {
      toast(
        mode === 'book'
          ? '没有识别到书籍结构。确认有“参考答案/答案与解析”区，且每道题有题号。'
          : '没有识别到题目。检查一下格式：题干、A/B/C/D、答案：X。',
        'info',
      );
    } else {
      toast(
        mode === 'book'
          ? `识别到 ${(result as BookQuestionBankResult).chapters.length} 章、${result.questions.length} 道题，答案匹配 ${result.ready} 道。`
          : `识别到 ${result.questions.length} 道题，${result.ready} 道可以直接导入。`,
        result.ready ? 'success' : 'info',
      );
    }
  }

  function runParse() {
    if (text.trim().length < 10) {
      toast('先把题目粘贴进来，或选择一个文件。', 'info');
      return;
    }
    applyParse(text);
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setReading(true);
    setFileName(file.name);
    try {
      const sources = await fileToSources(file);
      const content = sources.map((source) => source.content).join('\n\n');
      const nextTitle = title.trim() || file.name.replace(/\.[^.]+$/u, '');
      setTitle(nextTitle);
      setText(content);
      applyParse(content, nextTitle);
    } catch (error) {
      toast(error instanceof Error ? error.message : '文件读取失败。', 'error');
    } finally {
      setReading(false);
    }
  }

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(readyQuestions.map((question) => question.id)));
  }

  function importSelected() {
    if (!selectedQuestions.length) {
      toast('至少选择一道可导入的题。', 'info');
      return;
    }
    const baseTags = [...new Set([...parseTags(tags), '题库'])];
    const sourceTitle = title.trim() || (fileName ? fileName.replace(/\.[^.]+$/u, '') : '导入题库');
    const cards: GeneratedCard[] = selectedQuestions.map((question) => ({
      type: question.type,
      concept: question.concept,
      prompt: question.prompt,
      answer: question.answer,
      explanation: question.explanation,
      options: question.options,
      correctIndex: question.correctIndex,
      tags: question.tags,
      origin: 'manual',
    }));

    setImporting(true);
    try {
      const source = getStore().addSource({
        title: sourceTitle,
        content: text.trim(),
        kind: 'import',
        tags: baseTags,
      });
      const result = getStore().addGeneratedCards(source.id, cards);
      if (!result.added) {
        getStore().deleteSource(source.id);
        toast('没有新增题目：可能题目重复，或内容不足以成为卡片。', 'error');
        return;
      }
      toast(`已导入 ${result.added} 道题${result.skipped ? `，跳过 ${result.skipped} 道重复/无效题` : ''}。`, 'success');
      onClose();
      onImported(source.id);
    } catch (error) {
      toast(error instanceof Error ? error.message : '导入失败。', 'error');
    } finally {
      setImporting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="导入题库"
      subtitle="原题、选项、答案和解析原样入库。当前先支持单选、判断、填空和简答。"
      footer={
        <div className="modal-footer-row">
          <span className="modal-footer-meta">
            {parsed ? `可导入 ${readyQuestions.length} 道 · 已选 ${selectedQuestions.length} 道` : '先识别，再导入'}
          </span>
          <div className="modal-footer-actions">
            <Button variant="ghost" onClick={onClose}>取消</Button>
            <Button
              variant="primary"
              icon={importing ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}
              onClick={importSelected}
              disabled={!selectedQuestions.length || importing}
            >
              导入选中题目
            </Button>
          </div>
        </div>
      }
    >
      <div className="bank-dialog">
        <div className="segmented bank-mode">
          <button
            type="button"
            className={mode === 'bank' ? 'active' : ''}
            onClick={() => { setMode('bank'); setParsed(false); setBook(null); setQuestions([]); setSelected(new Set()); }}
          >
            粘贴题库
          </button>
          <button
            type="button"
            className={mode === 'book' ? 'active' : ''}
            onClick={() => { setMode('book'); setParsed(false); setBook(null); setQuestions([]); setSelected(new Set()); }}
          >
            整本书
          </button>
        </div>

        <div className="bank-toolbar">
          <div className="field">
            <label htmlFor="bank-title">题库名称</label>
            <input id="bank-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="例如：宪法学·第一章题库" />
          </div>
          <div className="field">
            <label htmlFor="bank-tags">标签 <small>用逗号分隔</small></label>
            <input id="bank-tags" value={tags} onChange={(event) => setTags(event.target.value)} placeholder="题库, 宪法, 第一章" />
          </div>
        </div>

        <div className="bank-input-actions">
          <Button variant="secondary" size="sm" icon={<FileUp size={14} />} onClick={() => fileRef.current?.click()} loading={reading}>
            选择文件
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".md,.markdown,.txt,.pdf,.docx"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              void handleFile(file);
            }}
          />
          <button type="button" className="text-action" onClick={() => { setText(mode === 'book' ? SAMPLE_BOOK : SAMPLE); setParsed(false); setBook(null); }}>
            <Sparkles size={13} /> 填入示例
          </button>
          <span className="bank-file-name">{fileName || '支持 Markdown / TXT / PDF / Word'}</span>
        </div>

        <textarea
          className="source-textarea bank-textarea"
          value={text}
          onChange={(event) => { setText(event.target.value); setParsed(false); setBook(null); }}
          rows={12}
          placeholder={mode === 'book'
            ? '第一章 ……\n\n1. 题干……\nA. 选项一\nB. 选项二\nC. 选项三\nD. 选项四\n\n参考答案\n1-5 CDABA\n\n（或每题后直接跟答案：）\n1.【答案】C\n【解析】……'
            : '1. 题干……\nA. 选项一\nB. 选项二\nC. 选项三\nD. 选项四\n答案：B\n解析：……\n考点：……'}
        />

        <div className="bank-actions">
          <Button variant="secondary" size="sm" icon={<RefreshCw size={14} />} onClick={runParse} disabled={!text.trim()}>
            识别题目
          </Button>
          <details className="bank-format-help">
            <summary>格式说明</summary>
            <p>
              {mode === 'book'
                ? '整本书会先找「参考答案 / 答案与解析」区，再按题号把答案匹配回题目。支持 1-5 CDABA、1.C 2.A 和“1.【答案】C【解析】……”三种答案键。答案区最好独立成段；扫描版需要 OCR。'
                : '每道题以「1.」「1、」「（1）」或「题目：」开头；选项用 A. B. C. D.；答案和解析各占一行。PDF 会先提取文字，扫描版需要 OCR。'}
            </p>
          </details>
        </div>

        {parsed && (
          <div className="bank-results">
            {book && (
              <div className="bank-book-summary">
                <div className="bank-book-head">
                  <strong>书籍结构</strong>
                  <span className={book.answerSection ? 'ok-text' : 'warn-text'}>
                    {book.answerSection
                      ? `${book.answerMode === 'per-chapter' ? '分章答案区' : '全书答案区'} · 匹配 ${book.matched} 道`
                      : '题后答案解析'}
                  </span>
                </div>
                <div className="bank-chapter-list">
                  {book.chapters.map((chapter) => (
                    <div className="bank-chapter" key={chapter.title}>
                      <span>{chapter.title}</span>
                      <small>
                        {chapter.questions} 题 · 匹配 {chapter.matched}{chapter.missing ? ` · 缺 ${chapter.missing}` : ''}
                        {chapter.sequenceIssues.length ? ` · ${chapter.sequenceIssues.length} 个题号提醒` : ''}
                      </small>
                    </div>
                  ))}
                </div>
                {book.bookWarnings.length > 0 && (
                  <p className="bank-book-warning"><AlertTriangle size={13} /> {book.bookWarnings.slice(0, 2).join(' ')}</p>
                )}
              </div>
            )}

            <div className="bank-summary">
              <span><strong>{questions.length}</strong> 道识别</span>
              <span className="ok-text"><strong>{readyQuestions.length}</strong> 道可导入</span>
              {questions.some((question) => question.status === 'warning') && (
                <span className="warn-text"><AlertTriangle size={13} /> {questions.filter((question) => question.status === 'warning').length} 道需修正</span>
              )}
              {questions.some((question) => question.status === 'unsupported') && (
                <span className="warn-text"><XCircle size={13} /> {questions.filter((question) => question.status === 'unsupported').length} 道暂不支持</span>
              )}
              {readyQuestions.length > 0 && (
                <button type="button" className="text-action" onClick={toggleAll}>{allSelected ? '取消全选' : '全选可导入'}</button>
              )}
            </div>

            {questions.length === 0 ? (
              <div className="bank-empty">
                <ClipboardList size={24} />
                <p>没有识别到题目。检查题号、选项字母和「答案：」格式。</p>
              </div>
            ) : (
              <div className="bank-list">
                {questions.map((question) => {
                  const disabled = question.status !== 'ready';
                  return (
                    <label className={`bank-row${disabled ? ' disabled' : ''}`} key={question.id}>
                      <input
                        type="checkbox"
                        checked={selected.has(question.id)}
                        disabled={disabled}
                        onChange={() => toggle(question.id)}
                      />
                      <div className="bank-row-main">
                        <div className="bank-row-head">
                          <span className={`bank-type type-${question.type}`}>{typeLabel(question.type)}</span>
                          {question.section && <span className="bank-section">{question.section}</span>}
                          <span className="bank-concept">{question.concept}</span>
                          <span className={`bank-status ${question.status}`}>{statusLabel(question.status)}</span>
                        </div>
                        <p className="bank-prompt">{question.prompt}</p>
                        {question.options && (
                          <div className="bank-options">
                            {question.options.map((option, index) => (
                              <span key={`${question.id}-${index}`} className={index === question.correctIndex ? 'correct' : ''}>
                                <b>{String.fromCharCode(65 + index)}.</b> {option}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="bank-answer"><b>答案</b> {question.answer || '未识别'}</div>
                        {question.explanation && <p className="bank-explanation">{question.explanation}</p>}
                        {question.issue && <p className="bank-issue"><AlertTriangle size={13} /> {question.issue}</p>}
                        {question.section && <p className="bank-section-note">来源：{question.section}</p>}
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
