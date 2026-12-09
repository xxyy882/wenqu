import { DefaultScheduler } from 'ts-fsrs';
import type { FsrsMemory, Rating, SchedulePreview } from './types';
import { clamp, DAY_MS, fmtInterval } from './utils';

interface SchedulerCard {
  dueAt: Date;
  lastReviewAt: Date | null;
  stability: number;
  difficulty: number;
  state: number;
  reps: number;
  lapses: number;
  scheduledDays: number;
  learningStep: number;
  scheduleStatus: string;
  cardId: string;
}

interface PreviewItem {
  grade: number;
  card: SchedulerCard;
  revlog: unknown;
}

interface SchedulerLike {
  newCard: (options: { now: Date; cardId?: string }) => SchedulerCard;
  preview: (options: { card: SchedulerCard; now: Date }) => Iterable<PreviewItem>;
  review: (options: { card: SchedulerCard; grade: Rating; now: Date }) => { card: SchedulerCard; revlog: unknown };
  model: {
    forgettingCurve: (card: SchedulerCard, elapsedDays: number) => number;
  };
  chrono: {
    difference: (from: Date, to: Date) => number;
  };
}

let scheduler: SchedulerLike | null = null;
let initPromise: Promise<void> | null = null;

export async function initScheduler(): Promise<void> {
  if (scheduler) return;
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const created = await DefaultScheduler({
      version: 'FSRS-6',
      desiredRetention: 0.9,
      enableFuzz: false,
      enableShortTerm: true,
      learningSteps: ['1m', '10m'],
      relearningSteps: ['10m'],
      maximumInterval: 36500,
    });
    scheduler = created as unknown as SchedulerLike;
  })();
  return initPromise;
}

export function schedulerReady(): boolean {
  return scheduler !== null;
}

function getScheduler(): SchedulerLike {
  if (!scheduler) {
    throw new Error('FSRS scheduler has not been initialized.');
  }
  return scheduler;
}

function toSchedulerCard(memory: FsrsMemory): SchedulerCard {
  return {
    dueAt: new Date(memory.dueAt),
    lastReviewAt: memory.lastReviewAt ? new Date(memory.lastReviewAt) : null,
    stability: memory.stability,
    difficulty: memory.difficulty,
    state: memory.state,
    reps: memory.reps,
    lapses: memory.lapses,
    scheduledDays: memory.scheduledDays,
    learningStep: memory.learningStep,
    scheduleStatus: memory.scheduleStatus,
    cardId: memory.cardId,
  };
}

function fromSchedulerCard(card: SchedulerCard): FsrsMemory {
  return {
    dueAt: new Date(card.dueAt).toISOString(),
    lastReviewAt: card.lastReviewAt ? new Date(card.lastReviewAt).toISOString() : null,
    stability: card.stability,
    difficulty: card.difficulty,
    state: card.state,
    reps: card.reps,
    lapses: card.lapses,
    scheduledDays: card.scheduledDays,
    learningStep: card.learningStep,
    scheduleStatus: card.scheduleStatus,
    cardId: card.cardId,
  };
}

export function createMemory(cardId: string, now: Date = new Date()): FsrsMemory {
  const card = getScheduler().newCard({ now, cardId });
  return fromSchedulerCard(card);
}

export function reviewMemory(
  memory: FsrsMemory,
  rating: Rating,
  now: Date = new Date(),
): { memory: FsrsMemory; scheduledDays: number } {
  const result = getScheduler().review({ card: toSchedulerCard(memory), grade: rating, now });
  const next = fromSchedulerCard(result.card);
  return { memory: next, scheduledDays: result.card.scheduledDays };
}

export function previewSchedule(memory: FsrsMemory, now: Date = new Date()): Record<Rating, SchedulePreview> {
  const empty: Record<Rating, SchedulePreview> = {
    1: { dueAt: memory.dueAt, intervalDays: 0, label: '—', state: memory.state },
    2: { dueAt: memory.dueAt, intervalDays: 0, label: '—', state: memory.state },
    3: { dueAt: memory.dueAt, intervalDays: 0, label: '—', state: memory.state },
    4: { dueAt: memory.dueAt, intervalDays: 0, label: '—', state: memory.state },
  };
  try {
    const items = [...getScheduler().preview({ card: toSchedulerCard(memory), now })];
    for (const item of items) {
      const rating = item.grade as Rating;
      if (rating < 1 || rating > 4) continue;
      const dueAt = new Date(item.card.dueAt);
      const intervalDays = Math.max(0, (dueAt.getTime() - now.getTime()) / DAY_MS);
      empty[rating] = {
        dueAt: dueAt.toISOString(),
        intervalDays,
        label: intervalDays < 1 / 1440 ? '现在' : fmtInterval(intervalDays),
        state: item.card.state,
      };
    }
  } catch {
    // Keep the placeholders when previewing is unavailable.
  }
  return empty;
}

export function retrievability(memory: FsrsMemory, now: Date = new Date()): number {
  if (!memory.lastReviewAt || memory.reps === 0 || memory.stability <= 0) return 0;
  try {
    const elapsed = getScheduler().chrono.difference(new Date(memory.lastReviewAt), now);
    if (elapsed <= 0) return 1;
    const value = getScheduler().model.forgettingCurve(toSchedulerCard(memory), elapsed);
    return clamp(value, 0, 1);
  } catch {
    return 0;
  }
}

export function memoryStability(memory: FsrsMemory): number {
  return Math.max(0, memory.stability);
}

export function schedulerLabel(): string {
  return 'FSRS-6';
}
