import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { normalizeState, getStore, type AppStore } from './store';
import type { AppState, Card, ChatThread, Concept, ReviewEvent, Source } from './types';

const CONFIG_KEY = 'wenqu.cloudSync.v1';
const ENDPOINT =
  (import.meta.env.VITE_SYNC_ENDPOINT as string | undefined)?.replace(/\/+$/, '') || '';
const CODE_PREFIX = 'wq1';

function requireEndpoint(): string {
  if (!ENDPOINT) {
    throw new Error('同步服务未配置：请设置 VITE_SYNC_ENDPOINT 后重新构建。');
  }
  return ENDPOINT;
}

export interface CloudSyncConfig {
  endpoint: string;
  room: string;
  token: string;
  key: string;
  lastRevision: number;
  lastSyncedAt: string | null;
}

export type CloudSyncPhase = 'disabled' | 'idle' | 'syncing' | 'error';

export interface CloudSyncStatus {
  configured: boolean;
  phase: CloudSyncPhase;
  lastSyncedAt: string | null;
  revision: number;
  error: string;
}

type Listener = () => void;

const listeners = new Set<Listener>();
let config: CloudSyncConfig | null = null;
let phase: CloudSyncPhase = 'disabled';
let lastError = '';
let dirty = false;
let busy = false;
let applying = false;
let started = false;
let pushTimer: number | null = null;
let pollTimer: number | null = null;
let unsubscribeStore: (() => void) | null = null;
let initialized = false;

function buildStatus(): CloudSyncStatus {
  return {
    configured: Boolean(config),
    phase,
    lastSyncedAt: config?.lastSyncedAt ?? null,
    revision: config?.lastRevision ?? 0,
    error: lastError,
  };
}

let statusSnapshot = buildStatus();

function notify() {
  statusSnapshot = buildStatus();
  listeners.forEach((listener) => listener());
}

export function subscribeCloudSync(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCloudSyncStatus(): CloudSyncStatus {
  return statusSnapshot;
}

function setPhase(next: CloudSyncPhase, error = '') {
  phase = next;
  lastError = error;
  notify();
}

function loadConfig(): CloudSyncConfig | null {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<CloudSyncConfig>;
    if (!value.room || !value.token || !value.key) return null;
    return {
      endpoint: value.endpoint || ENDPOINT,
      room: value.room,
      token: value.token,
      key: value.key,
      lastRevision: Number(value.lastRevision) || 0,
      lastSyncedAt: value.lastSyncedAt ?? null,
    };
  } catch {
    return null;
  }
}

function persist() {
  try {
    if (config) localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    else localStorage.removeItem(CONFIG_KEY);
  } catch {
    // local cache failure is non-fatal
  }
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function base64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return base64ToBytes(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
}

function keyBytes(configValue: CloudSyncConfig): Uint8Array {
  const bytes = fromBase64Url(configValue.key);
  if (bytes.length !== 32) throw new Error('同步密钥长度不正确。');
  return bytes;
}

export function getCloudSyncCode(): string | null {
  if (!config) return null;
  return `${CODE_PREFIX}.${config.room}.${config.token}.${config.key}`;
}

export function getCloudSyncAuth(): { endpoint: string; room: string; token: string } | null {
  if (!config) return null;
  return { endpoint: config.endpoint, room: config.room, token: config.token };
}

export function createCloudSync(): string {
  const next: CloudSyncConfig = {
    endpoint: requireEndpoint(),
    room: base64Url(randomBytes(16)),
    token: base64Url(randomBytes(32)),
    key: base64Url(randomBytes(32)),
    lastRevision: 0,
    lastSyncedAt: null,
  };
  config = next;
  persist();
  dirty = true;
  start();
  void syncNow();
  return `${CODE_PREFIX}.${next.room}.${next.token}.${next.key}`;
}

export async function joinCloudSync(code: string): Promise<void> {
  const parts = code.trim().split('.');
  if (parts.length !== 4 || parts[0] !== CODE_PREFIX) throw new Error('同步码格式不正确。');
  const room = parts[1];
  const token = parts[2];
  const key = parts[3];
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(room) || token.length < 24 || key.length < 32) {
    throw new Error('同步码内容不完整。');
  }
  const candidate: CloudSyncConfig = {
    endpoint: requireEndpoint(),
    room,
    token,
    key,
    lastRevision: 0,
    lastSyncedAt: null,
  };
  const response = await fetch(`${candidate.endpoint}/v1/state/${candidate.room}`, {
    headers: { authorization: `Bearer ${candidate.token}` },
    cache: 'no-store',
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 404) throw new Error('这个同步码还没有云端数据；先在另一台设备上完成第一次同步。');
  if (response.status === 401) throw new Error('同步码无效或已经失效。');
  if (!response.ok) throw new Error(data.error || `读取同步房间失败（HTTP ${response.status}）`);
  decryptState(String(data.ciphertext ?? ''), candidate);
  // Keep revision 0 so the first sync merges the remote state into local data.
  candidate.lastRevision = 0;
  candidate.lastSyncedAt = null;
  config = candidate;
  persist();
  dirty = false;
  start();
  await syncNow();
}

export function disableCloudSync(): void {
  stop();
  config = null;
  dirty = false;
  persist();
  setPhase('disabled');
}

function start() {
  if (started) {
    stop();
  }
  started = true;
  const store = getStore();
  unsubscribeStore = store.subscribe(() => {
    if (applying) return;
    dirty = true;
    schedulePush();
  });
  window.addEventListener('online', onWake);
  window.addEventListener('focus', onWake);
  document.addEventListener('visibilitychange', onVisibility);
  pollTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') void syncNow();
  }, 20000);
  setPhase('idle');
  lastError = '';
}

function stop() {
  started = false;
  if (unsubscribeStore) unsubscribeStore();
  unsubscribeStore = null;
  window.removeEventListener('online', onWake);
  window.removeEventListener('focus', onWake);
  document.removeEventListener('visibilitychange', onVisibility);
  if (pushTimer !== null) window.clearTimeout(pushTimer);
  pushTimer = null;
  if (pollTimer !== null) window.clearInterval(pollTimer);
  pollTimer = null;
}

function onWake() {
  if (config) void syncNow();
}

function onVisibility() {
  if (document.visibilityState === 'visible' && config) void syncNow();
}

function schedulePush() {
  if (!config || pushTimer !== null) return;
  pushTimer = window.setTimeout(() => {
    pushTimer = null;
    void pushLocal();
  }, 1600);
}

async function request(method: 'GET' | 'PUT', body?: unknown) {
  if (!config) throw new Error('还没有配置云同步。');
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(`${config.endpoint}/v1/state/${config.room}`, {
      method,
      headers: {
        authorization: `Bearer ${config.token}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    return { response, data };
  } finally {
    window.clearTimeout(timeout);
  }
}

async function pushLocal() {
  if (!config || busy) {
    if (config) schedulePush();
    return;
  }
  busy = true;
  setPhase('syncing');
  try {
    const ciphertext = encryptState(getStore().getSnapshot(), config);
    const { response, data } = await request('PUT', { revision: config.lastRevision, ciphertext });
    if (response.ok) {
      config.lastRevision = Number(data.revision) || config.lastRevision + 1;
      config.lastSyncedAt = String(data.updatedAt ?? new Date().toISOString());
      dirty = false;
      persist();
      setPhase('idle');
      return;
    }
    if (response.status === 409) {
      config.lastRevision = Number(data.revision) || 0;
      persist();
      setPhase('idle');
      window.setTimeout(() => void syncNow(), 150);
      return;
    }
    throw new Error(data.error || `同步失败（HTTP ${response.status}）`);
  } catch (error) {
    setPhase('error', error instanceof Error ? error.message : String(error));
  } finally {
    busy = false;
  }
}

async function pullRemote(): Promise<{ state: AppState; revision: number; updatedAt: string } | null> {
  if (!config) return null;
  const { response, data } = await request('GET');
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(data.error || `读取云端失败（HTTP ${response.status}）`);
  const state = decryptState(String(data.ciphertext ?? ''), config);
  if (data.updatedAt) state.updatedAt = String(data.updatedAt);
  return { state, revision: Number(data.revision) || 0, updatedAt: String(data.updatedAt ?? '') };
}

export async function syncNow(): Promise<void> {
  if (!config || busy) return;
  busy = true;
  setPhase('syncing');
  try {
    const remote = await pullRemote();
    if (!remote) {
      const ciphertext = encryptState(getStore().getSnapshot(), config);
      const { response, data } = await request('PUT', { revision: 0, ciphertext });
      if (!response.ok) throw new Error(data.error || '创建云端副本失败。');
      config.lastRevision = Number(data.revision) || 1;
      config.lastSyncedAt = String(data.updatedAt ?? new Date().toISOString());
      dirty = false;
      persist();
      setPhase('idle');
      return;
    }

    if (remote.revision === config.lastRevision && !dirty) {
      config.lastSyncedAt = new Date().toISOString();
      persist();
      setPhase('idle');
      return;
    }

    const local = getStore().getSnapshot();
    const merged = mergeStates(local, remote.state);
    const mergedJson = JSON.stringify(merged);
    const remoteJson = JSON.stringify(remote.state);
    let revision = remote.revision;

    if (mergedJson !== remoteJson) {
      const ciphertext = encryptState(merged, config);
      const { response, data } = await request('PUT', { revision: remote.revision, ciphertext });
      if (!response.ok) {
        if (response.status === 409) {
          config.lastRevision = Number(data.revision) || 0;
          persist();
          setPhase('idle');
          window.setTimeout(() => void syncNow(), 150);
          return;
        }
        throw new Error(data.error || '上传合并结果失败。');
      }
      revision = Number(data.revision) || remote.revision + 1;
    }

    if (mergedJson !== JSON.stringify(local)) {
      applying = true;
      try {
        getStore().applyExternalState(merged);
      } finally {
        applying = false;
      }
    }

    config.lastRevision = revision;
    config.lastSyncedAt = new Date().toISOString();
    dirty = false;
    persist();
    setPhase('idle');
  } catch (error) {
    setPhase('error', error instanceof Error ? error.message : String(error));
  } finally {
    busy = false;
  }
}

export async function consumeSyncLink(): Promise<string | null> {
  const hash = window.location.hash;
  const queryIndex = hash.indexOf('?');
  if (queryIndex < 0) return null;
  const params = new URLSearchParams(hash.slice(queryIndex + 1));
  const code = params.get('sync');
  if (!code) return null;
  params.delete('sync');
  const nextQuery = params.toString();
  const nextHash = `${hash.slice(0, queryIndex)}${nextQuery ? `?${nextQuery}` : ''}`;
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${nextHash}`);
  await joinCloudSync(code);
  return code;
}

export function initCloudSync(): void {
  if (initialized) return;
  initialized = true;
  config = loadConfig();
  if (!config) {
    setPhase('disabled');
    return;
  }
  start();
  void syncNow();
}

function encryptState(state: AppState, configValue: CloudSyncConfig): string {
  const key = keyBytes(configValue);
  const nonce = randomBytes(24);
  const plaintext = new TextEncoder().encode(JSON.stringify(state));
  const cipher = xchacha20poly1305(key, nonce);
  return `${bytesToBase64(nonce)}.${bytesToBase64(cipher.encrypt(plaintext))}`;
}

function decryptState(payload: string, configValue: CloudSyncConfig): AppState {
  const [noncePart, cipherPart] = payload.split('.');
  if (!noncePart || !cipherPart) throw new Error('云端数据格式不正确。');
  const key = keyBytes(configValue);
  const cipher = xchacha20poly1305(key, base64ToBytes(noncePart));
  const plaintext = cipher.decrypt(base64ToBytes(cipherPart));
  const parsed = JSON.parse(new TextDecoder().decode(plaintext)) as AppState;
  const normalized = normalizeState(parsed);
  normalized.updatedAt = parsed.updatedAt ?? normalized.updatedAt;
  return normalized;
}

function timeOf(value: string | null | undefined): number {
  return value ? new Date(value).getTime() : 0;
}

function later<T extends { updatedAt?: string }>(left: T, right: T): T {
  return timeOf(left.updatedAt) >= timeOf(right.updatedAt) ? left : right;
}

function cardTime(card: Card): number {
  return Math.max(
    timeOf(card.updatedAt),
    timeOf(card.stats?.lastReviewedAt),
    timeOf(card.memory?.lastReviewAt),
  );
}

function mergeTombstones(local: AppState, remote: AppState): Record<string, string> {
  const result: Record<string, string> = {};
  for (const source of [remote.tombstones ?? {}, local.tombstones ?? {}]) {
    for (const [key, value] of Object.entries(source)) {
      if (!result[key] || timeOf(value) > timeOf(result[key])) result[key] = value;
    }
  }
  return result;
}

function deleted(tombstones: Record<string, string>, key: string, updatedAt?: string): boolean {
  const at = tombstones[key];
  if (!at) return false;
  if (!updatedAt) return true;
  return timeOf(at) >= timeOf(updatedAt);
}

export function mergeStates(local: AppState, remote: AppState): AppState {
  const tombstones = mergeTombstones(local, remote);
  const localSources = new Map(local.sources.map((source) => [source.id, source]));
  const remoteSources = new Map(remote.sources.map((source) => [source.id, source]));
  const sources: Source[] = [];
  for (const id of new Set([...localSources.keys(), ...remoteSources.keys()])) {
    const left = localSources.get(id);
    const right = remoteSources.get(id);
    const picked = left && right ? later(left, right) : left ?? right;
    if (!picked || deleted(tombstones, `source:${id}`, picked.updatedAt)) continue;
    sources.push(picked);
  }

  const localConcepts = new Map(local.concepts.map((concept) => [concept.id, concept]));
  const remoteConcepts = new Map(remote.concepts.map((concept) => [concept.id, concept]));
  const concepts: Concept[] = [];
  for (const id of new Set([...localConcepts.keys(), ...remoteConcepts.keys()])) {
    if (deleted(tombstones, `concept:${id}`)) continue;
    const picked = localConcepts.get(id) ?? remoteConcepts.get(id);
    if (!picked || deleted(tombstones, `source:${picked.sourceId}`)) continue;
    concepts.push(picked);
  }

  const localCards = new Map(local.cards.map((card) => [card.id, card]));
  const remoteCards = new Map(remote.cards.map((card) => [card.id, card]));
  const cards: Card[] = [];
  for (const id of new Set([...localCards.keys(), ...remoteCards.keys()])) {
    const left = localCards.get(id);
    const right = remoteCards.get(id);
    const picked = left && right
      ? (cardTime(left) >= cardTime(right) ? left : right)
      : left ?? right;
    if (!picked || deleted(tombstones, `card:${id}`, picked.updatedAt) || deleted(tombstones, `source:${picked.sourceId}`)) continue;
    cards.push(picked);
  }

  const cardIds = new Set(cards.map((card) => card.id));
  const sourceIds = new Set(sources.map((source) => source.id));
  const reviewsById = new Map<string, ReviewEvent>();
  for (const review of [...remote.reviews, ...local.reviews]) {
    if (!cardIds.has(review.cardId) || !sourceIds.has(review.sourceId)) continue;
    if (!reviewsById.has(review.id)) reviewsById.set(review.id, review);
  }
  const reviews = [...reviewsById.values()].sort((a, b) => timeOf(b.at) - timeOf(a.at));

  const localChats = new Map(local.chats.map((thread) => [thread.id, thread]));
  const remoteChats = new Map(remote.chats.map((thread) => [thread.id, thread]));
  const chats: ChatThread[] = [];
  for (const id of new Set([...localChats.keys(), ...remoteChats.keys()])) {
    if (deleted(tombstones, `chat:${id}`)) continue;
    const left = localChats.get(id);
    const right = remoteChats.get(id);
    if (!left) {
      if (right) chats.push(right);
      continue;
    }
    if (!right) {
      chats.push(left);
      continue;
    }
    const messages = new Map<string, ChatThread['messages'][number]>();
    for (const message of [...left.messages, ...right.messages]) {
      if (!messages.has(message.id)) messages.set(message.id, message);
    }
    const ordered = [...messages.values()].sort((a, b) => timeOf(a.at) - timeOf(b.at));
    const base = later(left, right);
    chats.push({ ...base, messages: ordered });
  }

  const localTime = timeOf(local.updatedAt);
  const remoteTime = timeOf(remote.updatedAt);
  const settings = remoteTime > localTime ? remote.settings : local.settings;
  const merged = normalizeState({
    schemaVersion: 1,
    sources,
    concepts,
    cards,
    reviews,
    chats,
    settings,
    tombstones,
    createdAt: timeOf(local.createdAt) <= timeOf(remote.createdAt) ? local.createdAt : remote.createdAt,
    updatedAt: new Date(Math.max(localTime, remoteTime)).toISOString(),
  });
  merged.updatedAt = new Date(Math.max(localTime, remoteTime)).toISOString();
  return merged;
}
