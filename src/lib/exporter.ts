import JSZip from 'jszip';
import type { AppState, Source } from './types';
import { downloadBlob, downloadText, localDateKey, slugifyFilename } from './utils';

export function exportBackup(state: AppState): void {
  const date = localDateKey(new Date());
  downloadText(JSON.stringify(state, null, 2), `问渠备份-${date}.json`, 'application/json;charset=utf-8');
}

function markdownForSource(source: Source, state: AppState): string {
  const cards = state.cards.filter((card) => card.sourceId === source.id);
  const lines = [
    '---',
    `title: "${source.title.replace(/"/g, '\\"')}"`,
    `tags: [${source.tags.map((tag) => `"${tag}"`).join(', ')}]`,
    `created: ${source.createdAt}`,
    `cards: ${cards.length}`,
    '---',
    '',
    source.content,
    '',
    '## 问渠生成的问题',
    '',
  ];
  for (const card of cards) {
    lines.push(`### ${card.prompt}`, '', `**答案**：${card.answer}`, '', card.explanation, '');
  }
  return lines.join('\n');
}

export async function exportMarkdownZip(state: AppState): Promise<void> {
  const zip = new JSZip();
  const root = zip.folder('问渠导出') ?? zip;
  const used = new Map<string, number>();
  for (const source of state.sources) {
    const base = slugifyFilename(source.title);
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    const filename = count === 0 ? `${base}.md` : `${base}-${count + 1}.md`;
    root.file(filename, markdownForSource(source, state));
  }

  const readme = [
    '# 问渠导出',
    '',
    `导出时间：${new Date().toLocaleString('zh-CN')}`,
    `资料：${state.sources.length} 篇 · 概念：${state.concepts.length} 个 · 卡片：${state.cards.length} 张`,
    '',
    '这是可读的 Markdown 版本。完整的复习状态、记忆参数和对话记录在 `wenqu-data.json` 中。',
    '',
    '## 资料索引',
    '',
    ...state.sources.map((source) => `- ${source.title}（${source.tags.join(' / ') || '无标签'}）`),
  ].join('\n');
  root.file('README.md', readme);
  root.file('wenqu-data.json', JSON.stringify(state, null, 2));
  root.file('复习记录.csv', reviewsCSV(state));

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  downloadBlob(blob, `问渠导出-${localDateKey(new Date())}.zip`);
}

export function reviewsCSV(state: AppState): string {
  const header = ['时间', '卡片ID', '概念ID', '评分', '判定', '是否答对', '把握度', '用时秒', '回答'];
  const rows = state.reviews.map((review) => [
    new Date(review.at).toLocaleString('zh-CN'),
    review.cardId,
    review.conceptId,
    String(review.rating),
    review.verdict,
    review.correct ? '是' : '否',
    review.confidence ? String(review.confidence) : '',
    String(review.elapsedSec),
    review.response.replace(/\s+/g, ' ').slice(0, 300),
  ]);
  return [header, ...rows]
    .map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
}

export function exportReviewsCsv(state: AppState): void {
  downloadText(`\uFEFF${reviewsCSV(state)}`, `问渠复习记录-${localDateKey(new Date())}.csv`, 'text/csv;charset=utf-8');
}
