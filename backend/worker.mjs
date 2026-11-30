import { operationAllowed } from './security-policy.mjs';
import { answerChecklist } from './assistant.mjs';
import { summarize } from '../opening.mjs';

import { localClock, missingChecks, openingAlerts, runOpeningCycle } from './agent.mjs';

const response = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

const denied = () => response({ error: 'Acesso negado.' }, 403);

function businessDate(now) {
  return localClock(now).date;
}

async function authorized(request, secret) {
  const provided = request.headers.get('Authorization');
  if (!provided?.startsWith('Bearer ')) return false;
  const encode = value => new TextEncoder().encode(value);
  const key = await crypto.subtle.importKey(
    'raw', encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'],
  );
  const supplied = provided.slice(7);
  if (!supplied) return false;
  const suppliedKey = await crypto.subtle.importKey(
    'raw', encode(supplied), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const challenge = encode('opening-checklist');
  const signature = await crypto.subtle.sign('HMAC', suppliedKey, challenge);
  return crypto.subtle.verify('HMAC', key, signature, challenge);
}

async function readJson(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return response({ error: 'Envie JSON.' }, 415);
  }
  let data;
  try {
    const reader = request.body?.getReader();
    if (!reader) return response({ error: 'Envie o checklist.' }, 400);
    const decoder = new TextDecoder();
    let body = '';
    let size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16384) {
        await reader.cancel();
        return response({ error: 'Checklist muito grande.' }, 413);
      }
      body += decoder.decode(value, { stream: true });
    }
    data = JSON.parse(body + decoder.decode());
    return { data };
  } catch {
    return response({ error: 'JSON inválido.' }, 400);
  }

}

async function register(request, env, now) {
  const payload = await readJson(request);
  if (payload instanceof Response) return payload;
  const { data } = payload;
  const { brandId, operator, answers } = data ?? {};
  if (typeof brandId !== 'string' || brandId.length > 80 ||
      typeof operator !== 'string' || !operator.trim() || operator.trim().length > 80 ||
      !answers || typeof answers !== 'object' || Array.isArray(answers)) {
    return response({ error: 'Checklist inválido.' }, 400);
  }
  if (!(await operationAllowed(env, 'opening:write', brandId))) return denied();
  const db = env.DB;
  const brand = await db.prepare('SELECT items FROM brands WHERE id = ?').bind(brandId).first();
  if (!brand) return response({ error: 'Marca não encontrada.' }, 404);
  const items = JSON.parse(brand.items);
  if (Object.keys(answers).length !== items.length ||
      !items.every(({ id }) => answers[id] === 'ok' || answers[id] === 'pending')) {
    return response({ error: 'Responda todos os itens da marca.' }, 400);
  }
  const snapshot = items.map(item => ({ ...item, answer: answers[item.id] }));
  const id = crypto.randomUUID();
  await db.prepare(`INSERT INTO opening_checks
    (id, brand_id, business_date, submitted_at, operator, answers) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(id, brandId, businessDate(now), now.toISOString(), operator.trim(), JSON.stringify(snapshot)).run();
  return response({ id, status: summarize({ pending: snapshot.filter(item => item.answer === 'pending') }) }, 201);
}

async function dashboard(db, date) {
  const { results } = await db.prepare(`SELECT b.id, b.name, c.submitted_at, c.operator, c.answers
    FROM brands b LEFT JOIN opening_checks c ON c.id = (
      SELECT id FROM opening_checks WHERE brand_id = b.id AND business_date = ?
      ORDER BY submitted_at DESC, rowid DESC LIMIT 1
    )
    ORDER BY b.name, b.id`).bind(date).all();
  return response({ date, brands: results.map(({ id, name, submitted_at, operator, answers }) => {
    const pending = answers ? JSON.parse(answers).filter(item => item.answer === 'pending') : [];
    return { id, name, submittedAt: submitted_at, operator, pending,
      status: summarize(answers ? { pending } : null) };
  }) });
}

export default {
  async scheduled(controller, env) {
    if (!(await operationAllowed(env, 'opening:cycle'))) return;
    await runOpeningCycle(env.DB, new Date(controller.scheduledTime));
  },
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (!env.DB || !env.CHECKLIST_API_TOKEN) return response({ error: 'Serviço indisponível.' }, 503);
    try {
      if (!(await authorized(request, env.CHECKLIST_API_TOKEN))) return response({ error: 'Acesso negado.' }, 401);
      const now = new Date();
      if (request.method === 'POST' && path === '/api/agent/ask') {
        if (!(await operationAllowed(env, 'assistant:read'))) return denied();
        const payload = await readJson(request);
        if (payload instanceof Response) return payload;
        const question = payload.data?.question;
        if (typeof question !== 'string' || !question.trim() || question.length > 160) {
          return response({ error: 'Pergunta inválida.' }, 400);
        }
        return response(await answerChecklist(env, now, question));
      }
      if (request.method === 'GET' && path === '/api/opening') {
        if (!(await operationAllowed(env, 'opening:read'))) return denied();
        return await dashboard(env.DB, businessDate(now));
      }
      if (request.method === 'GET' && path === '/api/agent/missing') {
        const params = new URL(request.url).searchParams;
        const days = params.get('days') ?? '1';
        const brandId = params.get('brand');
        if (!['1', '2'].includes(days) || (brandId !== null && (!brandId || brandId.length > 80))) {
          return response({ error: 'Consulta inválida.' }, 400);
        }
        if (!(await operationAllowed(env, 'opening:missing:read', brandId))) return denied();
        if (brandId && !(await env.DB.prepare('SELECT id FROM brands WHERE id = ?').bind(brandId).first())) {
          return response({ error: 'Marca não encontrada.' }, 404);
        }
        return response(await missingChecks(env.DB, now, Number(days), brandId));
      }
      if (request.method === 'GET' && path === '/api/agent/alerts') {
        if (!(await operationAllowed(env, 'alerts:read'))) return denied();
        return response(await openingAlerts(env.DB, now));
      }
      if (request.method === 'GET' && path === '/api/brands') {
        if (!(await operationAllowed(env, 'brands:read'))) return denied();
        const { results } = await env.DB.prepare('SELECT id, name, items FROM brands ORDER BY name, id').all();
        return response({ brands: results.map(brand => ({ ...brand, items: JSON.parse(brand.items) })) });
      }
      if (request.method === 'POST' && path === '/api/opening') return await register(request, env, now);
      return response({ error: 'Rota não encontrada.' }, 404);
    } catch {
      return response({ error: 'Falha ao processar o checklist.' }, 500);
    }
  },
};
