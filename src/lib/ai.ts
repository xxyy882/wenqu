import { prepareCard } from './cardQuality';
import type { AISettings, AutoGrade, Card, Citation, GeneratedCard, QuestionType, Source } from './types';
import { clamp, normalizeAnswer, truncate } from './utils';
import { searchChunks } from './selectors';
import type { AppState, SourceChunk } from './types';
import { tokenize } from './utils';

interface ChatInputMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface StreamOptions {
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface AIResult {
  content: string;
  citations: Citation[];
  local: boolean;
}

export function normalizeBaseUrl(value: string): string {
  let base = value.trim().replace(/\/+$/, '');
  if (!base) throw new Error('请填写 API 地址。');
  if (!/^https?:\/\//i.test(base)) base = `https://${base}`;
  if (base.endsWith('/chat/completions')) return base;
  if (/\/v\d+[a-z]*$/i.test(base)) return `${base}/chat/completions`;
  if (/\/(v1|v2|v3|openai|api\/v1)$/i.test(base)) return `${base}/chat/completions`;
  try {
    const host = new URL(base).hostname;
    if (host.includes('deepseek.com')) return `${base}/chat/completions`;
    if (host.includes('openrouter.ai')) return `${base}/chat/completions`;
    if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') return `${base}/v1/chat/completions`;
  } catch {
    // fall through
  }
  return `${base}/v1/chat/completions`;
}

export function isAIConfigured(ai: AISettings): boolean {
  return Boolean(ai.enabled && ai.baseUrl.trim() && ai.model.trim());
}

function headersFor(ai: AISettings): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (ai.apiKey.trim()) headers.Authorization = `Bearer ${ai.apiKey.trim()}`;
  return headers;
}

async function readError(response: Response): Promise<string> {
  try {
    const text = await response.text();
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
      if (typeof parsed.error === 'string') return parsed.error;
      if (parsed.error?.message) return parsed.error.message;
      if (parsed.message) return parsed.message;
    } catch {
      // plain text
    }
    return truncate(text || response.statusText, 240);
  } catch {
    return response.statusText || `HTTP ${response.status}`;
  }
}

function friendlyNetworkError(error: unknown): Error {
  if (error instanceof DOMException && error.name === 'AbortError') return new Error('请求已取消。');
  if (error instanceof TypeError) {
    return new Error('无法连接模型服务。请检查 API 地址、网络和 CORS 设置；本地 Ollama 需要允许浏览器跨域访问。');
  }
  return error instanceof Error ? error : new Error(String(error));
}

export async function* streamCompletion(
  ai: AISettings,
  messages: ChatInputMessage[],
  options: StreamOptions = {},
): AsyncGenerator<string> {
  if (!isAIConfigured(ai)) throw new Error('AI 导师尚未配置。');
  const response = await fetch(normalizeBaseUrl(ai.baseUrl), {
    method: 'POST',
    headers: headersFor(ai),
    body: JSON.stringify({
      model: ai.model,
      messages,
      temperature: options.temperature ?? 0.4,
      max_tokens: options.maxTokens ?? 1800,
      stream: true,
    }),
    signal: options.signal,
  }).catch((error) => {
    throw friendlyNetworkError(error);
  });

  if (!response.ok) throw new Error(await readError(response));

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('text/event-stream') && !contentType.includes('ndjson') && !contentType.includes('jsonl')) {
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string }; delta?: { content?: string } }>;
      message?: { content?: string };
    };
    const content = data.choices?.[0]?.message?.content ?? data.choices?.[0]?.delta?.content ?? data.message?.content ?? '';
    if (content) yield content;
    return;
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('模型没有返回可读取的数据。');
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line === 'data: [DONE]' || line === '[DONE]') return;
      const payload = line.startsWith('data:') ? line.slice(5).trim() : line;
      if (!payload) continue;
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string }; message?: { content?: string }; text?: string }>;
          message?: { content?: string };
          response?: string;
        };
        const delta =
          parsed.choices?.[0]?.delta?.content ??
          parsed.choices?.[0]?.message?.content ??
          parsed.choices?.[0]?.text ??
          parsed.message?.content ??
          parsed.response ??
          '';
        if (delta) yield delta;
      } catch {
        // Ignore keep-alive or malformed fragments.
      }
    }
  }
}

export async function completeText(
  ai: AISettings,
  messages: ChatInputMessage[],
  options: StreamOptions = {},
): Promise<string> {
  let result = '';
  for await (const chunk of streamCompletion(ai, messages, options)) result += chunk;
  if (!result.trim()) throw new Error('模型返回了空内容。');
  return result.trim();
}

export async function testConnection(ai: AISettings): Promise<{ ok: boolean; message: string }> {
  try {
    const content = await completeText(
      { ...ai, enabled: true },
      [
        { role: 'system', content: '你是一个连接测试助手。只回复 OK。' },
        { role: 'user', content: '连接测试' },
      ],
      { maxTokens: 12, temperature: 0 },
    );
    return { ok: true, message: `连接成功，模型回复：${truncate(content, 60)}` };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

function extractJSON(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? text).trim();
  const objectStart = candidate.indexOf('{');
  const arrayStart = candidate.indexOf('[');
  const start = objectStart === -1 ? arrayStart : arrayStart === -1 ? objectStart : Math.min(objectStart, arrayStart);
  const end = Math.max(candidate.lastIndexOf('}'), candidate.lastIndexOf(']'));
  if (start === -1 || end === -1 || end <= start) throw new Error('模型没有返回可解析的 JSON。');
  return JSON.parse(candidate.slice(start, end + 1));
}

const QUESTION_TYPES = new Set<QuestionType>(['recall', 'cloze', 'choice', 'explain']);

function parseGeneratedCards(text: string, fallbackConcept: string): GeneratedCard[] {
  const parsed = extractJSON(text) as { cards?: unknown[] } | unknown[];
  const rawCards = Array.isArray(parsed) ? parsed : parsed.cards;
  if (!Array.isArray(rawCards)) throw new Error('模型返回的 JSON 里没有 cards 数组。');

  const result: GeneratedCard[] = [];
  for (const raw of rawCards) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const type = String(item.type ?? '') as QuestionType;
    if (!QUESTION_TYPES.has(type)) continue;
    const prompt = String(item.prompt ?? '').trim();
    const answer = String(item.answer ?? '').trim();
    const concept = String(item.concept ?? '').trim() || fallbackConcept;
    if (!prompt || !answer) continue;
    const options = Array.isArray(item.options) ? item.options.map((option) => String(option).trim()).filter(Boolean) : undefined;
    let correctIndex = typeof item.correctIndex === 'number' ? item.correctIndex : undefined;
    if (type === 'choice') {
      if (!options || options.length < 2) continue;
      if (correctIndex === undefined || correctIndex < 0 || correctIndex >= options.length) correctIndex = 0;
    }
    const base: GeneratedCard = {
      type,
      concept,
      prompt,
      answer,
      explanation: String(item.explanation ?? '').trim(),
      options: type === 'choice' ? options : undefined,
      correctIndex: type === 'choice' ? correctIndex : undefined,
      sourceQuote: String(item.sourceQuote ?? '').trim(),
      tags: Array.isArray(item.tags) ? item.tags.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 5) : [],
      origin: 'ai',
    };
    const prepared = prepareCard(base);
    if (prepared.blocking) continue;
    result.push({
      ...base,
      type: prepared.type,
      prompt: prepared.prompt,
      answer: prepared.answer,
      options: prepared.options,
      correctIndex: prepared.correctIndex,
    });
  }
  if (!result.length) throw new Error('模型没有生成可用的卡片，请重试或调整资料。');
  return result;
}

async function generateCardsForChunk(
  ai: AISettings,
  source: Pick<Source, 'title' | 'content' | 'tags'>,
  count: number,
  signal?: AbortSignal,
): Promise<GeneratedCard[]> {
  const content = source.content.slice(0, 18_000);
  const system = `你是「问渠」的学习卡片设计师。你的工作不是总结资料，而是把资料变成能训练提取和理解的原子问题。

规则：
1. 一张卡只考一个知识点，问题必须能在不看资料时回答。
2. 优先考察理解（为什么、如何、区别、应用、反例），不要只考名词背诵。
3. 答案 1–3 句话，必须来自资料，不能编造。资料没有的内容不要写。
4. 每张卡给出简短解析，指出关键点和常见误区。
5. 题型只用：recall（自由回忆）、cloze（填空，prompt 中用 {{c1::答案}} 标出空）、choice（4 个选项，correctIndex 从 0 开始）、explain（解释/举例）。
6. 生成 ${count} 张左右，覆盖不同知识点，避免重复和同义重复。
7. 题干里绝不能出现答案、解析、正确选项字母或“答案：”字样；选择题的 answer 必须与 options[correctIndex] 完全一致。资料不支持的内容不要出题。
8. 只输出 JSON，不要 Markdown 代码块，不要额外解释。

JSON 格式：
{"cards":[{"type":"recall","concept":"概念名","prompt":"问题","answer":"参考答案","explanation":"解析","sourceQuote":"原文摘录","tags":["标签"]}]}
choice 额外包含 "options":["A","B","C","D"],"correctIndex":0。
cloze 的 answer 是空格里的词，prompt 必须含 {{c1::...}}。`;
  const user = `资料标题：${source.title}
标签：${source.tags.join('、') || '无'}
资料正文：
${content}`;

  const text = await completeText(
    ai,
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    { temperature: 0.45, maxTokens: 4200, signal },
  );

  return parseGeneratedCards(text, source.title);
}

export async function generateCardsWithAI(
  ai: AISettings,
  source: Pick<Source, 'title' | 'content' | 'tags'>,
  count = 12,
  signal?: AbortSignal,
  onProgress?: (current: number, total: number, label: string) => void,
): Promise<GeneratedCard[]> {
  const full = source.content.trim();
  if (!full) throw new Error('资料正文为空。');
  let chunks = splitDocument(full.slice(0, 60_000), 8000);
  if (chunks.length > 12) chunks = chunks.slice(0, 12);
  const perChunk = Math.max(3, Math.min(8, Math.ceil(count / Math.min(chunks.length, 4))));
  const cards: GeneratedCard[] = [];
  const seen = new Set<string>();

  const processChunk = async (chunk: TextChunk, depth = 0): Promise<void> => {
    try {
      const generated = await generateCardsForChunk(
        ai,
        { ...source, content: chunk.text },
        perChunk,
        signal,
      );
      for (const card of generated) {
        const key = `${card.type}:${normalizeAnswer(card.prompt)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        cards.push(card);
      }
    } catch (error) {
      if (isJsonOutputError(error) && depth < 3 && chunk.text.length > 900) {
        const midpoint = Math.floor(chunk.text.length / 2);
        await processChunk({ title: chunk.title, text: chunk.text.slice(0, midpoint) }, depth + 1);
        await processChunk({ title: chunk.title, text: chunk.text.slice(midpoint) }, depth + 1);
        return;
      }
      if (isJsonOutputError(error)) return;
      throw error;
    }
  };

  for (let index = 0; index < chunks.length; index += 1) {
    onProgress?.(index + 1, chunks.length, chunks[index].title);
    await processChunk(chunks[index]);
  }
  if (!cards.length) throw new Error('AI 没有提炼出可用卡片。请拆分资料或换模型重试。');
  return cards.slice(0, Math.max(count, 8));
}

export async function generateAdaptiveCards(
  ai: AISettings,
  source: Pick<Source, 'title' | 'content' | 'tags'>,
  conceptName: string,
  weakCards: Card[],
  count = 5,
  signal?: AbortSignal,
): Promise<GeneratedCard[]> {
  const content = source.content.slice(0, 14_000);
  const weak = weakCards.slice(0, 8).map((card) => {
    const attempts = card.stats.attempts;
    const wrong = card.stats.again;
    const last = card.stats.lastResult ?? '未作答';
    return `- [${card.type}] ${truncate(card.prompt, 110)}\n  上次结果：${last}；错 ${wrong}/${attempts} 次；遗忘 ${card.memory.lapses} 次`;
  }).join('\n') || '- 暂无历史作答，按概念本身出题';

  const system = `你是「问渠」的薄弱点专练教练。学生已经学过这个概念，但表现不稳定。现在不要重复原题，而要出能暴露理解漏洞的变式题。

规则：
1. 只围绕概念「${conceptName}」出题，所有答案必须能由资料支持，不得编造资料外的事实。
2. 优先针对错题暴露的混淆点、边界条件、反例、应用场景和易混概念。
3. 至少一半是 choice（4 个选项，correctIndex 从 0 开始），其余用 recall / explain / cloze。
4. 选择题的错误选项要有迷惑性，不要写“以上都不对”这种废选项。
5. 一张卡只考一个点；题干要能独立理解；答案简短明确；解析指出关键区别。
6. 避免与已有题目同义重复；如果资料不足，就出更基础的提取题。
7. 生成 ${count} 张左右，只输出 JSON，不要 Markdown 代码块。

JSON 格式：
{"cards":[{"type":"choice","concept":"${conceptName}","prompt":"题干","answer":"正确选项原文","explanation":"为什么，以及其他选项错在哪","options":["A","B","C","D"],"correctIndex":0,"sourceQuote":"原文摘录","tags":["薄弱点"]}]}
非 choice 不要带 options / correctIndex。`;

  const user = `资料标题：${source.title}
概念：${conceptName}
资料正文：
${content}

最近的薄弱证据：
${weak}`;

  const text = await completeText(
    ai,
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    { temperature: 0.55, maxTokens: 3200, signal },
  );
  return parseGeneratedCards(text, conceptName);
}

export interface AIIngestResult {
  mode: 'material' | 'question_bank';
  title: string;
  summary: string;
  tags: string[];
  concepts: Array<{ name: string; summary: string }>;
  cards: GeneratedCard[];
  warnings: string[];
}

interface TextChunk {
  title: string;
  text: string;
}

function splitLongBlock(text: string, maxChars: number): string[] {
  const pieces: string[] = [];
  let buffer = '';
  for (const line of text.split('\n')) {
    const isQuestionStart = /^\s*\d{1,4}\s*[.、．)）:：]/u.test(line);
    const shouldBreak =
      buffer.length + line.length + 1 > maxChars ||
      (isQuestionStart && buffer.length > maxChars * 0.55);
    if (shouldBreak && buffer.trim()) {
      pieces.push(buffer.trim());
      buffer = '';
    }
    buffer += `${line}\n`;
  }
  if (buffer.trim()) pieces.push(buffer.trim());
  return pieces;
}

function splitDocument(text: string, maxChars = 9000): TextChunk[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const sections: TextChunk[] = [];
  let title = '全文';
  let buffer: string[] = [];

  const flush = () => {
    const body = buffer.join('\n').trim();
    if (body) sections.push({ title, text: body });
    buffer = [];
  };

  for (const line of lines) {
    const heading = line.match(/^\s*(?:#{1,4}\s+(.+)|((?:第[一二三四五六七八九十百千0-9]+[章节讲部分篇])|(?:专题[一二三四五六七八九十0-9]+)|(?:Chapter\s+\d+))\s*(.*))$/i);
    if (heading) {
      flush();
      title = (heading[1] || `${heading[2]} ${heading[3] || ''}`).trim().slice(0, 80);
      buffer.push(line);
      continue;
    }
    buffer.push(line);
  }
  flush();

  const chunks: TextChunk[] = [];
  let current = '';
  let currentTitle = sections[0]?.title || '全文';
  const push = () => {
    if (current.trim()) chunks.push({ title: currentTitle, text: current.trim() });
    current = '';
  };
  for (const section of sections) {
    if (section.text.length > maxChars) {
      push();
      for (const piece of splitLongBlock(section.text, maxChars)) {
        chunks.push({ title: section.title, text: piece });
      }
      continue;
    }
    if (current.length + section.text.length + 2 > maxChars && current.trim()) push();
    if (!current.trim()) currentTitle = section.title;
    current += `${current ? '\n\n' : ''}${section.text}`;
  }
  push();

  if (!chunks.length) {
    for (const piece of splitLongBlock(text, maxChars)) chunks.push({ title: '全文', text: piece });
  }
  return chunks;
}

function isJsonOutputError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /JSON|Unexpected|Expected[' ]|position \d+|模型没有返回/i.test(message);
}

function mergeIngestResults(
  results: AIIngestResult[],
  title: string,
  warnings: string[],
): AIIngestResult {
  const cards: GeneratedCard[] = [];
  const seen = new Set<string>();
  const concepts: Array<{ name: string; summary: string }> = [];
  const conceptNames = new Set<string>();
  let mode: AIIngestResult['mode'] = 'material';
  let summary = '';
  const tags = new Set<string>();
  for (const result of results) {
    if (result.mode === 'question_bank') mode = 'question_bank';
    if (!summary && result.summary) summary = result.summary;
    for (const tag of result.tags) tags.add(tag);
    for (const concept of result.concepts) {
      if (conceptNames.has(concept.name)) continue;
      conceptNames.add(concept.name);
      concepts.push(concept);
    }
    for (const card of result.cards) {
      const key = `${card.type}:${normalizeAnswer(card.prompt)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      cards.push(card);
      if (cards.length >= 200) break;
    }
  }
  return {
    mode,
    title,
    summary,
    tags: [...tags].slice(0, 8),
    concepts: concepts.slice(0, 40),
    cards,
    warnings,
  };
}

async function ingestOneWithAI(
  ai: AISettings,
  input: { title: string; text: string; tags: string[] },
  signal?: AbortSignal,
): Promise<AIIngestResult> {
  const fullText = input.text.replace(/\r\n?/g, '\n').trim();
  if (!fullText) throw new Error('文件没有可读取的文字。');
  const warnings: string[] = [];
  const text = fullText.slice(0, 60_000);
  if (fullText.length > text.length) warnings.push('内容超过 6 万字，本段只处理前 6 万字。');

  const system = `你是「问渠」的内容入库器。你只负责把用户上传的原始内容整理成可复习的题目，不负责聊天。

先判断内容类型：
- "question_bank"：有连续题号、A/B/C/D 选项、答案或解析的题库/试卷。
- "material"：教材、笔记、讲义、文章等讲解性内容。

题库规则：
1. 一道原题对应一张卡，不要额外编题，不要改题干事实。
2. 修复 OCR 断行、题号错位、选项粘连；保留原题含义。
3. 选择题必须给 options（2–8 个）和 correctIndex；answer 必须等于 options[correctIndex] 原文。判断题转成两个选项“正确/错误”。
4. 答案只能来自原文的答案区；原文没有答案时 answer 留空，不要猜。
5. 解析可以为空；不要编造原文没有的依据。

资料规则：
1. 提取 3–12 个概念，每个概念给一句摘要。
2. 生成 6–12 张原子卡；一张卡只考一个点。
3. 至少一半是 choice（4 个选项，正确答案必须在选项中），其余可用 recall / cloze / explain。
4. 题干不得包含答案、解析、正确选项字母或“答案：”字样。
5. 所有内容必须有原文依据；资料没有的内容不要生成。

只输出 JSON，不要 Markdown：
{"mode":"material|question_bank","title":"标题","summary":"一句话摘要","tags":["标签"],"concepts":[{"name":"概念","summary":"摘要"}],"cards":[{"type":"choice|recall|cloze|explain","concept":"概念","prompt":"题干","answer":"答案","explanation":"解析","options":["A","B","C","D"],"correctIndex":0,"sourceQuote":"原文摘录","tags":["标签"]}]}`;

  const user = `文件标题：${input.title}
已有标签：${input.tags.join('、') || '无'}
原始内容：
${text}`;
  const response = await completeText(
    ai,
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    { temperature: 0.2, maxTokens: 5000, signal },
  );
  const parsed = extractJSON(response) as Record<string, unknown>;
  const mode = parsed.mode === 'question_bank' ? 'question_bank' : 'material';
  const rawCards = Array.isArray(parsed.cards) ? parsed.cards : [];
  const rawConcepts = Array.isArray(parsed.concepts) ? parsed.concepts : [];
  const concepts = rawConcepts
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const value = item as Record<string, unknown>;
      const name = String(value.name ?? '').trim();
      if (!name) return null;
      return { name, summary: String(value.summary ?? '').trim() };
    })
    .filter((item): item is { name: string; summary: string } => Boolean(item))
    .slice(0, 30);

  const cards: GeneratedCard[] = [];
  const seen = new Set<string>();
  for (const raw of rawCards) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const type = String(item.type ?? 'recall') as QuestionType;
    if (!QUESTION_TYPES.has(type)) continue;
    const prompt = String(item.prompt ?? '').trim();
    const answer = String(item.answer ?? '').trim();
    const concept = String(item.concept ?? '').trim() || input.title;
    if (!prompt || !answer) {
      if (mode === 'question_bank') warnings.push(`发现无答案/无题干的题，已跳过：${truncate(prompt || '未识别题干', 60)}`);
      continue;
    }
    const rawOptions = Array.isArray(item.options) ? item.options.map((option) => String(option).trim()).filter(Boolean) : undefined;
    let correctIndex = Number.isInteger(item.correctIndex) ? Number(item.correctIndex) : undefined;
    if (type === 'choice') {
      if (!rawOptions || rawOptions.length < 2) {
        warnings.push(`选择题缺少选项，已跳过：${truncate(prompt, 60)}`);
        continue;
      }
      if (correctIndex === undefined || correctIndex < 0 || correctIndex >= rawOptions.length) {
        correctIndex = rawOptions.findIndex((option) => normalizeAnswer(option) === normalizeAnswer(answer));
      }
      if (correctIndex === undefined || correctIndex < 0 || correctIndex >= rawOptions.length) {
        warnings.push(`选择题答案无法对应选项，已跳过：${truncate(prompt, 60)}`);
        continue;
      }
    }
    const base: GeneratedCard = {
      type,
      concept,
      prompt,
      answer,
      explanation: String(item.explanation ?? '').trim(),
      options: type === 'choice' ? rawOptions : undefined,
      correctIndex: type === 'choice' ? correctIndex : undefined,
      sourceQuote: String(item.sourceQuote ?? '').trim(),
      tags: Array.isArray(item.tags) ? item.tags.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 5) : input.tags.slice(0, 5),
      origin: 'ai',
    };
    const prepared = prepareCard(base);
    if (prepared.blocking) {
      warnings.push(`题目未通过质量检查，已跳过：${truncate(prompt, 60)}`);
      continue;
    }
    const key = `${prepared.type}:${normalizeAnswer(prepared.prompt)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    cards.push({
      ...base,
      type: prepared.type,
      prompt: prepared.prompt,
      answer: prepared.answer,
      options: prepared.options,
      correctIndex: prepared.correctIndex,
    });
    if (cards.length >= 80) break;
  }

  if (!cards.length) {
    throw new Error(
      mode === 'question_bank'
        ? '模型没有整理出可用的题目。请检查题库是否包含答案区，或换一个模型重试。'
        : '模型没有生成可用卡片。请检查资料是否有足够正文，或换一个模型重试。',
    );
  }

  return {
    mode,
    title: String(parsed.title ?? '').trim() || input.title,
    summary: String(parsed.summary ?? '').trim(),
    tags: Array.isArray(parsed.tags)
      ? parsed.tags.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 8)
      : input.tags,
    concepts,
    cards,
    warnings,
  };
}

export async function ingestContentWithAI(
  ai: AISettings,
  input: { title: string; text: string; tags: string[] },
  signal?: AbortSignal,
  onProgress?: (current: number, total: number, label: string) => void,
): Promise<AIIngestResult> {
  const fullText = input.text.replace(/\r\n?/g, '\n').trim();
  if (!fullText) throw new Error('文件没有可读取的文字。');
  const warnings: string[] = [];
  const limited = fullText.slice(0, 120_000);
  if (fullText.length > limited.length) warnings.push('内容超过 12 万字，本次只处理前 12 万字。');
  let chunks = splitDocument(limited, 7000);
  if (chunks.length > 20) {
    warnings.push(`内容较长，共 ${chunks.length} 段，本次只处理前 20 段。`);
    chunks = chunks.slice(0, 20);
  }

  const results: AIIngestResult[] = [];
  const processChunk = async (chunk: TextChunk, depth = 0): Promise<void> => {
    if (signal?.aborted) throw new DOMException('请求已取消。', 'AbortError');
    try {
      const result = await ingestOneWithAI(
        ai,
        { title: input.title, text: chunk.text, tags: input.tags },
        signal,
      );
      results.push(result);
    } catch (error) {
      if (
        isJsonOutputError(error) &&
        depth < 3 &&
        chunk.text.length > 900
      ) {
        const midpoint = Math.floor(chunk.text.length / 2);
        await processChunk({ title: chunk.title, text: chunk.text.slice(0, midpoint) }, depth + 1);
        await processChunk({ title: chunk.title, text: chunk.text.slice(midpoint) }, depth + 1);
        return;
      }
      if (isJsonOutputError(error)) {
        warnings.push(`「${chunk.title}」未返回完整 JSON，已跳过；可拆分后重试。`);
        return;
      }
      throw error;
    }
  };

  for (let index = 0; index < chunks.length; index += 1) {
    onProgress?.(index + 1, chunks.length, chunks[index].title);
    await processChunk(chunks[index]);
  }

  if (!results.length) {
    throw new Error('所有分段都没有整理出可用题目/卡片。请拆分文档、换模型，或检查答案区是否完整。');
  }
  const merged = mergeIngestResults(results, input.title, warnings);
  if (!merged.cards.length) {
    throw new Error('模型没有整理出可用卡片。请检查内容，或把文档拆成更小的章节重试。');
  }
  return merged;
}

export async function gradeWithAI(
  ai: AISettings,
  card: Card,
  response: string,
  signal?: AbortSignal,
): Promise<AutoGrade> {
  const system = `你是严格但鼓励性的学习批改者。对照参考答案，判断用户的回答在概念上是否正确，而不是要求措辞一致。
只输出 JSON：{"score":0到1之间的数,"verdict":"correct|partial|incorrect","feedback":"两三句具体反馈","missing":["遗漏的关键点"]}
不要因为表达不同就判错；如果核心关系正确，可以判 correct。`;
  const user = `题目：${card.prompt}
参考答案：${card.answer}
解析：${card.explanation}
用户回答：${response || '（用户直接看了答案，没有作答）'}`;
  const text = await completeText(
    ai,
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    { temperature: 0.1, maxTokens: 500, signal },
  );
  const parsed = extractJSON(text) as { score?: unknown; verdict?: unknown; feedback?: unknown; missing?: unknown };
  const rawScore = typeof parsed.score === 'number' ? parsed.score : Number(parsed.score);
  const score = clamp(Number.isFinite(rawScore) ? rawScore : 0.5, 0, 1);
  const verdict = parsed.verdict === 'correct' || parsed.verdict === 'partial' || parsed.verdict === 'incorrect' ? parsed.verdict : score >= 0.7 ? 'correct' : score >= 0.34 ? 'partial' : 'incorrect';
  return {
    verdict,
    score,
    matched: [],
    missing: Array.isArray(parsed.missing) ? parsed.missing.map((item) => String(item)).slice(0, 8) : [],
    note: String(parsed.feedback ?? '').trim() || 'AI 已完成对照，请结合参考答案自行判断。',
  };
}

export function buildTutorContext(
  state: AppState,
  query: string,
  focusCardId?: string,
  focusSourceId?: string,
): { context: string; citations: Citation[]; chunks: SourceChunk[] } {
  const focusCard = focusCardId ? state.cards.find((card) => card.id === focusCardId) : undefined;
  const sourceId = focusSourceId ?? focusCard?.sourceId;
  const chunks = searchChunks(state, query, 5).filter((chunk) => !sourceId || chunk.sourceId === sourceId);
  const fallbackChunks = sourceId
    ? searchChunks({ ...state, sources: state.sources.filter((source) => source.id === sourceId) }, focusCard ? `${focusCard.prompt} ${focusCard.answer}` : query, 3)
    : [];
  const used = chunks.length ? chunks : fallbackChunks;
  const parts: string[] = [];
  const citations: Citation[] = [];

  if (focusCard) {
    const source = state.sources.find((item) => item.id === focusCard.sourceId);
    parts.push(`当前正在追问的卡片：
题目：${focusCard.prompt}
参考答案：${focusCard.answer}
解析：${focusCard.explanation}
${source ? `来源资料：《${source.title}》` : ''}`);
    if (source) citations.push({ sourceId: source.id, sourceTitle: source.title, quote: focusCard.sourceQuote });
  }

  for (const chunk of used) {
    parts.push(`资料《${chunk.sourceTitle}》${chunk.heading ? ` · ${chunk.heading}` : ''}：
${chunk.text}`);
    if (!citations.some((citation) => citation.sourceId === chunk.sourceId)) {
      citations.push({ sourceId: chunk.sourceId, sourceTitle: chunk.sourceTitle, quote: truncate(chunk.text, 180) });
    }
  }

  return {
    context: truncate(parts.join('\n\n'), 7000),
    citations: citations.slice(0, 4),
    chunks: used,
  };
}

export function localTutorReply(
  state: AppState,
  query: string,
  focusCardId?: string,
  focusSourceId?: string,
): AIResult {
  const focusCard = focusCardId ? state.cards.find((card) => card.id === focusCardId) : undefined;
  const { chunks, citations } = buildTutorContext(state, query, focusCardId, focusSourceId);
  const terms = tokenize(query, 2).slice(0, 3);

  if (!chunks.length && !focusCard) {
    return {
      content: `我在你的资料里没有找到与「${truncate(query, 40)}」直接相关的内容。

你可以试试：
1. 换一个更具体的词，或把相关笔记放进资料库后再问。
2. 在「设置 → AI 导师」接入一个 OpenAI 兼容模型，我就能用通用知识回答，并继续追问检验你的理解。
3. 也可以把这个问题带到 DeepSeek Harness 里直接问我。

当前是**本地引导模式**：我只基于你的资料做检索和提问，不会编造资料里没有的结论。`,
      citations: [],
      local: true,
    };
  }

  const quoteBlocks = chunks
    .slice(0, 3)
    .map((chunk) => `> ${truncate(chunk.text, 220)}\n>\n> ——《${chunk.sourceTitle}》${chunk.heading ? ` · ${chunk.heading}` : ''}`)
    .join('\n\n');

  const term = terms[0] || focusCard?.tags[0] || '这个概念';
  const lines = [
    `我先不急着给结论，先把你和资料的连接找出来。你问的是「${truncate(query, 50)}」，我在资料里找到 ${chunks.length || 1} 处相关段落。`,
    quoteBlocks ? `\n**资料中的相关原文**\n\n${quoteBlocks}` : '',
    `\n**试着回答这三个问题**\n\n1. 这段话里，「${term}」和上下文中的哪个概念发生了关系？\n2. 如果把其中一个条件去掉，结论还成立吗？为什么？\n3. 你能举一个反例，或把它用到自己的学习场景里吗？`,
    focusCard ? `\n**回到这道题**\n\n${focusCard.prompt}\n\n先别翻答案，试着用一句话说出你的解释。` : '',
    `\n当前是**本地引导模式**。接入 AI 后，我可以直接回答、举例，并根据你的回答继续追问；本地模式只做资料检索和问题拆解。`,
  ];
  return {
    content: lines.filter(Boolean).join('\n'),
    citations,
    local: true,
  };
}
