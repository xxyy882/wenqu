import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const VERSION = '0.2.0';
const API_PREFIX = '/api/';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

function isLoopback(address = '') {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left ?? ''));
  const b = Buffer.from(String(right ?? ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function parseCookies(header = '') {
  const cookies = {};
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    cookies[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return cookies;
}

function privateIpScore(address) {
  if (address.startsWith('192.168.')) return 0;
  if (address.startsWith('10.')) return 1;
  if (address.startsWith('172.')) return 2;
  return 3;
}

export function lanAddresses() {
  const result = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal || entry.address.startsWith('169.254.')) continue;
      result.push(entry.address);
    }
  }
  return [...new Set(result)].sort((a, b) => privateIpScore(a) - privateIpScore(b));
}

async function readEnvelope(file) {
  try {
    const raw = await fsp.readFile(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.state && typeof parsed.revision === 'number') {
      return { revision: parsed.revision, state: parsed.state, savedAt: parsed.savedAt ?? null };
    }
    return { revision: 0, state: parsed, savedAt: null };
  } catch {
    return { revision: 0, state: null, savedAt: null };
  }
}

async function readOrCreateToken(file) {
  try {
    const existing = (await fsp.readFile(file, 'utf8')).trim();
    if (existing.length >= 16) return existing;
  } catch {
    // create below
  }
  const token = crypto.randomBytes(24).toString('base64url');
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, token, { encoding: 'utf8', mode: 0o600 });
  return token;
}

async function pruneBackups(dir) {
  try {
    const files = (await fsp.readdir(dir))
      .filter((name) => /^state-.*\.json$/.test(name))
      .sort()
      .reverse();
    for (const name of files.slice(30)) {
      await fsp.unlink(path.join(dir, name)).catch(() => undefined);
    }
  } catch {
    // no backups yet
  }
}

function sendJSON(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, limit = 30 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('请求体太大。'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new Error('请求体不是合法 JSON。'));
      }
    });
    req.on('error', reject);
  });
}

export async function startWenquServer(options = {}) {
  const rootDir = options.rootDir ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const distDir = path.resolve(options.distDir ?? path.join(rootDir, 'dist'));
  const dataDir = path.resolve(options.dataDir ?? path.join(rootDir, '.wenqu-data'));
  const preferredPort = Number(options.port ?? 5199);
  const host = options.host ?? '0.0.0.0';
  const desktop = Boolean(options.desktop);
  const onLog = options.onLog ?? (() => undefined);

  await fsp.mkdir(dataDir, { recursive: true });
  const statePath = path.join(dataDir, 'state.json');
  const tokenPath = path.join(dataDir, 'access-token.txt');
  const backupDir = path.join(dataDir, 'backups');
  await fsp.mkdir(backupDir, { recursive: true });

  const token = await readOrCreateToken(tokenPath);
  let envelope = await readEnvelope(statePath);
  let state = envelope.state;
  let revision = envelope.revision;
  let writeQueue = Promise.resolve();

  async function persist(nextState) {
    const nextRevision = revision + 1;
    const next = { revision: nextRevision, state: nextState, savedAt: new Date().toISOString() };
    const temp = `${statePath}.${process.pid}.tmp`;
    await fsp.writeFile(temp, JSON.stringify(next), 'utf8');
    if (state) {
      const backupName = `state-${String(revision).padStart(6, '0')}.json`;
      await fsp.writeFile(path.join(backupDir, backupName), JSON.stringify({ revision, state }), 'utf8').catch(() => undefined);
    }
    await fsp.rename(temp, statePath);
    state = nextState;
    revision = nextRevision;
    envelope = next;
    await pruneBackups(backupDir);
    return { revision, savedAt: next.savedAt };
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host || '127.0.0.1'}`);
    const remote = req.socket.remoteAddress ?? '';
    const loopback = isLoopback(remote);
    const provided = req.headers['x-wenqu-token'] || parseCookies(req.headers.cookie).wenqu_token;
    const authorized = loopback || safeEqual(provided, token);

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');

    if (url.pathname === '/api/health') {
      sendJSON(res, 200, { ok: true, app: 'wenqu', version: VERSION, desktop, authRequired: true });
      return;
    }

    if (url.pathname.startsWith(API_PREFIX)) {
      if (!authorized) {
        sendJSON(res, 401, { error: 'unauthorized', message: '需要配对码。请在电脑上打开问渠 → 设置 → 手机访问，重新扫码。' });
        return;
      }
      try {
        if (req.method === 'GET' && url.pathname === '/api/info') {
          sendJSON(res, 200, {
            app: 'wenqu',
            version: VERSION,
            desktop,
            port: server.address()?.port,
            lanUrls: lanAddresses().map((address) => `http://${address}:${server.address()?.port}`),
            pairToken: loopback ? token : null,
            revision,
            savedAt: envelope.savedAt,
            storage: 'server',
          });
          return;
        }
        if (req.method === 'GET' && url.pathname === '/api/state') {
          sendJSON(res, 200, { state, revision, savedAt: envelope.savedAt });
          return;
        }
        if (req.method === 'PUT' && url.pathname === '/api/state') {
          const body = await readBody(req);
          if (!body || typeof body !== 'object' || !body.state || !Array.isArray(body.state.sources) || !Array.isArray(body.state.cards)) {
            sendJSON(res, 400, { error: 'invalid_state', message: '数据格式不正确。' });
            return;
          }
          if (typeof body.baseRevision === 'number' && body.baseRevision !== revision) {
            sendJSON(res, 409, { error: 'conflict', message: '另一台设备已经更新了数据。', state, revision, savedAt: envelope.savedAt });
            return;
          }
          writeQueue = writeQueue.then(async () => {
            if (typeof body.baseRevision === 'number' && body.baseRevision !== revision) {
              writeQueue = Promise.resolve();
              return;
            }
            await persist(body.state);
          });
          await writeQueue;
          sendJSON(res, 200, { ok: true, revision, savedAt: envelope.savedAt });
          return;
        }
        sendJSON(res, 404, { error: 'not_found' });
      } catch (error) {
        sendJSON(res, 400, { error: 'request_failed', message: error instanceof Error ? error.message : String(error) });
      }
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400).end('Bad request');
      return;
    }

    const queryToken = url.searchParams.get('token');
    if (queryToken && safeEqual(queryToken, token)) {
      res.setHeader('Set-Cookie', `wenqu_token=${encodeURIComponent(token)}; Path=/; SameSite=Lax; Max-Age=31536000`);
    }

    let filePath = path.resolve(distDir, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (filePath !== distDir && !filePath.startsWith(`${distDir}${path.sep}`)) {
      res.writeHead(403).end('Forbidden');
      return;
    }

    let stat;
    try {
      stat = await fsp.stat(filePath);
      if (stat.isDirectory()) {
        filePath = path.join(filePath, 'index.html');
        stat = await fsp.stat(filePath);
      }
    } catch {
      const extension = path.extname(pathname);
      if (!extension) {
        filePath = path.join(distDir, 'index.html');
        stat = await fsp.stat(filePath).catch(() => null);
      }
      if (!stat) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
        return;
      }
    }

    const extension = path.extname(filePath).toLowerCase();
    const isIndex = path.basename(filePath) === 'index.html';
    const isHashedAsset = filePath.includes(`${path.sep}assets${path.sep}`) && /-[A-Za-z0-9_-]{8,}\./.test(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[extension] ?? 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': isIndex ? 'no-cache' : isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      'Service-Worker-Allowed': '/',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });

  const port = await new Promise((resolve, reject) => {
    let attempt = preferredPort;
    const tryListen = () => {
      const onError = (error) => {
        server.off('listening', onListening);
        if (error.code === 'EADDRINUSE' && attempt < preferredPort + 20) {
          attempt += 1;
          tryListen();
          return;
        }
        reject(error);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve(attempt);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(attempt, host);
    };
    tryListen();
  });

  const actualPort = server.address()?.port ?? port;
  const lanUrls = lanAddresses().map((address) => `http://${address}:${actualPort}`);
  const info = {
    port: actualPort,
    host,
    dataDir,
    statePath,
    token,
    lanUrls,
    url: `http://127.0.0.1:${actualPort}`,
  };
  onLog(`问渠 server listening on ${info.url}`);
  for (const lanUrl of lanUrls) onLog(`  手机访问: ${lanUrl}/?token=${token}`);

  return {
    ...info,
    desktop,
    version: VERSION,
    server,
    getState: () => ({ state, revision, savedAt: envelope.savedAt }),
    async close() {
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

// Allow running the server directly for development or a portable "server only" mode.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => {
    const index = process.argv.indexOf(name);
    return index >= 0 ? process.argv[index + 1] : fallback;
  };
  const dataDir = arg('--data', path.join(process.cwd(), 'data'));
  const port = Number(arg('--port', '5199'));
  const instance = await startWenquServer({
    port,
    dataDir,
    desktop: false,
    onLog: (message) => console.log(message),
  });
  console.log(`数据目录: ${instance.dataDir}`);
  console.log(`本机打开: ${instance.url}`);
  console.log('按 Ctrl+C 停止。');
  const shutdown = async () => {
    await instance.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
