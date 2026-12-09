export type Theme = 'paper' | 'night';
export type SourceKind = 'note' | 'markdown' | 'text' | 'pdf' | 'docx' | 'import';
export type QuestionType = 'recall' | 'cloze' | 'choice' | 'explain';
export type Rating = 1 | 2 | 3 | 4;
export type AutoVerdict = 'correct' | 'partial' | 'incorrect' | 'blank';
export type Confidence = 1 | 2 | 3;

export interface Source {
  id: string;
  title: string;
  content: string;
  kind: SourceKind;
  tags: string[];
  folder?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Concept {
  id: string;
  sourceId: string;
  name: string;
  summary: string;
  tags: string[];
  createdAt: string;
}

export interface FsrsMemory {
  dueAt: string;
  lastReviewAt: string | null;
  stability: number;
  difficulty: number;
  state: number;
  reps: number;
  lapses: number;
  scheduledDays: number;
  learningStep: number;
  scheduleStatus: 'new' | 'learning' | 'review' | string;
  cardId: string;
}

export interface CardStats {
  attempts: number;
  correct: number;
  again: number;
  lastResult: AutoVerdict | null;
  lastRating: Rating | null;
  lastReviewedAt: string | null;
  totalSeconds: number;
}

export interface Card {
  id: string;
  sourceId: string;
  conceptId: string;
  type: QuestionType;
  prompt: string;
  answer: string;
  explanation: string;
  options?: string[];
  correctIndex?: number;
  sourceQuote?: string;
  tags: string[];
  origin: 'seed' | 'local' | 'ai' | 'manual';
  suspended?: boolean;
  /** Set when the source material produced a question that could not be fully cleaned. */
  qualityIssue?: string;
  createdAt: string;
  updatedAt: string;
  memory: FsrsMemory;
  stats: CardStats;
}

export interface ReviewEvent {
  id: string;
  cardId: string;
  conceptId: string;
  sourceId: string;
  at: string;
  rating: Rating;
  correct: boolean;
  verdict: AutoVerdict;
  response: string;
  confidence: Confidence | null;
  elapsedSec: number;
  autoScore: number;
}

export interface Citation {
  sourceId?: string;
  sourceTitle: string;
  quote?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  at: string;
  citations?: Citation[];
  local?: boolean;
  error?: boolean;
}

export interface ChatThread {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  contextCardId?: string;
  contextSourceId?: string;
  messages: ChatMessage[];
}

export interface AISettings {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
  gradeWithAI: boolean;
}

export interface Settings {
  displayName: string;
  theme: Theme;
  dailyNewLimit: number;
  dailyReviewLimit: number;
  examDate: string | null;
  examTitle: string;
  ai: AISettings;
  onboarded: boolean;
}

export interface AppState {
  schemaVersion: number;
  sources: Source[];
  concepts: Concept[];
  cards: Card[];
  reviews: ReviewEvent[];
  chats: ChatThread[];
  settings: Settings;
  /** entity key (`source:<id>`, `card:<id>`, `chat:<id>`) -> deletion time */
  tombstones?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export interface GeneratedCard {
  type: QuestionType;
  concept: string;
  prompt: string;
  answer: string;
  explanation: string;
  options?: string[];
  correctIndex?: number;
  sourceQuote?: string;
  tags: string[];
  origin: 'local' | 'ai' | 'manual';
}

export interface AutoGrade {
  verdict: AutoVerdict;
  score: number;
  matched: string[];
  missing: string[];
  note: string;
}

export interface SchedulePreview {
  dueAt: string;
  intervalDays: number;
  label: string;
  state: number;
}

export interface SourceChunk {
  sourceId: string;
  sourceTitle: string;
  heading: string;
  text: string;
  score: number;
}

export interface SearchHit {
  kind: 'source' | 'concept' | 'card' | 'page';
  id: string;
  title: string;
  subtitle: string;
  href: string;
  icon?: string;
}
