import { retrievability } from './fsrs';
import type {
  AppState,
  Card,
  Concept,
  Confidence,
  Rating,
  ReviewEvent,
  SearchHit,
  Source,
  SourceChunk,
  AutoVerdict,
} from './types';
import {
  addDays,
  clamp,
  daysBetween,
  keyPhrases,
  localDateKey,
  startOfDay,
  startOfWeek,
  tokenize,
  truncate,
} from './utils';

export function getSource(state: AppState, id: string | undefined): Source | undefined {
  return state.sources.find((source) => source.id === id);
}

export function getConcept(state: AppState, id: string | undefined): Concept | undefined {
  return state.concepts.find((concept) => concept.id === id);
}

export function getCard(state: AppState, id: string | undefined): Card | undefined {
  return state.cards.find((card) => card.id === id);
}

export function getConceptCards(state: AppState, conceptId: string): Card[] {
  return state.cards.filter((card) => card.conceptId === conceptId);
}

export function getSourceCards(state: AppState, sourceId: string): Card[] {
  return state.cards.filter((card) => card.sourceId === sourceId);
}

export function getSourceConcepts(state: AppState, sourceId: string): Concept[] {
  return state.concepts.filter((concept) => concept.sourceId === sourceId);
}

export function isNewCard(card: Card): boolean {
  return card.memory.reps === 0 || card.memory.state === 0;
}

export function isDueCard(card: Card, now: Date = new Date()): boolean {
  if (card.suspended || isNewCard(card)) return false;
  return new Date(card.memory.dueAt).getTime() <= now.getTime();
}

export function isUpcomingCard(card: Card, now: Date = new Date()): boolean {
  if (card.suspended || isNewCard(card)) return false;
  return new Date(card.memory.dueAt).getTime() > now.getTime();
}

export function isLeechCard(card: Card): boolean {
  return card.stats.again >= 4 || card.memory.lapses >= 3;
}

export function getCardMastery(card: Card, now: Date = new Date()): number {
  if (card.suspended || card.memory.reps === 0 || card.stats.attempts === 0) return 0;
  const recall = retrievability(card.memory, now);
  const stability = Math.max(0, card.memory.stability);
  const strength = clamp(Math.log1p(stability) / Math.log1p(90), 0, 1);
  const accuracy = card.stats.attempts > 0 ? card.stats.correct / card.stats.attempts : 0;
  return clamp(100 * recall * (0.35 + 0.65 * strength) * (0.85 + 0.15 * accuracy), 0, 100);
}

export function getConceptMastery(concept: Concept, state: AppState, now: Date = new Date()): number {
  const cards = getConceptCards(state, concept.id).filter((card) => !card.suspended);
  if (!cards.length) return 0;
  const total = cards.reduce((sum, card) => sum + getCardMastery(card, now), 0);
  return total / cards.length;
}

export function getConceptDueCount(concept: Concept, state: AppState, now: Date = new Date()): number {
  return getConceptCards(state, concept.id).filter((card) => isDueCard(card, now)).length;
}

export function getConceptNewCount(concept: Concept, state: AppState): number {
  return getConceptCards(state, concept.id).filter((card) => isNewCard(card) && !card.suspended).length;
}

export function getConceptAccuracy(concept: Concept, state: AppState): number {
  const cards = getConceptCards(state, concept.id);
  const attempts = cards.reduce((sum, card) => sum + card.stats.attempts, 0);
  const correct = cards.reduce((sum, card) => sum + card.stats.correct, 0);
  return attempts ? correct / attempts : 0;
}

export function getConceptLastReviewed(concept: Concept, state: AppState): string | null {
  const values = getConceptCards(state, concept.id)
    .map((card) => card.stats.lastReviewedAt)
    .filter((value): value is string => Boolean(value))
    .sort();
  return values.length ? values[values.length - 1] : null;
}

export function getConceptState(concept: Concept, state: AppState, now: Date = new Date()): 'new' | 'due' | 'learning' | 'mastered' | 'suspended' {
  const cards = getConceptCards(state, concept.id);
  if (!cards.length) return 'new';
  if (cards.every((card) => card.suspended)) return 'suspended';
  if (cards.some((card) => isDueCard(card, now))) return 'due';
  if (cards.every((card) => isNewCard(card))) return 'new';
  const mastery = getConceptMastery(concept, state, now);
  if (mastery >= 80) return 'mastered';
  return 'learning';
}

export function getDueCards(state: AppState, now: Date = new Date()): Card[] {
  return state.cards
    .filter((card) => isDueCard(card, now))
    .sort((a, b) => new Date(a.memory.dueAt).getTime() - new Date(b.memory.dueAt).getTime());
}

export function getNewCards(state: AppState): Card[] {
  return state.cards
    .filter((card) => isNewCard(card) && !card.suspended)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

export function getLeechCards(state: AppState): Card[] {
  return state.cards.filter((card) => !card.suspended && isLeechCard(card));
}

export function getNextDue(state: AppState, now: Date = new Date()): Card | null {
  const future = state.cards
    .filter((card) => !card.suspended && !isNewCard(card) && new Date(card.memory.dueAt).getTime() > now.getTime())
    .sort((a, b) => new Date(a.memory.dueAt).getTime() - new Date(b.memory.dueAt).getTime());
  return future[0] ?? null;
}

function firstReviewMap(state: AppState): Map<string, string> {
  const map = new Map<string, string>();
  for (const review of state.reviews) {
    const existing = map.get(review.cardId);
    if (!existing || new Date(review.at).getTime() < new Date(existing).getTime()) {
      map.set(review.cardId, review.at);
    }
  }
  return map;
}

export function getNewSeenToday(state: AppState, now: Date = new Date()): number {
  const today = localDateKey(now);
  let count = 0;
  for (const at of firstReviewMap(state).values()) {
    if (localDateKey(at) === today) count += 1;
  }
  return count;
}

export function getTodayReviews(state: AppState, now: Date = new Date()): ReviewEvent[] {
  const today = localDateKey(now);
  return state.reviews.filter((review) => localDateKey(review.at) === today);
}

export function getTodayOverview(state: AppState, now: Date = new Date()) {
  const due = getDueCards(state, now);
  const newCards = getNewCards(state);
  const todayReviews = getTodayReviews(state, now);
  const newSeen = getNewSeenToday(state, now);
  const remainingNewLimit = Math.max(0, state.settings.dailyNewLimit - newSeen);
  const availableNew = Math.min(newCards.length, remainingNewLimit);
  const completedUnique = new Set(todayReviews.map((review) => review.cardId)).size;
  const planned = completedUnique + due.length + availableNew;
  const progress = planned > 0 ? completedUnique / planned : 0;
  const estimatedMinutes = Math.round(due.length * 0.8 + availableNew * 1.15);
  return {
    due,
    newCards,
    dueCount: due.length,
    newCount: availableNew,
    totalNewRemaining: newCards.length,
    completedUnique,
    reviewCount: todayReviews.length,
    minutes: Math.round(todayReviews.reduce((sum, review) => sum + review.elapsedSec, 0) / 60),
    remainingNewLimit,
    progress: clamp(progress, 0, 1),
    estimatedMinutes,
    nextDue: getNextDue(state, now),
  };
}

export interface QueueOptions {
  reviewLimit?: number;
  newLimit?: number;
  includeUpcoming?: boolean;
  onlyCardId?: string;
  cardIds?: string[];
  conceptId?: string;
  sourceId?: string;
  allCards?: boolean;
}

export function buildQueue(state: AppState, options: QueueOptions = {}): Card[] {
  if (options.cardIds?.length) {
    const ids = new Set(options.cardIds);
    return state.cards
      .filter((card) => ids.has(card.id) && !card.suspended)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }
  if (options.onlyCardId) {
    const card = state.cards.find((item) => item.id === options.onlyCardId);
    return card ? [card] : [];
  }
  const now = new Date();
  let pool = state.cards.filter((card) => !card.suspended);

  if (options.conceptId) {
    pool = pool.filter((card) => card.conceptId === options.conceptId);
  }
  if (options.sourceId) {
    pool = pool.filter((card) => card.sourceId === options.sourceId);
  }
  if (options.allCards || options.conceptId || options.sourceId) {
    const sorted = [...pool].sort((a, b) => {
      const aNew = isNewCard(a);
      const bNew = isNewCard(b);
      if (aNew !== bNew) return aNew ? 1 : -1;
      return new Date(a.memory.dueAt).getTime() - new Date(b.memory.dueAt).getTime();
    });
    return interleaveByConcept(sorted).slice(0, options.reviewLimit ?? 40);
  }

  const reviewLimit = options.reviewLimit ?? state.settings.dailyReviewLimit;
  const newLimit = options.newLimit ?? Math.max(0, state.settings.dailyNewLimit - getNewSeenToday(state, now));
  let reviews = getDueCards(state, now).slice(0, Math.max(0, reviewLimit));
  if (options.includeUpcoming) {
    const upcoming = state.cards
      .filter((card) => !card.suspended && isUpcomingCard(card, now) && new Date(card.memory.dueAt).getTime() <= addDays(now, 7).getTime())
      .sort((a, b) => new Date(a.memory.dueAt).getTime() - new Date(b.memory.dueAt).getTime());
    reviews = [...reviews, ...upcoming].slice(0, Math.max(0, reviewLimit));
  }
  const fresh = getNewCards(state).slice(0, Math.max(0, newLimit));
  return interleaveByConcept([...reviews, ...fresh]);
}

function interleaveByConcept(cards: Card[]): Card[] {
  const groups = new Map<string, Card[]>();
  for (const card of cards) {
    const group = groups.get(card.conceptId) ?? [];
    group.push(card);
    groups.set(card.conceptId, group);
  }
  const groupList = [...groups.values()];
  const result: Card[] = [];
  let index = 0;
  while (groupList.some((group) => group.length > 0)) {
    const group = groupList[index % groupList.length];
    const next = group.shift();
    if (next) result.push(next);
    index += 1;
  }
  return result;
}

export function getStreak(state: AppState, now: Date = new Date()): number {
  const dates = new Set(state.reviews.map((review) => localDateKey(review.at)));
  if (!dates.size) return 0;
  let cursor = startOfDay(now);
  if (!dates.has(localDateKey(cursor))) {
    cursor = addDays(cursor, -1);
    if (!dates.has(localDateKey(cursor))) return 0;
  }
  let streak = 0;
  while (dates.has(localDateKey(cursor))) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export interface DayStat {
  date: Date;
  key: string;
  reviews: number;
  correct: number;
  minutes: number;
  cards: number;
  newCards: number;
}

export function getDayStats(state: AppState, days = 14, end: Date = new Date()): DayStat[] {
  const firstReviews = firstReviewMap(state);
  const map = new Map<string, { reviews: number; correct: number; seconds: number; cards: Set<string>; newCards: Set<string> }>();
  for (let i = 0; i < days; i += 1) {
    const date = addDays(startOfDay(end), -i);
    map.set(localDateKey(date), { reviews: 0, correct: 0, seconds: 0, cards: new Set(), newCards: new Set() });
  }
  for (const review of state.reviews) {
    const key = localDateKey(review.at);
    const bucket = map.get(key);
    if (!bucket) continue;
    bucket.reviews += 1;
    if (review.correct) bucket.correct += 1;
    bucket.seconds += review.elapsedSec;
    bucket.cards.add(review.cardId);
    const first = firstReviews.get(review.cardId);
    if (first && localDateKey(first) === key) bucket.newCards.add(review.cardId);
  }
  return [...map.entries()]
    .map(([key, value]) => ({
      date: new Date(`${key}T00:00:00`),
      key,
      reviews: value.reviews,
      correct: value.correct,
      minutes: value.seconds / 60,
      cards: value.cards.size,
      newCards: value.newCards.size,
    }))
    .sort((a, b) => a.date.getTime() - b.date.getTime());
}

export function getHeatmap(state: AppState, weeks = 18, now: Date = new Date()) {
  const counts = new Map<string, number>();
  for (const review of state.reviews) {
    const key = localDateKey(review.at);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const end = startOfDay(now);
  const start = addDays(startOfWeek(end), -(weeks - 1) * 7);
  const cells: Array<{ date: Date; key: string; count: number; level: number; weekday: number }> = [];
  for (let i = 0; i < weeks * 7; i += 1) {
    const date = addDays(start, i);
    const key = localDateKey(date);
    const count = counts.get(key) ?? 0;
    const level = count === 0 ? 0 : count < 4 ? 1 : count < 10 ? 2 : count < 20 ? 3 : 4;
    cells.push({ date, key, count, level, weekday: (date.getDay() + 6) % 7 });
  }
  const total = cells.reduce((sum, cell) => sum + cell.count, 0);
  return { cells, total, start, end };
}

export function getForecast(state: AppState, days = 14, now: Date = new Date()) {
  const start = startOfDay(now);
  const buckets = new Map<string, number>();
  for (let i = 0; i < days; i += 1) buckets.set(localDateKey(addDays(start, i)), 0);
  for (const card of state.cards) {
    if (card.suspended || isNewCard(card)) continue;
    const due = new Date(card.memory.dueAt);
    const diff = daysBetween(start, startOfDay(due));
    const index = diff < 0 ? 0 : diff;
    if (index >= days) continue;
    const key = localDateKey(addDays(start, index));
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }
  return [...buckets.entries()].map(([key, count]) => ({
    date: new Date(`${key}T00:00:00`),
    key,
    count,
  }));
}

export function getRatingDistribution(state: AppState): Record<Rating, number> {
  const result: Record<Rating, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const review of state.reviews) {
    result[review.rating] += 1;
  }
  return result;
}

export function getCalibration(state: AppState) {
  const buckets: Record<Confidence, { count: number; correct: number }> = {
    1: { count: 0, correct: 0 },
    2: { count: 0, correct: 0 },
    3: { count: 0, correct: 0 },
  };
  for (const review of state.reviews) {
    if (!review.confidence) continue;
    const bucket = buckets[review.confidence];
    bucket.count += 1;
    if (review.correct) bucket.correct += 1;
  }
  return ([1, 2, 3] as Confidence[]).map((level) => ({
    level,
    label: level === 1 ? '凭感觉' : level === 2 ? '不确定' : '有把握',
    count: buckets[level].count,
    accuracy: buckets[level].count ? buckets[level].correct / buckets[level].count : 0,
  }));
}

export function getOverallStats(state: AppState, now: Date = new Date()) {
  const totalReviews = state.reviews.length;
  const correct = state.reviews.filter((review) => review.correct).length;
  const studyDays = new Set(state.reviews.map((review) => localDateKey(review.at))).size;
  const mature = state.cards.filter((card) => card.memory.stability >= 21 && !isNewCard(card)).length;
  const cardAttempts = state.cards.reduce((sum, card) => sum + card.stats.attempts, 0);
  const cardCorrect = state.cards.reduce((sum, card) => sum + card.stats.correct, 0);
  return {
    totalReviews,
    accuracy: totalReviews ? correct / totalReviews : 0,
    cardAccuracy: cardAttempts ? cardCorrect / cardAttempts : 0,
    studyDays,
    mature,
    totalCards: state.cards.length,
    totalConcepts: state.concepts.length,
    totalSources: state.sources.length,
    streak: getStreak(state, now),
    minutes: Math.round(state.reviews.reduce((sum, review) => sum + review.elapsedSec, 0) / 60),
  };
}

export function getExamPlan(state: AppState, now: Date = new Date()) {
  if (!state.settings.examDate) return null;
  const target = new Date(`${state.settings.examDate}T00:00:00`);
  const daysLeft = Math.max(0, daysBetween(startOfDay(now), target));
  const unseen = state.cards.filter((card) => !card.suspended && isNewCard(card)).length;
  const perDay = daysLeft > 0 ? Math.ceil(unseen / daysLeft) : unseen;
  return {
    date: target,
    daysLeft,
    unseen,
    perDay,
    totalCards: state.cards.filter((card) => !card.suspended).length,
    title: state.settings.examTitle || '目标考试',
  };
}

export function getNextReviewForCard(card: Card): string {
  return card.memory.dueAt;
}

export function getReviewHistoryForCard(state: AppState, cardId: string): ReviewEvent[] {
  return state.reviews.filter((review) => review.cardId === cardId);
}

export function getRecentReviewForCard(state: AppState, cardId: string): ReviewEvent | undefined {
  return state.reviews.find((review) => review.cardId === cardId);
}

export function getBacklinks(state: AppState, source: Source): Source[] {
  const needle = `[[${source.title}`.toLowerCase();
  return state.sources.filter(
    (other) => other.id !== source.id && other.content.toLowerCase().includes(needle),
  );
}

export function getWikiLinks(source: Source): string[] {
  const matches = source.content.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g);
  return [...new Set([...matches].map((match) => match[1].trim()).filter(Boolean))];
}

export function findSourceByTitle(state: AppState, title: string): Source | undefined {
  const clean = title.trim().toLowerCase();
  return state.sources.find((source) => source.title.trim().toLowerCase() === clean);
}

export function searchChunks(state: AppState, query: string, limit = 5): SourceChunk[] {
  const tokens = tokenize(query, 2);
  const full = query.trim().toLowerCase();
  const chunks: SourceChunk[] = [];
  for (const source of state.sources) {
    const sections = splitIntoChunks(source.content);
    for (const section of sections) {
      const haystack = `${source.title} ${section.heading} ${section.text}`.toLowerCase();
      let score = 0;
      if (full && haystack.includes(full)) score += 12;
      for (const token of tokens) {
        if (!haystack.includes(token)) continue;
        score += Math.min(6, token.length) * (source.title.toLowerCase().includes(token) ? 2 : 1);
      }
      if (score > 0) {
        chunks.push({
          sourceId: source.id,
          sourceTitle: source.title,
          heading: section.heading,
          text: section.text,
          score,
        });
      }
    }
  }
  return chunks.sort((a, b) => b.score - a.score).slice(0, limit);
}

function splitIntoChunks(content: string): Array<{ heading: string; text: string }> {
  const lines = content.split(/\r?\n/);
  const sections: Array<{ heading: string; text: string }> = [];
  let heading = '';
  let buffer: string[] = [];
  const flush = () => {
    const text = buffer.join('\n').trim();
    if (text) {
      const clean = text.replace(/```[\s\S]*?```/g, ' ').replace(/\s+/g, ' ').trim();
      if (clean) sections.push({ heading, text: clean.slice(0, 780) });
    }
    buffer = [];
  };
  for (const line of lines) {
    const match = line.match(/^(#{1,4})\s+(.+)$/);
    if (match) {
      flush();
      heading = match[2].trim();
      continue;
    }
    buffer.push(line);
    if (buffer.join('\n').length > 650) flush();
  }
  flush();
  return sections;
}

export function searchLibrary(state: AppState, query: string): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: SearchHit[] = [];
  for (const source of state.sources) {
    if (`${source.title} ${source.tags.join(' ')} ${source.content}`.toLowerCase().includes(q)) {
      hits.push({
        kind: 'source',
        id: source.id,
        title: source.title,
        subtitle: truncate(source.content.replace(/[#*>`]/g, ''), 70),
        href: `/library/${source.id}`,
      });
    }
  }
  for (const concept of state.concepts) {
    if (`${concept.name} ${concept.summary}`.toLowerCase().includes(q)) {
      hits.push({
        kind: 'concept',
        id: concept.id,
        title: concept.name,
        subtitle: truncate(concept.summary, 70),
        href: `/memory?concept=${concept.id}`,
      });
    }
  }
  for (const card of state.cards) {
    if (`${card.prompt} ${card.answer}`.toLowerCase().includes(q)) {
      hits.push({
        kind: 'card',
        id: card.id,
        title: truncate(card.prompt, 64),
        subtitle: card.answer,
        href: `/study?card=${card.id}`,
      });
    }
  }
  return hits.slice(0, 24);
}

export function queueWeakConcepts(state: AppState, limit = 4): Array<{ concept: Concept; mastery: number; due: number }> {
  return state.concepts
    .map((concept) => ({
      concept,
      mastery: getConceptMastery(concept, state),
      due: getConceptDueCount(concept, state),
      attempted: getConceptCards(state, concept.id).some((card) => card.stats.attempts > 0),
    }))
    .filter((item) => item.attempted && getConceptCards(state, item.concept.id).length > 0 && item.mastery < 75)
    .sort((a, b) => b.due - a.due || a.mastery - b.mastery)
    .slice(0, limit);
}

export function verdictLabel(verdict: AutoVerdict): string {
  if (verdict === 'correct') return '答对了';
  if (verdict === 'partial') return '部分正确';
  if (verdict === 'blank') return '尚未作答';
  return '需要再看一遍';
}

export function answerKeyPoints(card: Card): string[] {
  return keyPhrases(card.answer, 8);
}
