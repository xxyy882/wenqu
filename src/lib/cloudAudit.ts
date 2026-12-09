import { getStore } from './store';
import { getCloudSyncAuth } from './cloudSync';
import type { AppState } from './types';

export interface AuditConfig {
  enabled: boolean;
  baseUrl: string;
  model: string;
  hasKey: boolean;
  lastRunAt: string | null;
  lastStatus: string;
  lastError: string;
}

export interface AuditProposal {
  id: string;
  cardId: string;
  before: {
    type: string;
    prompt: string;
    answer: string;
    explanation: string;
    options?: string[];
    correctIndex?: number;
  };
  after: {
    prompt: string;
    answer: string;
    explanation: string;
    options?: string[];
    correctIndex?: number;
  };
  reason: string;
  confidence: number;
}

export interface AuditProposals {
  generatedAt: string | null;
  model: string;
  items: AuditProposal[];
}

export interface AuditStatus {
  available: boolean;
  enabled: boolean;
  uploading: boolean;
  running: boolean;
  proposalCount: number;
  lastError: string;
}

const EMPTY_CONFIG: AuditConfig = {
  enabled: false,
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-flash',
  hasKey: false,
  lastRunAt: null,
  lastStatus: 'never',
  lastError: '',
};

const listeners = new Set<() => void>();
let snapshotStatus: AuditStatus = {
  available: false,
  enabled: false,
  uploading: false,
  running: false,
  proposalCount: 0,
  lastError: '',
};
let uploadTimer: number | null = null;
let unsubscribe: (() => void) | null = null;
let started = false;

function notify(next: Partial<AuditStatus>) {
  snapshotStatus = { ...snapshotStatus, ...next };
  listeners.forEach((listener) => listener());
}

export function subscribeAuditStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAuditStatus(): AuditStatus {
  return snapshotStatus;
}

function auth() {
  const value = getCloudSyncAuth();
  if (!value) throw new Error('请先启用云同步，再开启云端整理。');
  return value;
}

async function request(path: string, method = 'GET', body?: unknown): Promise<Response> {
  const { endpoint, room, token } = auth();
  return fetch(`${endpoint}/v1/audit/${path}/${room}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
}

export function buildAuditSnapshot(state: AppState) {
  const cards = [...state.cards]
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, 300)
    .map((card) => ({
      id: card.id,
      sourceId: card.sourceId,
      conceptId: card.conceptId,
      type: card.type,
      prompt: card.prompt,
      answer: card.answer,
      explanation: card.explanation,
      options: card.options,
      correctIndex: card.correctIndex,
      updatedAt: card.updatedAt,
    }));
  const sourceIds = new Set(cards.map((card) => card.sourceId));
  const sources = state.sources
    .filter((source) => sourceIds.has(source.id))
    .map((source) => ({
      id: source.id,
      title: source.title,
      content: source.content.slice(0, 12_000),
    }));
  return {
    generatedAt: new Date().toISOString(),
    sources,
    concepts: state.concepts.map((concept) => ({ id: concept.id, sourceId: concept.sourceId, name: concept.name })),
    cards,
  };
}

export async function loadAuditConfig(): Promise<AuditConfig> {
  if (!getCloudSyncAuth()) {
    notify({ available: false });
    return EMPTY_CONFIG;
  }
  const response = await request('config');
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `读取云端整理配置失败（HTTP ${response.status}）`);
  }
  const data = await response.json();
  notify({ available: true, enabled: Boolean(data.enabled) });
  return { ...EMPTY_CONFIG, ...data };
}

export async function saveAuditConfig(input: {
  enabled: boolean;
  baseUrl: string;
  model: string;
  apiKey?: string;
}): Promise<void> {
  const response = await request('config', 'PUT', input);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `保存云端整理配置失败（HTTP ${response.status}）`);
  notify({ available: true, enabled: input.enabled });
  if (input.enabled) startAutoUpload();
}

export async function uploadAuditSnapshot(): Promise<number> {
  if (!getCloudSyncAuth()) throw new Error('请先启用云同步。');
  notify({ uploading: true, lastError: '' });
  try {
    const snapshot = buildAuditSnapshot(getStore().getSnapshot());
    const response = await request('snapshot', 'PUT', { snapshot });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `上传整理快照失败（HTTP ${response.status}）`);
    return Number(data.bytes) || 0;
  } catch (error) {
    notify({ lastError: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally {
    notify({ uploading: false });
  }
}

export async function runAuditNow(): Promise<{ count: number }> {
  notify({ running: true, lastError: '' });
  try {
    const response = await request('run', 'POST');
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `云端整理失败（HTTP ${response.status}）`);
    notify({ proposalCount: Number(data.count) || 0 });
    return { count: Number(data.count) || 0 };
  } catch (error) {
    notify({ lastError: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally {
    notify({ running: false });
  }
}

export async function loadProposals(): Promise<AuditProposals> {
  const response = await request('proposals');
  const data = await response.json().catch(() => ({ items: [] }));
  if (!response.ok) throw new Error(data.error || `读取整理建议失败（HTTP ${response.status}）`);
  const items = Array.isArray(data.items) ? data.items : [];
  notify({ proposalCount: items.length });
  return { generatedAt: data.generatedAt ?? null, model: data.model ?? '', items };
}

export async function ackProposals(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const response = await request('ack', 'POST', { ids });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `清理整理建议失败（HTTP ${response.status}）`);
  }
  notify({ proposalCount: Math.max(0, snapshotStatus.proposalCount - ids.length) });
}

function startAutoUpload() {
  if (started) return;
  started = true;
  unsubscribe = getStore().subscribe(() => {
    if (!snapshotStatus.enabled) return;
    if (uploadTimer !== null) return;
    uploadTimer = window.setTimeout(() => {
      uploadTimer = null;
      void uploadAuditSnapshot().catch(() => {
        // The settings panel displays the error; avoid console noise.
      });
    }, 12_000);
  });
  window.addEventListener('online', () => {
    if (snapshotStatus.enabled) void uploadAuditSnapshot().catch(() => undefined);
  });
}

export function stopAutoUpload(): void {
  started = false;
  if (unsubscribe) unsubscribe();
  unsubscribe = null;
  if (uploadTimer !== null) window.clearTimeout(uploadTimer);
  uploadTimer = null;
}

export async function initCloudAudit(): Promise<void> {
  if (!getCloudSyncAuth()) {
    notify({ available: false });
    return;
  }
  try {
    const config = await loadAuditConfig();
    if (config.enabled) {
      startAutoUpload();
      await uploadAuditSnapshot().catch(() => undefined);
    }
  } catch {
    // Keep the cloud sync UI usable if audit is not configured.
  }
}
