import type { QuestionType } from './types';
import { normalizeAnswer } from './utils';

export interface CardQualityInput {
  type: QuestionType;
  prompt: string;
  answer: string;
  options?: string[];
  correctIndex?: number;
}

export interface CardQualityResult {
  type: QuestionType;
  prompt: string;
  answer: string;
  options?: string[];
  correctIndex?: number;
  issues: string[];
  blocking: boolean;
}

const ANSWER_META = /(?:^|\n)\s*(?:【\s*(?:答案|正确答案|参考答案|解析|答案解析|考点)\s*】|(?:答案|正确答案|参考答案|解析|答案解析|考点)\s*[:：])\s*[\s\S]*$/u;

function cleanPrompt(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/^\s*(?:【\s*(?:题目|题干)\s*】|题目\s*[:：])\s*/u, '')
    .replace(ANSWER_META, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanAnswer(value: string): string {
  return value
    .replace(/^\s*(?:【\s*答案\s*】|答案\s*[:：]|正确答案\s*[:：]|参考答案\s*[:：])\s*/u, '')
    .trim();
}

function maskText(text: string, value: string): string {
  const normalized = normalizeAnswer(value);
  if (normalized.length < 2) return text;
  try {
    const pattern = new RegExp(value.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    return text.replace(pattern, '〔答案已隐藏〕');
  } catch {
    return text;
  }
}

export function prepareCard(input: CardQualityInput): CardQualityResult {
  const issues: string[] = [];
  let type = input.type;
  let prompt = cleanPrompt(input.prompt);
  let answer = cleanAnswer(input.answer);
  let options = input.options?.map((option) => option.trim()).filter(Boolean);
  let correctIndex = input.correctIndex;
  let blocking = false;

  // A cloze marker is authoritative even if the imported type was mis-detected.
  if (/\{\{c1::[\s\S]*?\}\}/u.test(prompt)) type = 'cloze';

  if (type === 'choice') {
    if (!options || options.length < 2) {
      issues.push('选择题缺少有效选项');
      blocking = true;
    } else {
      if (correctIndex === undefined || !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) {
        const letter = answer.trim().match(/^([A-H])(?:\s|$)/i);
        if (letter) correctIndex = letter[1].toUpperCase().charCodeAt(0) - 65;
        if (correctIndex === undefined || correctIndex < 0 || correctIndex >= options.length) {
          const normalized = normalizeAnswer(answer);
          correctIndex = options.findIndex((option) => normalizeAnswer(option) === normalized);
        }
      }
      if (correctIndex === undefined || correctIndex < 0 || correctIndex >= options.length) {
        issues.push('答案无法对应到任何一个选项');
        blocking = true;
      } else {
        // A choice prompt can legitimately mention the concept that is the
        // correct option ("以下哪项是宪法？" -> "宪法"). Do not treat that as
        // a leak; only explicit answer metadata is removed by cleanPrompt.
        answer = options[correctIndex];
      }
    }
  } else if (type === 'cloze') {
    const blanks = [...prompt.matchAll(/\{\{c1::([\s\S]*?)\}\}/gu)].map((match) => match[1].trim()).filter(Boolean);
    if (!blanks.length) {
      const blank = /_{2,}|（\s*）|\(\s*\)/u;
      if (blank.test(prompt) && answer) {
        prompt = prompt.replace(blank, `{{c1::${answer}}}`);
        issues.push('填空标记缺失，已按答案补上');
      } else {
        issues.push('填空题没有空格或 {{c1::答案}} 标记');
        blocking = true;
      }
    }
    const nextBlanks = [...prompt.matchAll(/\{\{c1::([\s\S]*?)\}\}/gu)].map((match) => match[1].trim()).filter(Boolean);
    if (nextBlanks.length) {
      if (answer && !nextBlanks.some((blank) => normalizeAnswer(blank) === normalizeAnswer(answer))) {
        issues.push('答案与填空内容不一致，已采用填空内容');
      }
      answer = nextBlanks[0];
      const withoutBlanks = prompt.replace(/\{\{c1::[\s\S]*?\}\}/gu, '');
      if (answer.length >= 2 && normalizeAnswer(withoutBlanks).includes(normalizeAnswer(answer))) {
        prompt = maskText(prompt, answer);
        issues.push('空格外仍出现答案，已隐藏');
        blocking = true;
      }
    }
  } else {
    if (answer.length >= 3 && normalizeAnswer(prompt).includes(normalizeAnswer(answer))) {
      prompt = maskText(prompt, answer);
      issues.push('题干包含答案，已隐藏');
      blocking = true;
    }
  }

  if (!prompt.trim()) {
    issues.push('题干为空');
    blocking = true;
  }
  if (!answer.trim()) {
    issues.push('答案为空');
    blocking = true;
  }

  return { type, prompt, answer, options, correctIndex, issues, blocking };
}
