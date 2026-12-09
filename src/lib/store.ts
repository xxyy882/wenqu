import { useSyncExternalStore } from 'react';
import { createMemory, reviewMemory } from './fsrs';
import { prepareCard } from './cardQuality';
import { createSeedState } from './seed';
import { saveServerState, type ServerInfo } from './server';
import type {
  AISettings,
  AppState,
  AutoVerdict,
  Card,
  ChatMessage,
  ChatThread,
  Concept,
  Confidence,
  GeneratedCard,
  QuestionType,
  Rating,
  ReviewEvent,
  Settings,
  Source,
  SourceKind,
} from './types';
import { normalizeAnswer, stripMarkdown, truncate, uid } from './utils';

export const STORAGE_KEY = 'wenqu.state.v1';

const defaultAISettings: AISettings = {
  enabled: false,
  baseUrl: 'https://api.deepseek.com',
  apiKey: '',
  model: 'deepseek-flash',
  gradeWithAI: true,
};

const defaultSettings: Settings = {
  displayName: '',
  theme: 'paper',
  dailyNewLimit: 20,
  dailyReviewLimit: 100,
  examDate: null,
  examTitle: '',
  ai: defaultAISettings,
  onboarded: false,
};

function emptyStats(): Card['stats'] {
  return {
    attempts: 0,
    correct: 0,
    again: 0,
    lastResult: null,
    lastRating: null,
    lastReviewedAt: null,
    totalSeconds: 0,
  };
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function normalizeState(raw: unknown): AppState {
  if (!raw || typeof raw !== 'object') throw new Error('备份文件格式不正确。');
  const candidate = raw as Partial<AppState>;
  if (!Array.isArray(candidate.sources) || !Array.isArray(candidate.cards)) {
    throw new Error('备份文件缺少资料或卡片数据。');
  }
  const settings: Settings = {
    ...defaultSettings,
    ...(candidate.settings ?? {}),
    ai: {
      ...defaultAISettings,
      ...(candidate.settings?.ai ?? {}),
    },
  };
  const cards: Card[] = candidate.cards.map((card) => {
    const prepared = prepareCard({
      type: card.type,
      prompt: card.prompt,
      answer: card.answer,
      options: card.options,
      correctIndex: card.correctIndex,
    });
    return {
      ...card,
      type: prepared.type,
      prompt: prepared.prompt,
      answer: prepared.answer,
      options: prepared.options,
      correctIndex: prepared.correctIndex,
      qualityIssue: prepared.issues.length ? prepared.issues.join('；') : undefined,
      tags: Array.isArray(card.tags) ? card.tags : [],
      stats: { ...emptyStats(), ...(card.stats ?? {}) },
      memory: card.memory?.dueAt ? card.memory : createMemory(card.id),
      origin: card.origin ?? 'manual',
    };
  });
  return {
    schemaVersion: 1,
    sources: candidate.sources,
    concepts: Array.isArray(candidate.concepts) ? candidate.concepts : [],
    cards,
    reviews: Array.isArray(candidate.reviews) ? candidate.reviews : [],
    chats: Array.isArray(candidate.chats) ? candidate.chats : [],
    settings,
    tombstones: candidate.tombstones && typeof candidate.tombstones === 'object' ? candidate.tombstones : {},
    createdAt: candidate.createdAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function loadInitialState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSeedState();
    return normalizeState(JSON.parse(raw));
  } catch (error) {
    console.warn('问渠：无法读取本地数据，载入示例内容。', error);
    return createSeedState();
  }
}

export interface AppStoreOptions {
  mode?: 'local' | 'server';
  initialState?: AppState | null;
  revision?: number;
  serverInfo?: ServerInfo | null;
}

export class AppStore {
  readonly mode: 'local' | 'server';
  serverInfo: ServerInfo | null;
  private state: AppState;
  private listeners = new Set<() => void>();
  private saveTimer: number | null = null;
  private revision: number;
  private conflict = false;
  private serverSaving = false;
  private serverSaveQueued = false;
  private lastSyncErrorAt = 0;

  constructor(options: AppStoreOptions = {}) {
    this.mode = options.mode ?? 'local';
    this.serverInfo = options.serverInfo ?? null;
    this.revision = options.revision ?? 0;
    this.state = options.initialState ? normalizeState(options.initialState) : loadInitialState();
    if (this.mode === 'server') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch {
        // ignore cache write failure
      }
    }
    window.addEventListener('beforeunload', () => this.flush(true));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.flush();
    });
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): AppState => this.state;

  private emit(): void {
    this.listeners.forEach((listener) => listener());
  }

  private scheduleSave(): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.flush(), 180);
  }

  flush(keepalive = false): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch (error) {
      console.warn('问渠：本地存储写入失败。', error);
      window.dispatchEvent(
        new CustomEvent('wenqu:toast', {
          detail: {
            message: '本地存储空间不足。请尽快在设置里导出备份。',
            type: 'error',
          },
        }),
      );
    }
    if (this.mode === 'server') this.saveToServer(keepalive);
  }

  private notifySync(message: string, type: 'info' | 'error' = 'error'): void {
    const now = Date.now();
    if (now - this.lastSyncErrorAt < 15000) return;
    this.lastSyncErrorAt = now;
    window.dispatchEvent(
      new CustomEvent('wenqu:toast', {
        detail: { message, type },
      }),
    );
  }

  private saveToServer(keepalive = false): void {
    if (this.mode !== 'server' || this.conflict) return;
    if (this.serverSaving) {
      this.serverSaveQueued = true;
      return;
    }
    const payload = this.state;
    const baseRevision = this.revision;
    this.serverSaving = true;
    void saveServerState(payload, baseRevision, keepalive)
      .then((result) => {
        if (result.ok) {
          this.revision = result.revision;
          if (this.state !== payload) this.serverSaveQueued = true;
          return;
        }
        if ('conflict' in result) {
          this.conflict = true;
          window.dispatchEvent(
            new CustomEvent('wenqu:sync-conflict', {
              detail: {
                state: result.conflict.state,
                revision: result.conflict.revision,
                savedAt: result.conflict.savedAt,
                local: this.state,
              },
            }),
          );
          return;
        }
        if ('unauthorized' in result) {
          this.notifySync('手机配对已失效。请在电脑端「设置 → 手机访问」重新扫码。');
          return;
        }
        this.notifySync(`同步失败：${result.error}。修改已保存在本机，服务恢复后可再导出或重试。`);
      })
      .catch((error) => {
        this.notifySync(`同步失败：${error instanceof Error ? error.message : String(error)}`);
      })
      .finally(() => {
        this.serverSaving = false;
        if (this.serverSaveQueued && !this.conflict) {
          this.serverSaveQueued = false;
          this.saveToServer();
        }
      });
  }

  syncNow(): void {
    this.flush();
  }

  isServerMode(): boolean {
    return this.mode === 'server';
  }

  getSyncMeta(): { mode: 'local' | 'server'; revision: number; conflict: boolean; serverInfo: ServerInfo | null } {
    return { mode: this.mode, revision: this.revision, conflict: this.conflict, serverInfo: this.serverInfo };
  }

  setServerInfo(info: ServerInfo | null): void {
    this.serverInfo = info;
    this.emit();
  }

  resolveConflictWithRemote(remote: AppState, revision: number): void {
    this.conflict = false;
    this.revision = revision;
    this.state = normalizeState(remote);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // ignore
    }
    this.emit();
  }

  overwriteConflict(remoteRevision: number): void {
    this.conflict = false;
    this.revision = remoteRevision;
    this.saveToServer(true);
  }

  deferConflict(): void {
    this.conflict = false;
    this.serverSaveQueued = false;
  }

  private update(mutator: (draft: AppState) => void): void {
    const draft = clone(this.state);
    mutator(draft);
    draft.updatedAt = new Date().toISOString();
    this.state = draft;
    this.scheduleSave();
    this.emit();
  }

  private replace(next: AppState): void {
    this.state = next;
    this.flush();
    this.emit();
  }

  applyExternalState(next: AppState): void {
    this.state = normalizeState(next);
    this.state.updatedAt = next.updatedAt ?? this.state.updatedAt;
    this.flush();
    this.emit();
  }

  // ---------- 资料 ----------

  addSource(input: {
    title: string;
    content: string;
    kind?: SourceKind;
    tags?: string[];
    folder?: string;
  }): Source {
    const timestamp = new Date().toISOString();
    const source: Source = {
      id: uid('src'),
      title: input.title.trim() || '未命名资料',
      content: input.content,
      kind: input.kind ?? 'note',
      tags: input.tags ?? [],
      folder: input.folder,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.update((draft) => {
      draft.sources.unshift(source);
    });
    return source;
  }

  addSources(inputs: Array<{
    title: string;
    content: string;
    kind?: SourceKind;
    tags?: string[];
    folder?: string;
  }>): Source[] {
    const timestamp = new Date().toISOString();
    const created = inputs.map<Source>((input) => ({
      id: uid('src'),
      title: input.title.trim() || '未命名资料',
      content: input.content,
      kind: input.kind ?? 'note',
      tags: input.tags ?? [],
      folder: input.folder,
      createdAt: timestamp,
      updatedAt: timestamp,
    }));
    this.update((draft) => {
      draft.sources.unshift(...created);
    });
    return created;
  }

  updateSource(
    id: string,
    patch: Partial<Pick<Source, 'title' | 'content' | 'tags' | 'folder'>>,
  ): void {
    this.update((draft) => {
      const source = draft.sources.find((item) => item.id === id);
      if (!source) return;
      Object.assign(source, patch);
      source.updatedAt = new Date().toISOString();
    });
  }

  deleteSource(id: string): void {
    this.update((draft) => {
      const timestamp = new Date().toISOString();
      const cardIds = new Set(draft.cards.filter((card) => card.sourceId === id).map((card) => card.id));
      const conceptIds = new Set(draft.concepts.filter((concept) => concept.sourceId === id).map((concept) => concept.id));
      draft.tombstones = { ...(draft.tombstones ?? {}) };
      draft.tombstones[`source:${id}`] = timestamp;
      for (const conceptId of conceptIds) draft.tombstones[`concept:${conceptId}`] = timestamp;
      for (const cardId of cardIds) draft.tombstones[`card:${cardId}`] = timestamp;
      draft.sources = draft.sources.filter((source) => source.id !== id);
      draft.concepts = draft.concepts.filter((concept) => concept.sourceId !== id);
      draft.cards = draft.cards.filter((card) => card.sourceId !== id);
      draft.reviews = draft.reviews.filter((review) => !cardIds.has(review.cardId) && review.sourceId !== id);
      draft.chats = draft.chats.map((thread) => ({
        ...thread,
        contextSourceId: thread.contextSourceId === id ? undefined : thread.contextSourceId,
      }));
    });
  }

  deleteConcept(id: string): void {
    this.update((draft) => {
      const timestamp = new Date().toISOString();
      const cardIds = new Set(draft.cards.filter((card) => card.conceptId === id).map((card) => card.id));
      draft.tombstones = { ...(draft.tombstones ?? {}) };
      draft.tombstones[`concept:${id}`] = timestamp;
      for (const cardId of cardIds) draft.tombstones[`card:${cardId}`] = timestamp;
      draft.concepts = draft.concepts.filter((concept) => concept.id !== id);
      draft.cards = draft.cards.filter((card) => card.conceptId !== id);
      draft.reviews = draft.reviews.filter((review) => !cardIds.has(review.cardId) && review.conceptId !== id);
    });
  }

  removeSampleData(): void {
    const sampleSourceIds = new Set(
      this.state.sources.filter((source) => source.tags.includes('示例') || source.id.startsWith('src_seed_')).map((source) => source.id),
    );
    this.update((draft) => {
      const timestamp = new Date().toISOString();
      draft.tombstones = { ...(draft.tombstones ?? {}) };
      for (const source of draft.sources) {
        if (!sampleSourceIds.has(source.id)) continue;
        draft.tombstones[`source:${source.id}`] = timestamp;
      }
      for (const concept of draft.concepts) {
        if (sampleSourceIds.has(concept.sourceId)) draft.tombstones[`concept:${concept.id}`] = timestamp;
      }
      const cardIds = new Set(draft.cards.filter((card) => sampleSourceIds.has(card.sourceId)).map((card) => card.id));
      for (const cardId of cardIds) draft.tombstones[`card:${cardId}`] = timestamp;
      draft.sources = draft.sources.filter((source) => !sampleSourceIds.has(source.id));
      draft.concepts = draft.concepts.filter((concept) => !sampleSourceIds.has(concept.sourceId));
      draft.cards = draft.cards.filter((card) => !sampleSourceIds.has(card.sourceId));
      draft.reviews = draft.reviews.filter((review) => !cardIds.has(review.cardId) && !sampleSourceIds.has(review.sourceId));
    });
  }

  clearContent(): void {
    this.update((draft) => {
      const timestamp = new Date().toISOString();
      draft.tombstones = { ...(draft.tombstones ?? {}) };
      for (const source of draft.sources) draft.tombstones[`source:${source.id}`] = timestamp;
      for (const concept of draft.concepts) draft.tombstones[`concept:${concept.id}`] = timestamp;
      for (const card of draft.cards) draft.tombstones[`card:${card.id}`] = timestamp;
      for (const chat of draft.chats) draft.tombstones[`chat:${chat.id}`] = timestamp;
      draft.sources = [];
      draft.concepts = [];
      draft.cards = [];
      draft.reviews = [];
      draft.chats = [];
      draft.settings.onboarded = true;
    });
  }

  resetWithSeed(): void {
    const timestamp = new Date().toISOString();
    const tombstones: Record<string, string> = { ...(this.state.tombstones ?? {}) };
    for (const source of this.state.sources) tombstones[`source:${source.id}`] = timestamp;
    for (const concept of this.state.concepts) tombstones[`concept:${concept.id}`] = timestamp;
    for (const card of this.state.cards) tombstones[`card:${card.id}`] = timestamp;
    for (const chat of this.state.chats) tombstones[`chat:${chat.id}`] = timestamp;
    const seed = createSeedState();
    seed.settings = { ...this.state.settings, onboarded: false };
    seed.tombstones = tombstones;
    this.replace(seed);
  }

  // ---------- 概念与卡片 ----------

  private ensureConcept(draft: AppState, sourceId: string, name: string, summary: string, tags: string[]): Concept {
    const cleanName = name.trim() || '未命名概念';
    const existing = draft.concepts.find(
      (concept) => concept.sourceId === sourceId && concept.name.trim().toLowerCase() === cleanName.toLowerCase(),
    );
    if (existing) return existing;
    const concept: Concept = {
      id: uid('con'),
      sourceId,
      name: cleanName,
      summary: truncate(stripMarkdown(summary), 160),
      tags,
      createdAt: new Date().toISOString(),
    };
    draft.concepts.push(concept);
    return concept;
  }

  addGeneratedCards(sourceId: string, items: GeneratedCard[]): { added: number; skipped: number; conceptIds: string[] } {
    let added = 0;
    let skipped = 0;
    const conceptIds = new Set<string>();
    this.update((draft) => {
      const source = draft.sources.find((item) => item.id === sourceId);
      if (!source) throw new Error('资料不存在。');
      const existingPrompts = new Set(
        draft.cards
          .filter((card) => card.sourceId === sourceId)
          .map((card) => normalizeAnswer(card.prompt)),
      );
      for (const item of items) {
        const prepared = prepareCard({
          type: item.type,
          prompt: item.prompt,
          answer: item.answer,
          options: item.options,
          correctIndex: item.correctIndex,
        });
        if (prepared.blocking) {
          skipped += 1;
          continue;
        }
        if (existingPrompts.has(normalizeAnswer(prepared.prompt))) {
          skipped += 1;
          continue;
        }
        const concept = this.ensureConcept(draft, sourceId, item.concept, item.explanation || prepared.answer, item.tags);
        conceptIds.add(concept.id);
        const id = uid('card');
        const timestamp = new Date().toISOString();
        const card: Card = {
          id,
          sourceId,
          conceptId: concept.id,
          type: prepared.type,
          prompt: prepared.prompt,
          answer: prepared.answer,
          explanation: item.explanation.trim(),
          options: prepared.type === 'choice' ? prepared.options : undefined,
          correctIndex: prepared.type === 'choice' ? prepared.correctIndex : undefined,
          sourceQuote: item.sourceQuote?.trim() || undefined,
          tags: item.tags,
          origin: item.origin,
          qualityIssue: prepared.issues.length ? prepared.issues.join('；') : undefined,
          createdAt: timestamp,
          updatedAt: timestamp,
          memory: createMemory(id),
          stats: emptyStats(),
        };
        draft.cards.unshift(card);
        existingPrompts.add(normalizeAnswer(card.prompt));
        added += 1;
      }
    });
    return { added, skipped, conceptIds: [...conceptIds] };
  }

  addTargetedCards(conceptId: string, items: GeneratedCard[]): { added: number; skipped: number; cardIds: string[] } {
    let added = 0;
    let skipped = 0;
    const cardIds: string[] = [];
    this.update((draft) => {
      const concept = draft.concepts.find((item) => item.id === conceptId);
      if (!concept) throw new Error('概念不存在。');
      const source = draft.sources.find((item) => item.id === concept.sourceId);
      if (!source) throw new Error('资料不存在。');
      const existingPrompts = new Set(
        draft.cards
          .filter((card) => card.sourceId === source.id)
          .map((card) => normalizeAnswer(card.prompt)),
      );
      for (const item of items) {
        const prepared = prepareCard({
          type: item.type,
          prompt: item.prompt,
          answer: item.answer,
          options: item.options,
          correctIndex: item.correctIndex,
        });
        if (prepared.blocking) {
          skipped += 1;
          continue;
        }
        if (existingPrompts.has(normalizeAnswer(prepared.prompt))) {
          skipped += 1;
          continue;
        }
        const id = uid('card');
        const timestamp = new Date().toISOString();
        const card: Card = {
          id,
          sourceId: source.id,
          conceptId: concept.id,
          type: prepared.type,
          prompt: prepared.prompt,
          answer: prepared.answer,
          explanation: item.explanation.trim(),
          options: prepared.type === 'choice' ? prepared.options : undefined,
          correctIndex: prepared.type === 'choice' ? prepared.correctIndex : undefined,
          sourceQuote: item.sourceQuote?.trim() || undefined,
          tags: item.tags,
          origin: item.origin,
          qualityIssue: prepared.issues.length ? prepared.issues.join('；') : undefined,
          createdAt: timestamp,
          updatedAt: timestamp,
          memory: createMemory(id),
          stats: emptyStats(),
        };
        draft.cards.unshift(card);
        existingPrompts.add(normalizeAnswer(card.prompt));
        cardIds.push(id);
        added += 1;
      }
    });
    return { added, skipped, cardIds };
  }

  addCard(input: {
    sourceId: string;
    conceptName: string;
    type: QuestionType;
    prompt: string;
    answer: string;
    explanation?: string;
    options?: string[];
    correctIndex?: number;
    sourceQuote?: string;
    tags?: string[];
  }): Card {
    const id = uid('card');
    const timestamp = new Date().toISOString();
    const prepared = prepareCard({
      type: input.type,
      prompt: input.prompt,
      answer: input.answer,
      options: input.options,
      correctIndex: input.correctIndex,
    });
    if (prepared.blocking) {
      throw new Error(`题目没有通过质量检查：${prepared.issues.join('；')}`);
    }
    let created: Card | null = null;
    this.update((draft) => {
      const source = draft.sources.find((item) => item.id === input.sourceId);
      if (!source) throw new Error('资料不存在。');
      const concept = this.ensureConcept(
        draft,
        input.sourceId,
        input.conceptName,
        input.explanation || prepared.answer,
        input.tags ?? [],
      );
      const card: Card = {
        id,
        sourceId: input.sourceId,
        conceptId: concept.id,
        type: prepared.type,
        prompt: prepared.prompt,
        answer: prepared.answer,
        explanation: (input.explanation ?? '').trim(),
        options: prepared.type === 'choice' ? prepared.options : undefined,
        correctIndex: prepared.type === 'choice' ? prepared.correctIndex : undefined,
        sourceQuote: input.sourceQuote?.trim() || undefined,
        tags: input.tags ?? [],
        origin: 'manual',
        qualityIssue: prepared.issues.length ? prepared.issues.join('；') : undefined,
        createdAt: timestamp,
        updatedAt: timestamp,
        memory: createMemory(id),
        stats: emptyStats(),
      };
      draft.cards.unshift(card);
      created = card;
    });
    if (!created) throw new Error('卡片创建失败。');
    return created;
  }

  updateCard(
    id: string,
    patch: Partial<Pick<Card, 'prompt' | 'answer' | 'explanation' | 'type' | 'options' | 'correctIndex' | 'sourceQuote' | 'tags' | 'suspended'>> & {
      conceptName?: string;
    },
  ): void {
    this.update((draft) => {
      const card = draft.cards.find((item) => item.id === id);
      if (!card) return;
      if (patch.conceptName) {
        const concept = this.ensureConcept(draft, card.sourceId, patch.conceptName, patch.explanation ?? card.explanation, card.tags);
        card.conceptId = concept.id;
      }
      const { conceptName: _conceptName, ...rest } = patch;
      Object.assign(card, rest);
      card.updatedAt = new Date().toISOString();
    });
  }

  deleteCard(id: string): void {
    this.update((draft) => {
      draft.tombstones = { ...(draft.tombstones ?? {}), [`card:${id}`]: new Date().toISOString() };
      draft.cards = draft.cards.filter((card) => card.id !== id);
      draft.reviews = draft.reviews.filter((review) => review.cardId !== id);
    });
  }

  // ---------- 复习 ----------

  recordReview(input: {
    cardId: string;
    rating: Rating;
    verdict: AutoVerdict;
    correct: boolean;
    response: string;
    confidence: Confidence | null;
    elapsedSec: number;
    autoScore: number;
    at?: Date;
  }): ReviewEvent {
    const at = input.at ?? new Date();
    let event: ReviewEvent | null = null;
    this.update((draft) => {
      const card = draft.cards.find((item) => item.id === input.cardId);
      if (!card) throw new Error('卡片不存在。');
      const result = reviewMemory(card.memory, input.rating, at);
      card.memory = result.memory;
      card.stats.attempts += 1;
      if (input.correct) card.stats.correct += 1;
      if (input.rating === 1) card.stats.again += 1;
      card.stats.lastResult = input.verdict;
      card.stats.lastRating = input.rating;
      card.stats.lastReviewedAt = at.toISOString();
      card.stats.totalSeconds += Math.max(0, input.elapsedSec);
      const review: ReviewEvent = {
        id: uid('rev'),
        cardId: card.id,
        conceptId: card.conceptId,
        sourceId: card.sourceId,
        at: at.toISOString(),
        rating: input.rating,
        correct: input.correct,
        verdict: input.verdict,
        response: input.response,
        confidence: input.confidence,
        elapsedSec: Math.max(0, Math.round(input.elapsedSec)),
        autoScore: input.autoScore,
      };
      draft.reviews.unshift(review);
      event = review;
    });
    if (!event) throw new Error('复习记录失败。');
    return event;
  }

  // ---------- 对话 ----------

  createThread(input: { title?: string; contextCardId?: string; contextSourceId?: string } = {}): ChatThread {
    const timestamp = new Date().toISOString();
    const thread: ChatThread = {
      id: uid('chat'),
      title: input.title?.trim() || '新的追问',
      createdAt: timestamp,
      updatedAt: timestamp,
      contextCardId: input.contextCardId,
      contextSourceId: input.contextSourceId,
      messages: [],
    };
    this.update((draft) => {
      draft.chats.unshift(thread);
    });
    return thread;
  }

  appendChatMessage(threadId: string, message: ChatMessage): void {
    this.update((draft) => {
      const thread = draft.chats.find((item) => item.id === threadId);
      if (!thread) return;
      thread.messages.push(message);
      thread.updatedAt = new Date().toISOString();
      if (message.role === 'user' && (thread.title === '新的追问' || !thread.title)) {
        thread.title = truncate(stripMarkdown(message.content), 28) || '新的追问';
      }
    });
  }

  updateChatMessage(
    threadId: string,
    messageId: string,
    content: string,
    patch: Partial<Pick<ChatMessage, 'citations' | 'error' | 'local'>> = {},
  ): void {
    this.update((draft) => {
      const thread = draft.chats.find((item) => item.id === threadId);
      const message = thread?.messages.find((item) => item.id === messageId);
      if (!thread || !message) return;
      message.content = content;
      Object.assign(message, patch);
      thread.updatedAt = new Date().toISOString();
    });
  }

  deleteThread(id: string): void {
    this.update((draft) => {
      draft.tombstones = { ...(draft.tombstones ?? {}), [`chat:${id}`]: new Date().toISOString() };
      draft.chats = draft.chats.filter((thread) => thread.id !== id);
    });
  }

  setThreadContext(threadId: string, patch: { contextCardId?: string; contextSourceId?: string }): void {
    this.update((draft) => {
      const thread = draft.chats.find((item) => item.id === threadId);
      if (!thread) return;
      thread.contextCardId = patch.contextCardId;
      thread.contextSourceId = patch.contextSourceId;
    });
  }

  // ---------- 设置与数据 ----------

  updateSettings(patch: Partial<Omit<Settings, 'ai'>> & { ai?: Partial<AISettings> }): void {
    this.update((draft) => {
      const { ai, ...rest } = patch;
      draft.settings = {
        ...draft.settings,
        ...rest,
        ai: ai ? { ...draft.settings.ai, ...ai } : draft.settings.ai,
      };
    });
  }

  toggleTheme(): void {
    this.updateSettings({ theme: this.state.settings.theme === 'paper' ? 'night' : 'paper' });
  }

  exportJSON(): string {
    return JSON.stringify(this.state, null, 2);
  }

  importJSON(raw: string): void {
    const parsed = JSON.parse(raw);
    const next = normalizeState(parsed);
    next.settings.onboarded = true;
    this.replace(next);
  }
}

let instance: AppStore | null = null;

export function initAppStore(options: AppStoreOptions = {}): AppStore {
  if (!instance) instance = new AppStore(options);
  return instance;
}

export function getStore(): AppStore {
  if (!instance) throw new Error('AppStore has not been initialized.');
  return instance;
}

export function useAppStore(): AppState {
  const store = getStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

