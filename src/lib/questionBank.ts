import { prepareCard } from './cardQuality';
import type { QuestionType } from './types';
import { normalizeAnswer, truncate } from './utils';

export type BankQuestionStatus = 'ready' | 'warning' | 'unsupported';

export interface ParsedBankQuestion {
  id: string;
  number?: number;
  type: QuestionType;
  prompt: string;
  options?: string[];
  correctIndex?: number;
  answer: string;
  explanation: string;
  concept: string;
  section?: string;
  tags: string[];
  status: BankQuestionStatus;
  issue?: string;
}

export interface QuestionBankParseResult {
  questions: ParsedBankQuestion[];
  ready: number;
  warnings: number;
  unsupported: number;
}

export interface ParseQuestionBankOptions {
  tags?: string[];
  defaultConcept?: string;
}

type Section = 'prompt' | 'option' | 'answer' | 'explanation' | 'concept' | 'type';

interface Block {
  heading: string;
  section: string;
  lines: string[];
}

const QUESTION_START_PATTERNS = [
  /^\s*(?:第\s*)?(\d{1,4})\s*[.、．)）:：]\s*(?=\S)/u,
  /^\s*[（(]\s*(\d{1,4})\s*[）)]\s*/u,
  /^\s*【\s*(?:题目|题干)\s*】\s*/u,
  /^\s*题\s*目\s*[:：]\s*/u,
  /^\s*例\s*题?\s*\d*\s*[:：.]\s*/u,
];

const OPTION_PATTERN = /^\s*([A-H])\s*[.、．)）:：]\s*(.*)$/u;
const INLINE_OPTION_PATTERN = /(?:^|[\s，,；;])([A-H])\s*[.、．)）]\s*/gu;
const META_PATTERN = /^\s*(?:【\s*(题型|考点|知识点|答案|正确答案|参考答案|解析|答案解析|试题解析)\s*】|(题型|考点|知识点|答案|正确答案|参考答案|解析|答案解析|试题解析))\s*[:：]?\s*(.*)$/u;

function isQuestionStart(line: string): boolean {
  return QUESTION_START_PATTERNS.some((pattern) => pattern.test(line));
}

const SECTION_HEADING_PATTERN = /^\s*(?:教材正文|例题|典型例题|案例分析|案例|课后练习|课后习题|本章练习|章节练习|练习题|习题|真题|历年真题|自测题|思考题)(?:\s*\d+)?\s*[:：]?\s*$/u;

function splitQuestions(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\u3000/g, ' ').split('\n');
  const blocks: Block[] = [];
  let heading = '';
  let section = '正文';
  let current: Block | null = null;

  const flush = () => {
    if (!current) return;
    const body = current.lines.join('\n').trim();
    if (body) blocks.push({ heading: current.heading, section: current.section, lines: current.lines });
    current = null;
  };

  for (const line of lines) {
    const markdownHeading = line.match(/^#{1,6}\s+(.+)$/u);
    if (markdownHeading) {
      heading = markdownHeading[1].replace(/[#*_`]/g, '').trim().slice(0, 80);
      flush();
      continue;
    }

    if (SECTION_HEADING_PATTERN.test(line)) {
      flush();
      section = line.replace(/[:：\s]/g, '').slice(0, 20) || '正文';
      continue;
    }

    if (isQuestionStart(line)) {
      flush();
      current = { heading, section, lines: [line] };
      continue;
    }

    if (current) current.lines.push(line);
  }
  flush();

  if (!blocks.length && text.trim()) {
    blocks.push({ heading, section, lines });
  }
  return blocks;
}

function optionValue(value: string, options: string[]): void {
  const clean = value.trim();
  if (clean) options.push(clean);
}

function splitInlineOptions(line: string): { prefix: string; options: string[] } | null {
  const matches = [...line.matchAll(INLINE_OPTION_PATTERN)];
  if (matches.length < 2) return null;
  const options: string[] = [];
  const prefix = line.slice(0, matches[0].index ?? 0).trim();
  for (let index = 0; index < matches.length; index += 1) {
    const start = (matches[index].index ?? 0) + matches[index][0].length;
    const end = matches[index + 1]?.index ?? line.length;
    const value = line.slice(start, end).trim();
    if (value) options.push(value);
  }
  if (options.length < 2) return null;
  return { prefix, options };
}

function metaForLine(line: string): { section: Section; value: string } | null {
  const match = line.match(META_PATTERN);
  if (!match) return null;
  const rawKey = (match[1] || match[2] || '').trim();
  const value = (match[3] || '').trim();
  if (/题型/.test(rawKey)) return { section: 'type', value };
  if (/考点|知识点/.test(rawKey)) return { section: 'concept', value };
  if (/答案/.test(rawKey)) return { section: 'answer', value };
  if (/解析/.test(rawKey)) return { section: 'explanation', value };
  return null;
}

function cleanPrompt(prompt: string): string {
  return prompt
    .replace(/^\s*(?:第\s*)?\d{1,4}\s*[.、．)）:：]\s*/u, '')
    .replace(/^\s*[（(]\s*\d{1,4}\s*[）)]\s*/u, '')
    .replace(/^\s*【\s*(?:题目|题干)\s*】\s*/u, '')
    .replace(/^\s*题\s*目\s*[:：]\s*/u, '')
    .replace(/^\s*判断\s*[:：]\s*/u, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function typeLabel(type: QuestionType): string {
  if (type === 'choice') return '选择';
  if (type === 'cloze') return '填空';
  if (type === 'explain') return '解释';
  return '简答/回忆';
}

function normalizeOption(value: string): string {
  return normalizeAnswer(value).replace(/^[a-h]/, '');
}

function answerLetters(answer: string): string[] {
  const cleaned = answer
    .replace(/^[（(【\[]|[）)】\]]$/g, ' ')
    .replace(/答案|正确答案|参考答案|选项|项|为|是/g, ' ')
    .trim();
  const letters = cleaned.match(/[A-H]/g) ?? [];
  return [...new Set(letters.map((letter) => letter.toUpperCase()))];
}

function pickChoiceIndex(answer: string, options: string[]): { index?: number; multi: boolean } {
  const letters = answerLetters(answer);
  if (letters.length > 1) return { multi: true };
  if (letters.length === 1) {
    const index = letters[0].charCodeAt(0) - 65;
    if (index >= 0 && index < options.length) return { multi: false, index };
  }
  const cleaned = normalizeOption(answer);
  const exact = options.findIndex((option) => normalizeOption(option) === cleaned);
  if (exact >= 0) return { multi: false, index: exact };
  const partial = options.findIndex((option) => {
    const normalized = normalizeOption(option);
    return normalized.length >= 2 && (cleaned.includes(normalized) || normalized.includes(cleaned));
  });
  if (partial >= 0) return { multi: false, index: partial };
  return { multi: false };
}

function parseBlock(block: Block, index: number, options: ParseQuestionBankOptions): ParsedBankQuestion {
  let section: Section = 'prompt';
  const promptLines: string[] = [];
  const optionValues: string[] = [];
  const answerLines: string[] = [];
  const explanationLines: string[] = [];
  const conceptLines: string[] = [];
  const typeLines: string[] = [];

  for (const raw of block.lines) {
    const line = raw.trim();
    if (!line) continue;

    const meta = metaForLine(line);
    if (meta) {
      section = meta.section;
      if (meta.value) {
        if (section === 'type') typeLines.push(meta.value);
        else if (section === 'concept') conceptLines.push(meta.value);
        else if (section === 'answer') answerLines.push(meta.value);
        else if (section === 'explanation') explanationLines.push(meta.value);
      }
      continue;
    }

    const inline = splitInlineOptions(line);
    if (inline) {
      if (inline.prefix) promptLines.push(inline.prefix);
      optionValues.push(...inline.options);
      section = 'option';
      continue;
    }

    const optionMatch = line.match(OPTION_PATTERN);
    if (optionMatch) {
      optionValue(optionMatch[2], optionValues);
      section = 'option';
      continue;
    }

    if (section === 'option' && optionValues.length) {
      optionValues[optionValues.length - 1] = `${optionValues[optionValues.length - 1]} ${line}`.trim();
      continue;
    }

    if (section === 'answer') answerLines.push(line);
    else if (section === 'explanation') explanationLines.push(line);
    else if (section === 'concept') conceptLines.push(line);
    else if (section === 'type') typeLines.push(line);
    else promptLines.push(line);
  }

  let answerText = answerLines.join('\n').trim();
  let explanationText = explanationLines.join('\n').trim();

  // Some books put "答案：C 解析：……" on one line.
  if (answerText) {
    const inlineExplanation = answerText.match(/^([\s\S]*?)\s*(?:解析|答案解析|试题解析)\s*[:：]?\s*([\s\S]*)$/u);
    if (inlineExplanation) {
      answerText = inlineExplanation[1].trim();
      if (!explanationText) explanationText = inlineExplanation[2].trim();
    }
  }

  const typeText = typeLines.join(' ').trim();
  const rawPrompt = promptLines.join('\n');
  const prompt = cleanPrompt(rawPrompt);
  let parsedOptions = optionValues.map((value) => value.trim()).filter(Boolean);

  const wantsMulti = /多选|多项选择|不定项/u.test(typeText);
  const wantsJudge = /判断/u.test(typeText) || /判断\s*[:：]/u.test(rawPrompt);
  const wantsCloze = /填空/u.test(typeText);
  const wantsOpen = /简答|论述|案例|分析|名词解释|材料/u.test(typeText);
  const inferredChoice = parsedOptions.length >= 2;

  if (wantsJudge && parsedOptions.length === 0) {
    parsedOptions = ['正确', '错误'];
  }

  let type: QuestionType = 'choice';
  if (wantsCloze) type = 'cloze';
  else if (wantsMulti) type = 'choice';
  else if (wantsOpen) type = 'recall';
  else if (inferredChoice || wantsJudge) type = 'choice';
  else type = 'recall';

  const concept = truncate(
    (conceptLines.join(' ').replace(/^[#\s]+/, '').trim() || block.heading || options.defaultConcept || '未分类').replace(/\s+/g, ' '),
    80,
  );
  const baseTags = [...new Set([...(options.tags ?? []), typeLabel(type)])];

  if (!prompt) {
    return {
      id: `bank-${index + 1}`,
      type,
      prompt: '',
      options: parsedOptions.length ? parsedOptions : undefined,
      answer: answerText,
      explanation: explanationText,
      concept,
      tags: baseTags,
      status: 'warning',
      issue: '没有识别到题干。请确认每道题以“1.”或“（1）”开头。',
    };
  }

  if (wantsMulti) {
    return {
      id: `bank-${index + 1}`,
      type,
      prompt,
      options: parsedOptions.length ? parsedOptions : undefined,
      answer: answerText,
      explanation: explanationText,
      concept,
      tags: [...new Set([...baseTags, '多选'])],
      status: 'unsupported',
      issue: '多选/不定项暂未支持。可以先拆成单选，或等下一步更新。',
    };
  }

  if (type === 'choice') {
    if (parsedOptions.length < 2) {
      return {
        id: `bank-${index + 1}`,
        type,
        prompt,
        options: parsedOptions.length ? parsedOptions : undefined,
        answer: answerText,
        explanation: explanationText,
        concept,
        tags: baseTags,
        status: 'warning',
        issue: '选择题至少要有两个选项。',
      };
    }
    if (!answerText) {
      return {
        id: `bank-${index + 1}`,
        type,
        prompt,
        options: parsedOptions,
        answer: '',
        explanation: explanationText,
        concept,
        tags: baseTags,
        status: 'warning',
        issue: '没有识别到“答案：X”。',
      };
    }

    const picked = pickChoiceIndex(answerText, parsedOptions);
    if (picked.multi) {
      return {
        id: `bank-${index + 1}`,
        type,
        prompt,
        options: parsedOptions,
        answer: answerText,
        explanation: explanationText,
        concept,
        tags: [...new Set([...baseTags, '多选'])],
        status: 'unsupported',
        issue: '答案里有多个选项，当前先按多选处理；第一版暂不支持多选。',
      };
    }
    if (picked.index === undefined) {
      return {
        id: `bank-${index + 1}`,
        type,
        prompt,
        options: parsedOptions,
        answer: answerText,
        explanation: explanationText,
        concept,
        tags: baseTags,
        status: 'warning',
        issue: '答案既不是 A–H 字母，也没有匹配到选项原文。',
      };
    }
    return {
      id: `bank-${index + 1}`,
      type,
      prompt,
      options: parsedOptions,
      correctIndex: picked.index,
      answer: parsedOptions[picked.index],
      explanation: explanationText,
      concept,
      tags: [...new Set([...baseTags, wantsJudge ? '判断' : '单选'])],
      status: 'ready',
    };
  }

  if (!answerText) {
    return {
      id: `bank-${index + 1}`,
      type,
      prompt,
      options: parsedOptions.length ? parsedOptions : undefined,
      answer: '',
      explanation: explanationText,
      concept,
      tags: baseTags,
      status: 'warning',
      issue: '没有识别到答案。',
    };
  }

  if (type === 'cloze') {
    let clozePrompt = prompt;
    if (!/\{\{c1::[\s\S]*?\}\}/u.test(clozePrompt)) {
      const blank = /_{2,}|（\s*）|\(\s*\)/u;
      if (blank.test(clozePrompt)) {
        clozePrompt = clozePrompt.replace(blank, `{{c1::${answerText}}}`);
      } else {
        clozePrompt = `${clozePrompt} {{c1::${answerText}}}`;
      }
    }
    return {
      id: `bank-${index + 1}`,
      type,
      prompt: clozePrompt,
      answer: answerText,
      explanation: explanationText,
      concept,
      tags: [...new Set([...baseTags, '填空'])],
      status: 'ready',
    };
  }

  return {
    id: `bank-${index + 1}`,
    type,
    prompt,
    answer: answerText,
    explanation: explanationText,
    concept,
    tags: [...new Set([...baseTags, wantsOpen ? '简答' : '回忆'])],
    status: 'ready',
  };
}

function extractQuestionNumber(line: string): number | undefined {
  const value = line
    .match(/^\s*(?:第\s*)?(\d{1,4})\s*[.、．)）:：]/u)?.[1]
    ?? line.match(/^\s*[（(]\s*(\d{1,4})\s*[）)]/u)?.[1];
  if (!value) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

export function parseQuestionBank(text: string, options: ParseQuestionBankOptions = {}): QuestionBankParseResult {
  const blocks = splitQuestions(text);
  const questions = blocks
    .map((block, index) => {
      const parsed = parseBlock(block, index, options);
      const section = block.section !== '正文' ? block.section : undefined;
      const prepared = prepareCard(parsed);
      const question = {
        ...parsed,
        type: prepared.type,
        prompt: prepared.prompt,
        answer: prepared.answer,
        options: prepared.options,
        correctIndex: prepared.correctIndex,
      };
      if (parsed.status === 'ready' && prepared.blocking) {
        return {
          ...question,
          status: 'warning' as const,
          issue: prepared.issues.join('；') || '题目质量检查未通过',
          number: extractQuestionNumber(block.lines[0] ?? ''),
          section,
          tags: section ? [...new Set([...question.tags, section])] : question.tags,
        };
      }
      return {
        ...question,
        number: extractQuestionNumber(block.lines[0] ?? ''),
        section,
        tags: section ? [...new Set([...question.tags, section])] : question.tags,
      };
    })
    .filter((question) => question.prompt || question.issue);
  return {
    questions,
    ready: questions.filter((question) => question.status === 'ready').length,
    warnings: questions.filter((question) => question.status === 'warning').length,
    unsupported: questions.filter((question) => question.status === 'unsupported').length,
  };
}

interface AnswerEntry {
  answer: string;
  explanation: string;
}

export type BookAnswerMode = 'global' | 'per-chapter' | 'inline';

export interface BookChapterResult {
  title: string;
  questions: number;
  matched: number;
  missing: number;
  sequenceIssues: string[];
}

export interface BookQuestionBankResult extends QuestionBankParseResult {
  chapters: BookChapterResult[];
  answerMode: BookAnswerMode;
  answerSection: boolean;
  matched: number;
  missing: number;
  bookWarnings: string[];
}

interface ChapterLayout {
  title: string;
  questionText: string;
  answerText: string;
}

interface BookLayout {
  answerMode: BookAnswerMode;
  chapters: ChapterLayout[];
}

const ANSWER_HEADING_PATTERN = /^\s*(?:参考答案|答案与解析|参考答案及解析|答案及解析|试题答案|答案部分|答案全解)\s*[:：]?\s*$/u;

function findAnswerLine(text: string): number {
  const lines = text.split('\n');
  return lines.findIndex((line) => ANSWER_HEADING_PATTERN.test(line));
}

function analyzeBook(text: string): BookLayout {
  const segments = splitBookChapters(text);
  const withAnswer = segments.map((segment) => findAnswerLine(segment.text));
  const answeredChapters = withAnswer.filter((line) => line >= 0).length;

  if (answeredChapters === 0) {
    return {
      answerMode: 'inline',
      chapters: segments.map((segment) => ({ title: segment.title, questionText: segment.text, answerText: '' })),
    };
  }

  if (answeredChapters >= 2) {
    return {
      answerMode: 'per-chapter',
      chapters: segments.map((segment, index) => {
        const answerLine = withAnswer[index];
        if (answerLine < 0) return { title: segment.title, questionText: segment.text, answerText: '' };
        const lines = segment.text.split('\n');
        return {
          title: segment.title,
          questionText: lines.slice(0, answerLine).join('\n'),
          answerText: lines.slice(answerLine + 1).join('\n'),
        };
      }),
    };
  }

  const lines = text.replace(/\r\n?/g, '\n').replace(/\u3000/g, ' ').split('\n');
  const answerLine = lines.findIndex((line) => ANSWER_HEADING_PATTERN.test(line));
  if (answerLine < 0) {
    return {
      answerMode: 'inline',
      chapters: segments.map((segment) => ({ title: segment.title, questionText: segment.text, answerText: '' })),
    };
  }

  const questionText = lines.slice(0, answerLine).join('\n');
  const answerText = lines.slice(answerLine + 1).join('\n');
  return {
    answerMode: 'global',
    chapters: splitBookChapters(questionText).map((segment) => ({
      title: segment.title,
      questionText: segment.text,
      answerText,
    })),
  };
}

function splitBookChapters(text: string): Array<{ title: string; text: string }> {
  const lines = text.split('\n');
  const heading = /^\s*(?:第[一二三四五六七八九十百千0-9]+[章篇部]|专题[一二三四五六七八九十0-9]+|Chapter\s+\d+).*$/iu;
  const chapters: Array<{ title: string; text: string }> = [];
  let title = '全书';
  let buffer: string[] = [];

  const flush = () => {
    const body = buffer.join('\n').trim();
    if (body) chapters.push({ title, text: buffer.join('\n') });
    buffer = [];
  };

  for (const line of lines) {
    if (heading.test(line)) {
      flush();
      title = line.replace(/[#*_`]/g, '').trim().slice(0, 80);
    }
    buffer.push(line);
  }
  flush();
  return chapters.length ? chapters : [{ title: '全书', text }];
}

function cleanAnswerText(value: string): string {
  return value
    .replace(/^[（(【\[]|[）)】\]]$/g, ' ')
    .replace(/\s*(?:解析|答案解析|试题解析)\s*[:：]?[\s\S]*$/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAnswerEntry(text: string): AnswerEntry | null {
  const value = text.trim();
  if (!value) return null;
  let answer = '';
  let explanation = '';

  const answerMatch = value.match(/(?:【答案】|答案\s*[:：])\s*([^\n【]{1,160})/u);
  if (answerMatch) {
    answer = cleanAnswerText(answerMatch[1]);
    const rest = value.slice((answerMatch.index ?? 0) + answerMatch[0].length);
    const explanationMatch = rest.match(/(?:【解析】|解析\s*[:：])\s*([\s\S]*)$/u);
    if (explanationMatch) explanation = explanationMatch[1].trim();
  } else {
    const first = value.match(/^\s*([A-H]{1,8}|正确|错误|对|错|√|×)(?=\s|$|[,，;；、。])/u);
    if (first) answer = first[1].trim();
  }

  if (!explanation) {
    const explanationMatch = value.match(/(?:【解析】|解析\s*[:：])\s*([\s\S]*)$/u);
    if (explanationMatch) explanation = explanationMatch[1].trim();
  }
  if (!answer) return null;
  return { answer, explanation };
}

function parseAnswerKey(text: string): { entries: Map<number, AnswerEntry>; warnings: string[] } {
  const entries = new Map<number, AnswerEntry>();
  const warnings: string[] = [];
  const lines = text.replace(/\r\n?/g, '\n').replace(/\u3000/g, ' ').split('\n');

  const add = (number: number, entry: AnswerEntry) => {
    const existing = entries.get(number);
    if (!existing) {
      entries.set(number, entry);
      return;
    }
    if (!existing.answer && entry.answer) existing.answer = entry.answer;
    if (!existing.explanation && entry.explanation) existing.explanation = entry.explanation;
  };

  // 1-5 CDABA / 1—5：C D A B A
  const rangePattern = /(\d{1,4})\s*[-~—－至]\s*(\d{1,4})\s*[:：]?\s*([A-H](?:\s*[、,，]?\s*[A-H])*)/gu;
  for (const match of text.matchAll(rangePattern)) {
    const start = Number(match[1]);
    const end = Number(match[2]);
    const letters = (match[3].match(/[A-H]/gu) ?? []).map((letter) => letter.toUpperCase());
    const count = end - start + 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || count < 1 || letters.length < count) {
      warnings.push(`答案区间 ${match[1]}–${match[2]} 的字母数量不够，已跳过。`);
      continue;
    }
    for (let offset = 0; offset < count; offset += 1) add(start + offset, { answer: letters[offset], explanation: '' });
  }

  // 1.C 2.A 3.B (one or more per line)
  const pairPattern = /(?<!\d)(\d{1,4})\s*[.、．:：]\s*([A-H]{1,8})(?=\s|$|[,，;；、])/gu;
  for (const match of text.matchAll(pairPattern)) {
    add(Number(match[1]), { answer: match[2].toUpperCase(), explanation: '' });
  }

  // 1 A / 1 A 2 B (space-separated answer keys)
  const spacePairPattern = /(?<!\d)(\d{1,4})\s+([A-H]{1,8})(?=\s|$|[,，;；、])/gu;
  for (const match of text.matchAll(spacePairPattern)) {
    add(Number(match[1]), { answer: match[2].toUpperCase(), explanation: '' });
  }

  // Blocks where each answer/explanation starts with a number.
  let current: { number: number; lines: string[] } | null = null;
  const flush = () => {
    if (!current) return;
    const body = current.lines.join('\n').trim();
    const entry = parseAnswerEntry(body);
    if (entry) add(current.number, entry);
    else if (body) add(current.number, { answer: body.replace(/\s+/g, ' ').trim(), explanation: '' });
    current = null;
  };
  for (const line of lines) {
    const start = line.match(/^\s*(\d{1,4})\s*[.、．:：]\s*(.*)$/u);
    if (start) {
      flush();
      current = { number: Number(start[1]), lines: [start[2] ?? ''] };
      continue;
    }
    if (current) current.lines.push(line);
  }
  flush();

  return { entries, warnings };
}

function applyBookAnswer(question: ParsedBankQuestion, entry: AnswerEntry): ParsedBankQuestion {
  const explanation = entry.explanation || question.explanation;
  if (question.type === 'choice') {
    const options = question.options ?? [];
    const picked = pickChoiceIndex(entry.answer, options);
    if (picked.multi) {
      return { ...question, status: 'unsupported', issue: '答案对应到多选，当前先不支持多选。' };
    }
    if (picked.index === undefined) {
      return { ...question, status: 'warning', issue: `答案“${entry.answer}”无法对应到选项。` };
    }
    return {
      ...question,
      options,
      correctIndex: picked.index,
      answer: options[picked.index],
      explanation,
      status: 'ready',
      issue: undefined,
    };
  }

  if (!entry.answer) return { ...question, status: 'warning', issue: '答案区没有给出这道题的答案。' };
  if (question.type === 'cloze' && !/\{\{c1::[\s\S]*?\}\}/u.test(question.prompt)) {
    const blank = /_{2,}|（\s*）|\(\s*\)/u;
    const prompt = blank.test(question.prompt)
      ? question.prompt.replace(blank, `{{c1::${entry.answer}}}`)
      : `${question.prompt} {{c1::${entry.answer}}}`;
    return { ...question, prompt, answer: entry.answer, explanation, status: 'ready', issue: undefined };
  }
  return { ...question, answer: entry.answer, explanation, status: 'ready', issue: undefined };
}

function checkSequence(questions: ParsedBankQuestion[]): string[] {
  const issues: string[] = [];
  const numbers = questions.map((question) => question.number);
  const present = numbers.filter((number): number is number => number !== undefined);
  const counts = new Map<number, number>();
  for (const number of present) counts.set(number, (counts.get(number) ?? 0) + 1);
  for (const [number, count] of counts) {
    if (count > 1) issues.push(`题号 ${number} 重复出现 ${count} 次`);
  }
  for (let index = 1; index < present.length; index += 1) {
    const previous = present[index - 1];
    const current = present[index];
    if (current > previous + 1) issues.push(`题号 ${previous} 之后跳到 ${current}`);
    if (current < previous) issues.push(`题号顺序在 ${previous} 之后回退到 ${current}`);
  }
  if (!present.length && questions.length) issues.push('这一章没有识别到题号');
  return issues;
}

export function parseBookQuestionBank(text: string, options: ParseQuestionBankOptions = {}): BookQuestionBankResult {
  const layout = analyzeBook(text);
  const all: ParsedBankQuestion[] = [];
  const chapters: BookChapterResult[] = [];
  const bookWarnings: string[] = [];

  const chapterData = layout.chapters.map((chapter) => {
    const parsed = parseQuestionBank(chapter.questionText, { ...options, defaultConcept: chapter.title });
    const questions = parsed.questions.filter((question) => question.number !== undefined || (question.options?.length ?? 0) > 0);
    return { chapter, questions };
  });

  if (layout.answerMode === 'inline') {
    bookWarnings.push('没有找到独立的“参考答案/答案与解析”区，已按题目后紧跟答案的格式解析。');
    for (const { chapter, questions } of chapterData) {
      const sequenceIssues = checkSequence(questions);
      for (const issue of sequenceIssues) bookWarnings.push(`${chapter.title}：${issue}`);
      all.push(...questions);
      chapters.push({
        title: chapter.title,
        questions: questions.length,
        matched: questions.filter((question) => question.status === 'ready').length,
        missing: questions.filter((question) => question.status !== 'ready').length,
        sequenceIssues,
      });
    }
    return {
      questions: all,
      ready: all.filter((question) => question.status === 'ready').length,
      warnings: all.filter((question) => question.status === 'warning').length,
      unsupported: all.filter((question) => question.status === 'unsupported').length,
      chapters,
      answerMode: 'inline',
      answerSection: false,
      matched: all.filter((question) => question.status === 'ready').length,
      missing: all.filter((question) => question.status !== 'ready').length,
      bookWarnings,
    };
  }

  const globalAnswers = layout.answerMode === 'global'
    ? parseAnswerKey(layout.chapters[0]?.answerText ?? '')
    : null;
  if (globalAnswers) bookWarnings.push(...globalAnswers.warnings);
  bookWarnings.push(layout.answerMode === 'global' ? '使用全书统一答案区。' : '按章使用各自的答案区。');

  const globalCounts = new Map<number, number>();
  if (layout.answerMode === 'global') {
    for (const { questions } of chapterData) {
      for (const question of questions) {
        if (question.number === undefined) continue;
        globalCounts.set(question.number, (globalCounts.get(question.number) ?? 0) + 1);
      }
    }
  }
  const globalDuplicates = new Set(
    [...globalCounts.entries()].filter(([, count]) => count > 1).map(([number]) => number),
  );
  if (globalDuplicates.size) {
    bookWarnings.push('检测到跨章重复题号；为避免答案串章，重复题号已标为需修正，请按章拆分后导入。');
  }

  for (const { chapter, questions } of chapterData) {
    const answerMap = layout.answerMode === 'per-chapter'
      ? parseAnswerKey(chapter.answerText)
      : globalAnswers;
    if (layout.answerMode === 'per-chapter') bookWarnings.push(...answerMap?.warnings ?? []);
    const sequenceIssues = checkSequence(questions);
    for (const issue of sequenceIssues) bookWarnings.push(`${chapter.title}：${issue}`);

    const localCounts = new Map<number, number>();
    for (const question of questions) {
      if (question.number === undefined) continue;
      localCounts.set(question.number, (localCounts.get(question.number) ?? 0) + 1);
    }
    const localDuplicates = new Set(
      [...localCounts.entries()].filter(([, count]) => count > 1).map(([number]) => number),
    );

    let matched = 0;
    let missing = 0;
    for (const question of questions) {
      const number = question.number;
      if (number !== undefined && (globalDuplicates.has(number) || localDuplicates.has(number))) {
        all.push({ ...question, status: 'warning', issue: `题号 ${number} 重复，无法确定答案属于哪一题。` });
        missing += 1;
        continue;
      }
      const entry = number !== undefined ? answerMap?.entries.get(number) : undefined;
      if (entry) {
        const merged = applyBookAnswer(question, entry);
        all.push(merged);
        if (merged.status === 'ready') matched += 1;
        else missing += 1;
      } else {
        all.push({ ...question, status: 'warning', issue: `答案区没有找到第 ${number ?? '?'} 题的答案。` });
        missing += 1;
      }
    }
    chapters.push({ title: chapter.title, questions: questions.length, matched, missing, sequenceIssues });
  }

  return {
    questions: all,
    ready: all.filter((question) => question.status === 'ready').length,
    warnings: all.filter((question) => question.status === 'warning').length,
    unsupported: all.filter((question) => question.status === 'unsupported').length,
    chapters,
    answerMode: layout.answerMode,
    answerSection: true,
    matched: all.filter((question) => question.status === 'ready').length,
    missing: all.filter((question) => question.status !== 'ready').length,
    bookWarnings,
  };
}
