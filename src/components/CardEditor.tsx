import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { Button } from './Button';
import { Modal } from './Modal';
import { getStore, useAppStore } from '../lib/store';
import type { Card, QuestionType } from '../lib/types';
import { cn } from '../lib/utils';
import { toast } from '../lib/toast';

interface CardEditorProps {
  open: boolean;
  onClose: () => void;
  sourceId: string;
  card?: Card;
  defaultConcept?: string;
}

const TYPES: Array<{ value: QuestionType; label: string; hint: string }> = [
  { value: 'recall', label: '自由回忆', hint: '问一个问题，不看资料作答' },
  { value: 'cloze', label: '填空', hint: '用 {{c1::答案}} 标记空格' },
  { value: 'choice', label: '选择', hint: '四选一，适合辨别相近概念' },
  { value: 'explain', label: '解释', hint: '用自己的话解释或举例' },
];

export function CardEditor({ open, onClose, sourceId, card, defaultConcept }: CardEditorProps) {
  const state = useAppStore();
  const [type, setType] = useState<QuestionType>('recall');
  const [conceptName, setConceptName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [answer, setAnswer] = useState('');
  const [explanation, setExplanation] = useState('');
  const [sourceQuote, setSourceQuote] = useState('');
  const [tags, setTags] = useState('');
  const [options, setOptions] = useState(['', '', '', '']);
  const [correctIndex, setCorrectIndex] = useState(0);

  useEffect(() => {
    if (!open) return;
    setType(card?.type ?? 'recall');
    setConceptName(
      card
        ? state.concepts.find((concept) => concept.id === card.conceptId)?.name ?? defaultConcept ?? ''
        : defaultConcept ?? '',
    );
    setPrompt(card?.prompt ?? '');
    setAnswer(card?.answer ?? '');
    setExplanation(card?.explanation ?? '');
    setSourceQuote(card?.sourceQuote ?? '');
    setTags(card?.tags.join(', ') ?? '');
    setOptions(card?.options?.length ? [...card.options, '', '', '', ''].slice(0, 4) : ['', '', '', '']);
    setCorrectIndex(card?.correctIndex ?? 0);
  }, [open, card, defaultConcept, state.concepts]);

  const save = () => {
    if (!prompt.trim() || !answer.trim()) {
      toast('问题和答案都需要填写。', 'info');
      return;
    }
    if (!conceptName.trim()) {
      toast('给这道题一个概念名，记忆库才能聚合它。', 'info');
      return;
    }
    const cleanOptions = options.map((option) => option.trim()).filter(Boolean);
    if (type === 'choice' && cleanOptions.length < 2) {
      toast('选择题至少需要两个选项。', 'info');
      return;
    }
    const payload = {
      sourceId,
      conceptName: conceptName.trim(),
      type,
      prompt: prompt.trim(),
      answer: answer.trim(),
      explanation: explanation.trim(),
      options: type === 'choice' ? cleanOptions : undefined,
      correctIndex: type === 'choice' ? Math.min(correctIndex, cleanOptions.length - 1) : undefined,
      sourceQuote: sourceQuote.trim(),
      tags: tags.split(/[,，;；]/).map((tag) => tag.trim().replace(/^#/, '')).filter(Boolean),
    };
    if (card) {
      getStore().updateCard(card.id, {
        type: payload.type,
        prompt: payload.prompt,
        answer: payload.answer,
        explanation: payload.explanation,
        options: payload.options,
        correctIndex: payload.correctIndex,
        sourceQuote: payload.sourceQuote,
        tags: payload.tags,
        conceptName: payload.conceptName,
      });
      toast('卡片已更新。', 'success');
    } else {
      getStore().addCard(payload);
      toast('卡片已加入记忆库。', 'success');
    }
    onClose();
  };

  const sourceConcepts = state.concepts.filter((concept) => concept.sourceId === sourceId);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={card ? '编辑卡片' : '手动添加卡片'}
      subtitle="一张卡只考一个点。问题越具体，复习越有效。"
      footer={
        <div className="modal-footer-row">
          <span className="modal-footer-meta">保存后立即进入复习队列</span>
          <div className="modal-footer-actions">
            <Button variant="ghost" onClick={onClose}>取消</Button>
            <Button variant="primary" icon={<Check size={16} />} onClick={save}>{card ? '保存修改' : '加入记忆库'}</Button>
          </div>
        </div>
      }
    >
      <div className="card-editor">
        <div className="field">
          <label>题型</label>
          <div className="type-choice-grid">
            {TYPES.map((item) => (
              <button
                type="button"
                key={item.value}
                className={cn('type-choice', type === item.value && 'active')}
                onClick={() => setType(item.value)}
              >
                <strong>{item.label}</strong>
                <small>{item.hint}</small>
              </button>
            ))}
          </div>
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="card-concept">概念</label>
            <input
              id="card-concept"
              list="source-concepts"
              value={conceptName}
              onChange={(event) => setConceptName(event.target.value)}
              placeholder="例如：间隔重复"
            />
            <datalist id="source-concepts">
              {sourceConcepts.map((concept) => <option value={concept.name} key={concept.id} />)}
            </datalist>
          </div>
          <div className="field">
            <label htmlFor="card-tags">标签</label>
            <input id="card-tags" value={tags} onChange={(event) => setTags(event.target.value)} placeholder="用逗号分隔" />
          </div>
        </div>

        <div className="field">
          <label htmlFor="card-prompt">问题</label>
          <textarea
            id="card-prompt"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            rows={3}
            placeholder={type === 'cloze' ? '在句子中用 {{c1::答案}} 标出空格' : '不看资料时，你希望自己能被问什么？'}
          />
        </div>

        <div className="field">
          <label htmlFor="card-answer">参考答案</label>
          <textarea id="card-answer" value={answer} onChange={(event) => setAnswer(event.target.value)} rows={3} placeholder="简洁、完整，包含关键关系" />
        </div>

        {type === 'choice' && (
          <div className="field">
            <label>选项与正确答案</label>
            <div className="choice-editor">
              {options.map((option, index) => (
                <label key={index} className={cn('choice-editor-row', correctIndex === index && 'correct')}>
                  <input
                    type="radio"
                    name="correct-option"
                    checked={correctIndex === index}
                    onChange={() => setCorrectIndex(index)}
                    aria-label={`第 ${index + 1} 项为正确答案`}
                  />
                  <span className="choice-letter">{String.fromCharCode(65 + index)}</span>
                  <input
                    value={option}
                    onChange={(event) => setOptions((current) => current.map((value, i) => (i === index ? event.target.value : value)))}
                    placeholder={`选项 ${String.fromCharCode(65 + index)}`}
                  />
                </label>
              ))}
            </div>
            <small className="field-hint">点击左侧圆点，把它设为正确答案。</small>
          </div>
        )}

        <div className="field">
          <label htmlFor="card-explanation">解析 <small>为什么是这个答案？常见误区是什么？</small></label>
          <textarea id="card-explanation" value={explanation} onChange={(event) => setExplanation(event.target.value)} rows={3} />
        </div>

        <div className="field">
          <label htmlFor="card-quote">原文依据 <small>可选</small></label>
          <textarea id="card-quote" value={sourceQuote} onChange={(event) => setSourceQuote(event.target.value)} rows={2} />
        </div>
      </div>
    </Modal>
  );
}
