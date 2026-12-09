import { useEffect, useState } from 'react';
import { Check, FileText, PenLine, Sparkles } from 'lucide-react';
import { Button } from './Button';
import { Markdown } from './Markdown';
import { Modal } from './Modal';
import { getStore } from '../lib/store';
import { parseTags } from '../lib/utils';
import { toast } from '../lib/toast';

interface NewSourceDialogProps {
  open: boolean;
  onClose: () => void;
  onSaved: (sourceId: string, distill: boolean) => void;
}

export function NewSourceDialog({ open, onClose, onSaved }: NewSourceDialogProps) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tags, setTags] = useState('');
  const [distill, setDistill] = useState(true);
  const [tab, setTab] = useState<'write' | 'preview'>('write');

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setContent('');
    setTags('');
    setDistill(true);
    setTab('write');
  }, [open]);

  const derivedTitle = () => {
    const heading = content.match(/^#\s+(.+)$/m)?.[1]?.trim();
    if (heading) return heading.slice(0, 60);
    const first = content.trim().split(/\n/)[0]?.replace(/^[#>*\-\s]+/, '').trim();
    return first ? first.slice(0, 36) : '未命名资料';
  };

  const save = () => {
    const body = content.trim();
    if (body.length < 20) {
      toast('至少写 20 个字，才能提炼出有意义的问题。', 'info');
      return;
    }
    const source = getStore().addSource({
      title: title.trim() || derivedTitle(),
      content: body,
      kind: 'note',
      tags: parseTags(tags),
    });
    toast('资料已收进问渠。', 'success');
    onClose();
    onSaved(source.id, distill);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="新建资料"
      subtitle="粘贴一段笔记、书摘或自己的总结。保存后可以立刻提炼成问题。"
      footer={
        <div className="modal-footer-row">
          <div className="modal-footer-meta">
            <span>{content.replace(/\s/g, '').length} 字</span>
            <label className="check-line">
              <input type="checkbox" checked={distill} onChange={(event) => setDistill(event.target.checked)} />
              <span><Sparkles size={13} /> 保存后提炼问题</span>
            </label>
          </div>
          <div className="modal-footer-actions">
            <Button variant="ghost" onClick={onClose}>取消</Button>
            <Button variant="primary" icon={<Check size={16} />} onClick={save}>保存资料</Button>
          </div>
        </div>
      }
    >
      <div className="source-editor">
        <div className="field">
          <label htmlFor="source-title">标题</label>
          <input
            id="source-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={derivedTitle() === '未命名资料' ? '给这份资料一个名字' : derivedTitle()}
            autoFocus
          />
        </div>
        <div className="field">
          <label htmlFor="source-tags">标签 <small>用逗号或空格分隔</small></label>
          <input id="source-tags" value={tags} onChange={(event) => setTags(event.target.value)} placeholder="例如：认知科学 考试 第三章" />
        </div>

        <div className="editor-tabs">
          <button type="button" className={tab === 'write' ? 'active' : ''} onClick={() => setTab('write')}><PenLine size={14} /> 编辑</button>
          <button type="button" className={tab === 'preview' ? 'active' : ''} onClick={() => setTab('preview')}><FileText size={14} /> 预览</button>
          <span>支持 Markdown · 标题会自动成为概念</span>
        </div>

        {tab === 'write' ? (
          <textarea
            className="source-textarea"
            value={content}
            onChange={(event) => setContent(event.target.value)}
            placeholder={'# 一个清晰的主题\n\n粘贴或写下你要学会的内容。\n\n使用 ## 小标题来分隔概念，提炼效果会更好。'}
            rows={15}
          />
        ) : (
          <div className="source-preview">
            {content.trim() ? <Markdown>{content}</Markdown> : <p className="muted">还没有内容可以预览。</p>}
          </div>
        )}
      </div>
    </Modal>
  );
}
