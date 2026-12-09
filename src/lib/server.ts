import type { AppState } from './types';

export interface ServerHealth {
  ok: boolean;
  app: 'wenqu';
  version: string;
  desktop: boolean;
  authRequired: boolean;
}

export interface ServerInfo {
  app: 'wenqu';
  version: string;
  desktop: boolean;
  port: number;
  lanUrls: string[];
  pairToken: string | null;
  revision: number;
  savedAt: string | null;
  storage: 'server';
}

export interface ServerConflict {
  state: AppState;
  revision: number;
  savedAt?: string | null;
}

export type ServerBoot =
  | { mode: 'local'; revision: 0; serverSeen: boolean }
  | { mode: 'server'; state: AppState | null; revision: number; info: ServerInfo | null; unauthorized?: false }
  | { mode: 'server'; state: null; revision: 0; info: ServerInfo | null; unauthorized: true; health: ServerHealth | null };

const TOKEN_KEY = 'wenqu.serverToken';
const SERVER_SEEN_KEY = 'wenqu.serverSeen';

export function captureServerToken(): void {
  try {
    const url = new URL(window.location.href);
    const token = url.searchParams.get('token') || url.searchParams.get('pair');
    if (!token) return;
    localStorage.setItem(TOKEN_KEY, token);
    url.searchParams.delete('token');
    url.searchParams.delete('pair');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // ignore malformed URL
  }
}

export function getServerToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setServerToken(token: string): void {
  if (!token.trim()) return;
  localStorage.setItem(TOKEN_KEY, token.trim());
  localStorage.setItem(SERVER_SEEN_KEY, '1');
}

export function hasSeenServer(): boolean {
  try {
    return localStorage.getItem(SERVER_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

function authHeaders(): Record<string, string> {
  const token = getServerToken();
  return token ? { 'X-Wenqu-Token': token } : {};
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 2500): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, credentials: 'same-origin' });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function detectServer(): Promise<ServerHealth | null> {
  try {
    const response = await fetchWithTimeout('/api/health', { headers: authHeaders() }, 900);
    if (!response.ok) return null;
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) return null;
    const data = (await response.json()) as Partial<ServerHealth>;
    if (!data.ok || data.app !== 'wenqu') return null;
    return data as ServerHealth;
  } catch {
    return null;
  }
}

export async function fetchServerInfo(): Promise<ServerInfo | null> {
  try {
    const response = await fetchWithTimeout('/api/info', { headers: authHeaders() });
    if (!response.ok) return null;
    return (await response.json()) as ServerInfo;
  } catch {
    return null;
  }
}

export async function loadServerState(): Promise<
  | { ok: true; state: AppState | null; revision: number; savedAt: string | null }
  | { ok: false; unauthorized: true }
  | { ok: false; unauthorized: false; error: string }
> {
  try {
    const response = await fetchWithTimeout('/api/state', { headers: authHeaders() }, 6000);
    if (response.status === 401) return { ok: false, unauthorized: true };
    if (!response.ok) {
      return { ok: false, unauthorized: false, error: `HTTP ${response.status}` };
    }
    const data = (await response.json()) as { state: AppState | null; revision?: number; savedAt?: string | null };
    return {
      ok: true,
      state: data.state ?? null,
      revision: typeof data.revision === 'number' ? data.revision : 0,
      savedAt: data.savedAt ?? null,
    };
  } catch (error) {
    return { ok: false, unauthorized: false, error: error instanceof Error ? error.message : '无法连接同步服务' };
  }
}

export async function saveServerState(
  state: AppState,
  baseRevision: number,
  keepalive = false,
): Promise<
  | { ok: true; revision: number }
  | { ok: false; conflict: ServerConflict }
  | { ok: false; unauthorized: true }
  | { ok: false; error: string }
> {
  try {
    const response = await fetchWithTimeout(
      '/api/state',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ state, baseRevision }),
        keepalive,
      },
      keepalive ? 1800 : 8000,
    );
    if (response.status === 409) {
      const data = (await response.json()) as ServerConflict;
      return { ok: false, conflict: data };
    }
    if (response.status === 401) return { ok: false, unauthorized: true };
    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status}` };
    }
    const data = (await response.json()) as { revision: number };
    return { ok: true, revision: data.revision };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '同步失败' };
  }
}

export async function bootstrapStorage(): Promise<ServerBoot> {
  captureServerToken();
  const health = await detectServer();
  if (!health) {
    return { mode: 'local', revision: 0, serverSeen: hasSeenServer() };
  }
  const loaded = await loadServerState();
  if (!loaded.ok && loaded.unauthorized) {
    return { mode: 'server', state: null, revision: 0, info: null, unauthorized: true, health };
  }
  const info = await fetchServerInfo();
  if (!loaded.ok) {
    return { mode: 'local', revision: 0, serverSeen: hasSeenServer() };
  }
  localStorage.setItem(SERVER_SEEN_KEY, '1');
  return { mode: 'server', state: loaded.state, revision: loaded.revision, info };
}
