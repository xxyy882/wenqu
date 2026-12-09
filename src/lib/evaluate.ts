import type { AutoGrade, Card, Confidence, Rating } from './types';
import { charBigrams, keyPhrases, normalizeAnswer, phraseMatches } from './utils';

export function stripCloze(prompt: string, revealed = false): string {
  return prompt.replace(/\{\{c1::(.*?)\}\}/g, (_match, answer: string) => (revealed ? answer : '____'));
}

export function clozeAnswer(prompt: string): string {
  return prompt.match(/\{\{c1::(.*?)\}\}/)?.[1] ?? '';
}

export function hasCloze(prompt: string): boolean {
  return /\{\{c1::.*?\}\}/.test(prompt);
}

export function evaluateCard(card: Card, response: string, selectedIndex?: number): AutoGrade {
  const trimmed = response.trim();
  if (card.type === 'choice') {
    if (selectedIndex === undefined || selectedIndex < 0) {
      return { verdict: 'blank', score: 0, matched: [], missing: [], note: '还没有选择答案。' };
    }
    const correct = selectedIndex === card.correctIndex;
    return {
      verdict: correct ? 'correct' : 'incorrect',
      score: correct ? 1 : 0,
      matched: correct ? [card.options?.[card.correctIndex ?? 0] ?? card.answer] : [],
      missing: correct ? [] : [card.options?.[card.correctIndex ?? 0] ?? card.answer],
      note: correct ? '选项正确。再读一遍解析，确认你是真的理解，而不是排除法猜中。' : '选项不正确。先看正确答案，再找出自己混淆的那个概念。',
    };
  }

  if (!trimmed) {
    return { verdict: 'blank', score: 0, matched: [], missing: keyPhrases(card.answer, 6), note: '还没有作答。直接看答案也算一次学习，但先试着回忆会更有效。' };
  }

  const normalized = normalizeAnswer(trimmed);
  const expected = normalizeAnswer(card.answer);

  if (card.type === 'cloze') {
    const alternatives = card.answer
      .split(/[|｜/、]/)
      .map((part) => normalizeAnswer(part))
      .filter(Boolean);
    const exact = alternatives.some((alternative) => alternative === normalized || (alternative.length >= 2 && normalized.includes(alternative)));
    if (exact) {
      return { verdict: 'correct', score: 1, matched: [card.answer], missing: [], note: '填对了。注意答案在句子里的作用，而不只是记住这个词。' };
    }
    return {
      verdict: expected && (normalized.includes(expected) || expected.includes(normalized)) ? 'partial' : 'incorrect',
      score: 0,
      matched: [],
      missing: [card.answer],
      note: '和参考答案不完全一致。先看答案，再把整句话读一遍。',
    };
  }

  const phrases = keyPhrases(card.answer, 12);
  const matched = phrases.filter((phrase) => phraseMatches(phrase, trimmed));
  const missing = phrases.filter((phrase) => !matched.includes(phrase)).slice(0, 8);
  const coverage = phrases.length ? matched.length / phrases.length : 0;
  const answerBigrams = charBigrams(card.answer);
  const responseBigrams = new Set(charBigrams(trimmed));
  const bigramHits = answerBigrams.filter((bigram) => responseBigrams.has(bigram)).length;
  const bigramCoverage = answerBigrams.length ? bigramHits / answerBigrams.length : 0;
  const lengthRatio = Math.min(1, normalized.length / Math.max(10, expected.length));
  let score = coverage * 0.55 + bigramCoverage * 0.3 + lengthRatio * 0.15;

  if (normalized.length < 4 && expected.length > 8) score = Math.min(score, 0.12);
  if (expected && (normalized === expected || normalized.includes(expected))) score = 1;

  const verdict = score >= 0.49 ? 'correct' : score >= 0.24 ? 'partial' : 'incorrect';
  return {
    verdict,
    score: Math.round(score * 100) / 100,
    matched,
    missing,
    note:
      verdict === 'correct'
        ? '覆盖了大部分关键点。对照答案，看看有没有表述上的偏差。'
        : verdict === 'partial'
          ? '抓住了一部分，但还缺关键环节。下面标出了参考答案里的要点。'
          : '这次提取没有成功。先读答案，再试着用自己的话复述一遍。',
  };
}

export function suggestRating(grade: AutoGrade, card: Card, confidence: Confidence | null, elapsedSec: number): Rating {
  if (grade.verdict === 'blank') return 1;
  if (card.type === 'choice') {
    if (grade.verdict !== 'correct') return 1;
    return elapsedSec < 8 && confidence === 3 ? 4 : 3;
  }
  if (grade.verdict === 'correct') {
    return grade.score >= 0.92 && elapsedSec < 12 && confidence === 3 ? 4 : 3;
  }
  if (grade.verdict === 'partial') return 2;
  return 1;
}

export function ratingLabel(rating: Rating): string {
  if (rating === 1) return '忘记了';
  if (rating === 2) return '有点难';
  if (rating === 3) return '想起来了';
  return '太简单';
}

export function ratingHint(rating: Rating): string {
  if (rating === 1) return '几乎没有想起来';
  if (rating === 2) return '想起来一部分，很费力';
  if (rating === 3) return '基本完整地想起来';
  return '毫不费力，答案太简单';
}

export function verdictTitle(grade: AutoGrade): string {
  if (grade.verdict === 'correct') return '这次提取成功';
  if (grade.verdict === 'partial') return '抓住了一部分';
  if (grade.verdict === 'blank') return '先看答案，再回来';
  return '这次没有提取成功';
}

export function confidenceLabel(confidence: Confidence | null): string {
  if (confidence === 1) return '凭感觉';
  if (confidence === 2) return '不确定';
  if (confidence === 3) return '有把握';
  return '未估计';
}
