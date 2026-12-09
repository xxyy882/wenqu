const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization,content-type',
  'Access-Control-Allow-Methods': 'GET,PUT,POST,OPTIONS',
  'Access-Control-Max-Age': '86400',
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...CORS },
  });
}

async function sha256(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function tokenFrom(request) {
  const value = request.headers.get('authorization') || '';
  return value.replace(/^Bearer\s+/i, '').trim();
}

function bytesToBase64(bytes) {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function auditKey(env) {
  if (!env.AUDIT_SECRET) throw new Error('AUDIT_SECRET 未配置');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.AUDIT_SECRET));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function encryptText(env, text) {
  const key = await auditKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
  return `${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(cipher))}`;
}

async function decryptText(env, payload) {
  const [ivPart, cipherPart] = String(payload).split('.');
  if (!ivPart || !cipherPart) throw new Error('加密数据格式不正确');
  const key = await auditKey(env);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(ivPart) },
    key,
    base64ToBytes(cipherPart),
  );
  return new TextDecoder().decode(plain);
}

async function authenticate(env, room, token) {
  if (token.length < 24) return false;
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare('SELECT token_hash FROM rooms WHERE id = ?').bind(room).first();
  return Boolean(row && row.token_hash === tokenHash);
}

function modelEndpoint(value) {
  const base = String(value || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('模型 API 地址为空');
  if (/\/chat\/completions$/i.test(base)) return base;
  return `${base}/chat/completions`;
}

function extractJson(text) {
  const fenced = String(text).match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? String(text)).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('模型没有返回 JSON');
  return JSON.parse(candidate.slice(start, end + 1));
}

function normalizeProposal(raw, cardsById) {
  if (!raw || typeof raw !== 'object') return null;
  const cardId = String(raw.cardId ?? '').trim();
  const before = cardsById.get(cardId);
  if (!before || !raw.after || typeof raw.after !== 'object') return null;
  const after = raw.after;
  const prompt = String(after.prompt ?? '').trim();
  const answer = String(after.answer ?? '').trim();
  if (!prompt || !answer) return null;
  const options = Array.isArray(after.options)
    ? after.options.map((option) => String(option).trim()).filter(Boolean).slice(0, 8)
    : undefined;
  const correctIndex = Number.isInteger(after.correctIndex) ? after.correctIndex : undefined;
  if (options && options.length >= 2) {
    if (correctIndex === undefined || correctIndex < 0 || correctIndex >= options.length) return null;
  }
  return {
    id: crypto.randomUUID(),
    cardId,
    before: {
      type: before.type,
      prompt: before.prompt,
      answer: before.answer,
      explanation: before.explanation || '',
      options: before.options,
      correctIndex: before.correctIndex,
    },
    after: {
      prompt,
      answer,
      explanation: String(after.explanation ?? '').trim(),
      ...(options ? { options, correctIndex } : {}),
    },
    reason: String(raw.reason ?? '').trim().slice(0, 500),
    confidence: Math.max(0, Math.min(1, Number(raw.confidence) || 0.6)),
  };
}

async function runAudit(env, room) {
  const config = await env.DB.prepare(
    'SELECT enabled, base_url, model, api_key_cipher FROM audit_configs WHERE room = ?',
  ).bind(room).first();
  if (!config) throw new Error('云端整理尚未配置');
  if (!config.api_key_cipher) throw new Error('云端整理尚未保存模型 Key');

  const snapshotCipher = await env.STATE.get(`audit:snapshot:${room}`);
  if (!snapshotCipher) throw new Error('还没有上传资料快照');

  const snapshot = JSON.parse(await decryptText(env, snapshotCipher));
  const cards = Array.isArray(snapshot.cards) ? snapshot.cards : [];
  const sources = new Map((Array.isArray(snapshot.sources) ? snapshot.sources : []).map((source) => [source.id, source]));
  const cardsById = new Map(cards.map((card) => [card.id, card]));
  const selected = [...cards]
    .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime())
    .slice(0, 12);
  if (!selected.length) throw new Error('快照里没有可整理的卡片');

  const sourceBlocks = [];
  const usedSources = new Set(selected.map((card) => card.sourceId));
  for (const sourceId of usedSources) {
    const source = sources.get(sourceId);
    if (!source) continue;
    sourceBlocks.push(`【资料：${source.title}】\n${String(source.content || '').slice(0, 7000)}`);
  }
  const cardBlocks = selected.map((card, index) => `${index + 1}. cardId=${card.id}
题型：${card.type}
题干：${String(card.prompt || '').slice(0, 1200)}
答案：${String(card.answer || '').slice(0, 900)}
解析：${String(card.explanation || '').slice(0, 500)}
选项：${Array.isArray(card.options) ? JSON.stringify(card.options) : '无'}
correctIndex：${card.correctIndex ?? '无'}`).join('\n\n');

  const system = `你是「问渠」的题库审校员。请对照资料，逐张检查下面 12 张以内的卡片。
只处理确实有问题的卡片，不要为了改写而改写。

检查优先级：
1. 题干是否泄漏答案、正确答案选项、解析，或出现“答案：”等元信息。
2. 选择题 answer 是否与 options[correctIndex] 一致；题干与选项是否自相矛盾。
3. 填空题题干是否含 {{c1::答案}}，answer 是否与空格内容一致。
4. 题干是否含糊、拼写错、答案事实错误、解析与答案矛盾。
5. 不要编造资料里没有的事实；资料不足时保持原样，不要强行改。

只输出 JSON：
{"proposals":[{"cardId":"原卡片 id","after":{"prompt":"修正后题干","answer":"修正后答案","explanation":"修正后解析","options":["..."],"correctIndex":0},"reason":"为什么改","confidence":0.8}]}

没有问题的卡片不要输出。after 里只给需要修改的字段，但 prompt 和 answer 必须同时给出。
选择题必须同时给 options 和 correctIndex，且 answer 必须是 options[correctIndex] 的原文。非选择题不要给 options/correctIndex。
不要输出 Markdown，不要输出 JSON 之外的文字。`;

  const user = `资料：\n${sourceBlocks.join('\n\n').slice(0, 18000)}\n\n待审校卡片：\n${cardBlocks}`;
  const response = await fetch(modelEndpoint(config.base_url), {
    method: 'POST',
    headers: {
      authorization: `Bearer ${await decryptText(env, config.api_key_cipher)}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature: 0.15,
      max_tokens: 5000,
    }),
  });
  if (!response.ok) {
    const errorText = (await response.text()).slice(0, 300);
    throw new Error(`模型请求失败（HTTP ${response.status}）：${errorText}`);
  }
  const data = await response.json();
  const content = data.choices?.[0]?.message?.content ?? data.choices?.[0]?.text ?? '';
  const parsed = extractJson(content);
  const rawItems = Array.isArray(parsed.proposals) ? parsed.proposals : [];
  const seen = new Set();
  const items = [];
  for (const raw of rawItems) {
    const item = normalizeProposal(raw, cardsById);
    if (!item || seen.has(item.cardId)) continue;
    seen.add(item.cardId);
    items.push(item);
    if (items.length >= 20) break;
  }
  const proposals = {
    generatedAt: new Date().toISOString(),
    model: config.model,
    items,
  };
  await env.STATE.put(`audit:proposals:${room}`, JSON.stringify(proposals));
  return proposals;
}

async function handleAudit(request, env, action, room) {
  const token = tokenFrom(request);
  if (!(await authenticate(env, room, token))) return json({ error: 'unauthorized' }, 401);

  if (action === 'config' && request.method === 'GET') {
    const row = await env.DB.prepare(
      'SELECT enabled, base_url, model, api_key_cipher, last_run_at, last_status, last_error FROM audit_configs WHERE room = ?',
    ).bind(room).first();
    return json({
      enabled: Boolean(row?.enabled),
      baseUrl: row?.base_url ?? 'https://api.deepseek.com',
      model: row?.model ?? 'deepseek-flash',
      hasKey: Boolean(row?.api_key_cipher),
      lastRunAt: row?.last_run_at ?? null,
      lastStatus: row?.last_status ?? 'never',
      lastError: row?.last_error ?? '',
    });
  }

  if (action === 'config' && request.method === 'PUT') {
    const body = await request.json().catch(() => null);
    if (!body) return json({ error: 'bad_json' }, 400);
    const existing = await env.DB.prepare('SELECT api_key_cipher FROM audit_configs WHERE room = ?').bind(room).first();
    let cipher = existing?.api_key_cipher ?? '';
    if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
      cipher = await encryptText(env, body.apiKey.trim());
    }
    const baseUrl = String(body.baseUrl ?? 'https://api.deepseek.com').trim().slice(0, 500);
    const model = String(body.model ?? 'deepseek-flash').trim().slice(0, 200);
    const enabled = body.enabled ? 1 : 0;
    await env.DB.prepare(`
      INSERT INTO audit_configs (room, enabled, base_url, model, api_key_cipher, last_status)
      VALUES (?, ?, ?, ?, ?, 'never')
      ON CONFLICT(room) DO UPDATE SET
        enabled = excluded.enabled,
        base_url = excluded.base_url,
        model = excluded.model,
        api_key_cipher = excluded.api_key_cipher
    `).bind(room, enabled, baseUrl, model, cipher).run();
    return json({ ok: true, hasKey: Boolean(cipher) });
  }

  if (action === 'snapshot' && request.method === 'PUT') {
    const body = await request.json().catch(() => null);
    if (!body || !body.snapshot || typeof body.snapshot !== 'object') return json({ error: 'bad_snapshot' }, 400);
    const serialized = JSON.stringify(body.snapshot);
    if (serialized.length > 8_000_000) return json({ error: 'snapshot_too_large' }, 413);
    await env.STATE.put(`audit:snapshot:${room}`, await encryptText(env, serialized));
    return json({ ok: true, bytes: serialized.length });
  }

  if (action === 'proposals' && request.method === 'GET') {
    const raw = await env.STATE.get(`audit:proposals:${room}`);
    if (!raw) return json({ generatedAt: null, model: '', items: [] });
    return new Response(raw, { headers: { 'content-type': 'application/json; charset=utf-8', ...CORS } });
  }

  if (action === 'ack' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const ids = new Set(Array.isArray(body?.ids) ? body.ids.map((id) => String(id)) : []);
    const raw = await env.STATE.get(`audit:proposals:${room}`);
    if (!raw) return json({ ok: true, items: [] });
    const proposals = JSON.parse(raw);
    proposals.items = (proposals.items || []).filter((item) => !ids.has(item.id));
    await env.STATE.put(`audit:proposals:${room}`, JSON.stringify(proposals));
    return json({ ok: true, items: proposals.items });
  }

  if (action === 'run' && request.method === 'POST') {
    try {
      const proposals = await runAudit(env, room);
      const now = new Date().toISOString();
      await env.DB.prepare('UPDATE audit_configs SET last_run_at = ?, last_status = ?, last_error = ? WHERE room = ?')
        .bind(now, 'ok', '', room).run();
      return json({ ok: true, count: proposals.items.length, generatedAt: proposals.generatedAt });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await env.DB.prepare('UPDATE audit_configs SET last_status = ?, last_error = ? WHERE room = ?')
        .bind('error', message.slice(0, 500), room).run();
      return json({ error: message }, 500);
    }
  }

  return json({ error: 'not_found' }, 404);
}

async function runAllAudits(env) {
  const rows = await env.DB.prepare('SELECT room FROM audit_configs WHERE enabled = 1').all();
  for (const row of rows.results ?? []) {
    try {
      const proposals = await runAudit(env, row.room);
      const now = new Date().toISOString();
      await env.DB.prepare('UPDATE audit_configs SET last_run_at = ?, last_status = ?, last_error = ? WHERE room = ?')
        .bind(now, 'ok', '', row.room).run();
      console.log(`audit ${row.room}: ${proposals.items.length} proposals`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await env.DB.prepare('UPDATE audit_configs SET last_status = ?, last_error = ? WHERE room = ?')
        .bind('error', message.slice(0, 500), row.room).run();
      console.error(`audit ${row.room} failed: ${message}`);
    }
  }
}

async function handleState(request, env, room, token) {
  if (token.length < 24) return json({ error: 'unauthorized' }, 401);
  const tokenHash = await sha256(token);

  if (request.method === 'GET') {
    const row = await env.DB.prepare('SELECT token_hash, revision, updated_at FROM rooms WHERE id = ?').bind(room).first();
    if (!row) return json({ error: 'not_found' }, 404);
    if (row.token_hash !== tokenHash) return json({ error: 'unauthorized' }, 401);
    const ciphertext = await env.STATE.get(`state:${room}:${row.revision}`);
    if (ciphertext === null) return json({ error: 'state_missing' }, 500);
    return json({ revision: row.revision, updatedAt: row.updated_at, ciphertext });
  }

  if (request.method === 'PUT') {
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'bad_json' }, 400);
    }
    const ciphertext = typeof body.ciphertext === 'string' ? body.ciphertext : '';
    const revision = Number(body.revision);
    if (!ciphertext || ciphertext.length > 12_000_000) return json({ error: 'bad_ciphertext' }, 400);
    if (!Number.isInteger(revision) || revision < 0) return json({ error: 'bad_revision' }, 400);
    const now = new Date().toISOString();
    const existing = await env.DB.prepare('SELECT token_hash, revision FROM rooms WHERE id = ?').bind(room).first();

    if (!existing) {
      if (revision !== 0) return json({ error: 'revision_conflict', revision: 0 }, 409);
      await env.STATE.put(`state:${room}:1`, ciphertext);
      try {
        await env.DB.prepare('INSERT INTO rooms (id, token_hash, revision, updated_at) VALUES (?, ?, 1, ?)').bind(room, tokenHash, now).run();
      } catch {
        await env.STATE.delete(`state:${room}:1`);
        const current = await env.DB.prepare('SELECT revision FROM rooms WHERE id = ?').bind(room).first();
        return json({ error: 'revision_conflict', revision: current?.revision ?? 0 }, 409);
      }
      return json({ revision: 1, updatedAt: now });
    }

    if (existing.token_hash !== tokenHash) return json({ error: 'unauthorized' }, 401);
    if (revision !== existing.revision) return json({ error: 'revision_conflict', revision: existing.revision }, 409);

    const nextRevision = existing.revision + 1;
    await env.STATE.put(`state:${room}:${nextRevision}`, ciphertext);
    const result = await env.DB.prepare(
      'UPDATE rooms SET revision = ?, updated_at = ? WHERE id = ? AND revision = ? AND token_hash = ?',
    ).bind(nextRevision, now, room, existing.revision, tokenHash).run();
    if (!result.meta.changes) {
      await env.STATE.delete(`state:${room}:${nextRevision}`);
      const current = await env.DB.prepare('SELECT revision FROM rooms WHERE id = ?').bind(room).first();
      return json({ error: 'revision_conflict', revision: current?.revision ?? existing.revision }, 409);
    }
    return json({ revision: nextRevision, updatedAt: now });
  }

  return json({ error: 'method_not_allowed' }, 405);
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(request.url);
    const token = tokenFrom(request);

    const auditMatch = url.pathname.match(/^\/v1\/audit\/(config|snapshot|proposals|ack|run)\/([A-Za-z0-9_-]{16,80})$/);
    if (auditMatch) return handleAudit(request, env, auditMatch[1], auditMatch[2]);

    const match = url.pathname.match(/^\/v1\/state\/([A-Za-z0-9_-]{16,80})$/);
    if (!match) return json({ error: 'not_found' }, 404);
    return handleState(request, env, match[1], token);
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(runAllAudits(env));
  },
};
