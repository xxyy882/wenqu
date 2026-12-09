import type { SourceKind } from './types';
import { parseTags, slugifyFilename } from './utils';

export interface ImportedSource {
  title: string;
  content: string;
  kind: SourceKind;
  tags: string[];
  folder?: string;
}

export interface ImportProgress {
  current: number;
  total: number;
  label: string;
}

const MAX_FILE_BYTES = 12 * 1024 * 1024;
const MAX_TEXT_BYTES = 2.5 * 1024 * 1024;

export function isSupportedFile(file: File): boolean {
  return /\.(md|markdown|txt|pdf|docx)$/i.test(file.name);
}

function titleFromFilename(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || '未命名资料';
}

function readAsText(file: File): Promise<string> {
  if (file.size > MAX_TEXT_BYTES) {
    return Promise.reject(new Error(`${file.name} 超过 2.5MB，建议先拆分。`));
  }
  return file.text();
}

function readAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (file.size > MAX_FILE_BYTES) {
    return Promise.reject(new Error(`${file.name} 超过 12MB，建议先压缩或拆分。`));
  }
  return file.arrayBuffer();
}

async function extractPdf(file: File): Promise<ImportedSource[]> {
  // The legacy bundle carries its own ES2023/ES2025 shims and is transpiled
  // for older browsers. The default bundle assumes Uint8Array.prototype.toHex,
  // which is missing on some Android WebViews and older browsers.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const workerUrl = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const data = await readAsArrayBuffer(file);
  const loadingTask = pdfjs.getDocument({ data });
  const doc = await loadingTask.promise;
  const pages: string[] = [];
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const page = await doc.getPage(pageNumber);
    const textContent = await page.getTextContent();
    let pageText = '';
    for (const item of textContent.items) {
      if ('str' in item) {
        pageText += item.str;
        if ('hasEOL' in item && item.hasEOL) pageText += '\n';
        else pageText += ' ';
      }
    }
    pages.push(pageText.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').trim());
  }
  await loadingTask.destroy();

  const baseTitle = titleFromFilename(file.name);
  const chunks: Array<{ pages: string; start: number; end: number }> = [];
  let buffer = '';
  let startPage = 1;
  for (let i = 0; i < pages.length; i += 1) {
    const next = `${buffer}\n\n${pages[i]}`.trim();
    if (buffer && next.length > 7000) {
      chunks.push({ pages: buffer, start: startPage, end: i });
      buffer = pages[i];
      startPage = i + 1;
    } else {
      buffer = next;
    }
  }
  if (buffer) chunks.push({ pages: buffer, start: startPage, end: pages.length });

  return chunks
    .filter((chunk) => chunk.pages.replace(/\s/g, '').length > 20)
    .map((chunk, index) => ({
      title: chunks.length > 1 ? `${baseTitle} · 第 ${index + 1} 部分（p${chunk.start}–${chunk.end}）` : baseTitle,
      content: chunk.pages,
      kind: 'pdf',
      tags: ['PDF'],
    }));
}

async function extractDocx(file: File): Promise<ImportedSource[]> {
  const mammoth = await import('mammoth');
  const arrayBuffer = await readAsArrayBuffer(file);
  const result = await mammoth.extractRawText({ arrayBuffer });
  const content = result.value.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (!content) throw new Error(`${file.name} 没有可提取的文字。`);
  return [
    {
      title: titleFromFilename(file.name),
      content,
      kind: 'docx',
      tags: ['DOCX'],
    },
  ];
}

export async function fileToSources(file: File, relativePath?: string): Promise<ImportedSource[]> {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (extension === 'pdf') return extractPdf(file);
  if (extension === 'docx') return extractDocx(file);
  const content = await readAsText(file);
  if (!content.trim()) throw new Error(`${file.name} 是空文件。`);
  const parts = (relativePath ?? file.name).replace(/\\/g, '/').split('/');
  const folders = parts.slice(0, -1).filter((part) => part && !part.startsWith('.'));
  const title = titleFromFilename(file.name);
  return [
    {
      title,
      content,
      kind: extension === 'md' || extension === 'markdown' ? 'markdown' : 'text',
      tags: folders.slice(-3).map((folder) => slugifyFilename(folder)).slice(0, 3),
      folder: folders.join('/') || undefined,
    },
  ];
}

export async function importFiles(
  files: File[],
  options: { folderMode?: boolean; onProgress?: (progress: ImportProgress) => void } = {},
): Promise<{ sources: ImportedSource[]; errors: string[] }> {
  const accepted = files.filter((file) => isSupportedFile(file));
  const sources: ImportedSource[] = [];
  const errors: string[] = [];
  let current = 0;
  for (const file of accepted.slice(0, 300)) {
    current += 1;
    options.onProgress?.({ current, total: Math.min(accepted.length, 300), label: file.name });
    try {
      const relative = options.folderMode
        ? (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
        : file.name;
      const imported = await fileToSources(file, relative);
      for (const source of imported) {
        if (options.folderMode && source.folder) {
          source.tags = [...new Set([...source.tags, ...parseTags(source.folder.replace(/\//g, ' '))])].slice(0, 6);
        }
        sources.push(source);
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : `${file.name} 导入失败。`);
    }
  }
  if (files.length > 300) errors.push('一次最多导入 300 个文件，其余已跳过。');
  return { sources, errors };
}

export function pickFiles(accept = '.md,.markdown,.txt,.pdf,.docx', multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    input.addEventListener('change', () => {
      resolve(input.files ? [...input.files] : []);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}

export function pickFolder(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
    input.style.display = 'none';
    input.addEventListener('change', () => {
      resolve(input.files ? [...input.files] : []);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}
