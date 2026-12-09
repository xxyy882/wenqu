import { useMemo, type MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useAppStore } from '../lib/store';
import { findSourceByTitle } from '../lib/selectors';
import { cn } from '../lib/utils';
import { toast } from '../lib/toast';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function preprocessWikiLinks(markdown: string): string {
  return markdown.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_match, target: string, alias?: string) => {
    const title = target.trim();
    return `<a href="#" class="wiki-link" data-wiki="${encodeURIComponent(title)}">${escapeHtml(alias?.trim() || title)}</a>`;
  });
}

interface MarkdownProps {
  children: string;
  className?: string;
  compact?: boolean;
}

export function Markdown({ children, className, compact }: MarkdownProps) {
  const state = useAppStore();
  const navigate = useNavigate();
  const html = useMemo(() => {
    const raw = marked.parse(preprocessWikiLinks(children || ''), {
      gfm: true,
      breaks: true,
      async: false,
    }) as string;
    return DOMPurify.sanitize(raw, { ADD_ATTR: ['data-wiki', 'target'] });
  }, [children]);

  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const anchor = target.closest('a[data-wiki]') as HTMLAnchorElement | null;
    if (!anchor) return;
    event.preventDefault();
    const title = decodeURIComponent(anchor.dataset.wiki ?? '');
    const source = findSourceByTitle(state, title);
    if (source) navigate(`/library/${source.id}`);
    else toast(`资料库里还没有《${title}》`, 'info');
  };

  if (!children?.trim()) return null;
  return (
    <div
      className={cn('prose', compact && 'prose-compact', className)}
      onClick={onClick}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
