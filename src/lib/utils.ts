export const DAY_MS = 86_400_000;

export function uuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function uid(prefix = ''): string {
  const id = uuid();
  return prefix ? `${prefix}_${id}` : id;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function cn(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}

export function startOfDay(input: Date = new Date()): Date {
  return new Date(input.getFullYear(), input.getMonth(), input.getDate());
}

export function addDays(input: Date, days: number): Date {
  const next = new Date(input);
  next.setDate(next.getDate() + days);
  return next;
}

export function localDateKey(input: Date | string): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function daysBetween(from: Date, to: Date): number {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / DAY_MS);
}

export function startOfWeek(input: Date = new Date()): Date {
  const day = startOfDay(input);
  const weekday = (day.getDay() + 6) % 7; // Monday = 0
  return addDays(day, -weekday);
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function fmtDateLong(input: Date = new Date()): string {
  return `${input.getFullYear()}年${input.getMonth() + 1}月${input.getDate()}日 · ${WEEKDAYS[input.getDay()]}`;
}

export function fmtDateShort(input: Date | string): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function fmtDateTime(input: Date | string): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return '';
  return `${fmtDateShort(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function fmtClock(input: Date | string): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function fmtRelativeTime(input: Date | string): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  const diff = Date.now() - d.getTime();
  if (diff < 45_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.max(1, Math.round(diff / 60_000))} 分钟前`;
  if (diff < 86_400_000 && localDateKey(d) === localDateKey(new Date())) return `今天 ${fmtClock(d)}`;
  if (diff < 172_800_000) return `昨天 ${fmtClock(d)}`;
  if (diff < 604_800_000) return `${Math.round(diff / DAY_MS)} 天前`;
  return fmtDateShort(d);
}

export function fmtRelativeDue(input: Date | string): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  const diff = d.getTime() - Date.now();
  if (diff <= 30_000) return '现在';
  if (diff < 3_600_000) return `${Math.max(1, Math.round(diff / 60_000))} 分钟后`;
  if (diff < 43_200_000) return `${Math.round(diff / 3_600_000)} 小时后`;
  const days = daysBetween(new Date(), d);
  if (days === 0) return `今天 ${fmtClock(d)}`;
  if (days === 1) return `明天 ${fmtClock(d)}`;
  if (days < 7) return `${WEEKDAYS[d.getDay()]} ${fmtClock(d)}`;
  if (d.getFullYear() === new Date().getFullYear()) return fmtDateShort(d);
  return `${d.getFullYear()}年${fmtDateShort(d)}`;
}

export function fmtInterval(days: number): string {
  if (!Number.isFinite(days) || days <= 0) return '现在';
  const minutes = days * 1440;
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} 分钟`;
  const hours = days * 24;
  if (hours < 24) return `${Math.max(1, Math.round(hours))} 小时`;
  if (days < 30) return `${Math.max(1, Math.round(days))} 天`;
  if (days < 365) {
    const months = days / 30.44;
    return `${months < 10 ? months.toFixed(1).replace(/\.0$/, '') : Math.round(months)} 个月`;
  }
  const years = days / 365.25;
  return `${years < 10 ? years.toFixed(1).replace(/\.0$/, '') : Math.round(years)} 年`;
}

export function fmtDuration(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, Math.round(seconds))} 秒`;
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} 分钟`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
}

export function fmtPercent(value: number, digits = 0): string {
  return `${(value * 100).toFixed(digits)}%`;
}

export function truncate(text: string, length: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > length ? `${clean.slice(0, length).trim()}…` : clean;
}

export function stripMarkdown(markdown: string): string {
  return markdown
    .replace(/^---[\s\S]*?---\s*/m, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_match, target: string, alias?: string) => alias || target)
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_~>#|]/g, ' ')
    .replace(/^\s*[-+]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeAnswer(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKC')
    .replace(/^(答案是|答：|答案：)/, '')
    .replace(/[\s，。！？、；：,.!?;:'"“”‘’（）()\[\]【】<>《》·\-—_/\\]/g, '');
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const STOPWORDS = new Set([
  '这个', '那个', '什么', '为什么', '怎么', '如何', '可以', '一个', '一种', '我们', '你们',
  '他们', '它们', '自己', '以及', '或者', '而且', '但是', '因为', '所以', '如果', '就是',
  '不是', '没有', '进行', '通过', '对于', '关于', '其中', '这些', '那些', '这样', '那样',
  '需要', '应该', '能够', '可能', '已经', '还是', '非常', '更加', '从而', '并且', '同时',
  '主要', '相关', '不同', '一定', '时候', '问题', '方法', '内容', '资料', '学习', '理解',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'you',
  'your', 'have', 'has', 'not', 'but', 'can', 'will', 'what', 'why', 'how', 'into',
]);

export const GENERIC_PHRASES = new Set([
  '是在', '就是', '不看', '情况', '信息', '方面', '部分', '进行', '通过', '对于',
  '关于', '其中', '这些', '那些', '这样', '那样', '时候', '问题', '方法', '内容',
  '资料', '已经', '还是', '非常', '更加', '从而', '并且', '同时', '主要', '相关',
  '不同', '一定', '可以', '能够', '可能', '应该', '需要', '我们', '你们', '他们',
  '它们', '自己', '这个', '那个', '什么', '怎么', '如何', '为什么', '一个', '一种',
  '带来', '真正', '区别', '感觉', '获得', '改变', '之后', '通常', '往往', '容易',
  '产生', '形成', '具有', '存在', '包括', '属于', '作为', '成为', '保持', '提升',
  '增加', '减少', '提供', '完成', '开始', '结束', '发现', '认为', '觉得', '进行',
]);

const PHRASE_SYNONYMS: Record<string, string[]> = {
  提取: ['回忆', '回想', '调取', '想起来', '取出'],
  可及性: ['容易想起', '更容易提取', '获取', '调用'],
  反馈: ['核对', '纠正', '答案'],
  熟悉感: ['眼熟', '熟悉', '流畅感'],
  主动: ['自己先', '不看资料'],
  间隔: ['分散', '间隔开'],
  交错: ['混合', '穿插'],
  校准: ['对照', '比较'],
};

export function tokenize(text: string, minLength = 2): string[] {
  const clean = text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{Script=Han}A-Za-z0-9]+/gu, ' ')
    .trim();
  if (!clean) return [];
  const result = new Set<string>();
  let segmented = false;

  try {
    const Segmenter = (Intl as unknown as { Segmenter?: new (locale: string, options: object) => { segment: (s: string) => Iterable<{ segment: string; isWordLike?: boolean }> } }).Segmenter;
    if (Segmenter) {
      const segmenter = new Segmenter('zh-CN', { granularity: 'word' });
      for (const part of segmenter.segment(clean)) {
        const word = part.segment.trim();
        if (!word) continue;
        if (/^\p{Script=Han}+$/u.test(word) && word.length < minLength) continue;
        if (/^[a-z]+$/i.test(word) && word.length < 2) continue;
        if (/^\d+$/.test(word)) continue;
        if (STOPWORDS.has(word)) continue;
        result.add(word);
      }
      segmented = true;
    }
  } catch {
    // Fall through to a simple splitter for older browsers.
  }

  if (!segmented) {
    for (const word of clean.split(/\s+/)) {
      if (!word) continue;
      if (/^\p{Script=Han}+$/u.test(word)) {
        if (word.length >= minLength) result.add(word);
        if (word.length > 3) {
          for (let i = 0; i < word.length - 1; i += 1) {
            const bigram = word.slice(i, i + 2);
            if (!STOPWORDS.has(bigram)) result.add(bigram);
          }
        }
      } else if (word.length >= 2 && !STOPWORDS.has(word)) {
        result.add(word);
      }
    }
  }

  return [...result];
}

export function keyPhrases(answer: string, limit = 14): string[] {
  const phrases = tokenize(answer, 2)
    .filter((token) => token.length >= 2 && !GENERIC_PHRASES.has(token) && !STOPWORDS.has(token))
    .sort((a, b) => b.length - a.length);
  const unique: string[] = [];
  for (const phrase of phrases) {
    if (unique.some((existing) => existing.includes(phrase) || phrase.includes(existing))) continue;
    unique.push(phrase);
    if (unique.length >= limit) break;
  }
  return unique;
}

export function phraseMatches(phrase: string, response: string): boolean {
  const normalizedResponse = normalizeAnswer(response);
  if (normalizedResponse.includes(normalizeAnswer(phrase))) return true;
  const synonyms = PHRASE_SYNONYMS[phrase] ?? [];
  return synonyms.some((synonym) => normalizedResponse.includes(normalizeAnswer(synonym)));
}

export function charBigrams(text: string): string[] {
  const clean = normalizeAnswer(text).replace(/[^\p{Script=Han}A-Za-z0-9]/gu, '');
  const result: string[] = [];
  for (let index = 0; index < clean.length - 1; index += 1) {
    const pair = clean.slice(index, index + 2);
    if (!/^\p{Script=Han}{2}$/u.test(pair)) continue;
    if (GENERIC_PHRASES.has(pair) || STOPWORDS.has(pair)) continue;
    result.push(pair);
  }
  return [...new Set(result)];
}

export function hashString(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function slugifyFilename(value: string): string {
  return value
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90) || '未命名';
}

export function downloadBlob(blob: Blob, filename: string): void {
  const bridge = (window as Window & {
    WenquAndroid?: { saveFile?: (name: string, mime: string, base64: string) => void };
  }).WenquAndroid;
  if (bridge?.saveFile) {
    const reader = new FileReader();
    reader.onloadend = () => {
      const data = String(reader.result ?? '');
      const comma = data.indexOf(',');
      if (comma < 0) return;
      bridge.saveFile?.(filename, blob.type || 'application/octet-stream', data.slice(comma + 1));
    };
    reader.readAsDataURL(blob);
    return;
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadText(text: string, filename: string, type = 'text/plain;charset=utf-8'): void {
  downloadBlob(new Blob([text], { type }), filename);
}

export function parseTags(value: string): string[] {
  return [...new Set(value.split(/[,，;；\s]+/).map((tag) => tag.trim().replace(/^#/, '')).filter(Boolean))].slice(0, 12);
}

export function pluralCount(count: number, noun: string): string {
  return `${count} ${noun}`;
}

export function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function todayKey(): string {
  return localDateKey(new Date());
}

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', 'readonly');
  area.style.position = 'fixed';
  area.style.left = '-9999px';
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  if (!ok) throw new Error('当前浏览器不允许自动复制。');
}
