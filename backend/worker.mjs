import { operationAllowed } from './security-policy.mjs';
import { authenticate } from './auth.mjs';
import { answerChecklist } from './assistant.mjs';
import { summarize } from '../opening.mjs';

import { localClock, missingChecks, openingAlerts, runOpeningCycle } from './agent.mjs';

const response = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

const denied = () => response({ error: 'Acesso negado.' }, 403);

function businessDate(now) {
  return localClock(now).date;
}

async function schemaReady(db) {
  try {
    const {results} = await db.prepare('SELECT key,value FROM backend_metadata').all();
    const metadata = Object.fromEntries(results.map(row=>[row.key,row.value]));
    return metadata.territory === 'GRIFFE_FOOD' && metadata.schema_version === '4';
  } catch { return false; }
}

async function fingerprint(data) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data)));
  return Array.from(new Uint8Array(bytes), x=>x.toString(16).padStart(2,'0')).join('');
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
  const { brandId, configVersion, answers } = data ?? {};
  const idempotencyKey = request.headers.get('Idempotency-Key');
  if (typeof brandId !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(brandId) ||
      !Number.isSafeInteger(configVersion) || configVersion < 1 ||
      !/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey ?? '') ||
      !answers || typeof answers !== 'object' || Array.isArray(answers)) {
    return response({ error: 'Checklist inválido.' }, 400);
  }
  if (!(await operationAllowed(env, 'opening:write', brandId))) return denied();
  const db = env.DB;
  const actor = env.REQUEST_ACTOR;
  const canonical = Object.fromEntries(Object.keys(answers).sort().map(key=>[key,answers[key]]));
  const payloadHash = await fingerprint({brandId,configVersion,answers:canonical});
  const previous = () => db.prepare('SELECT id,payload_hash,answers FROM opening_checks WHERE subject_id=? AND idempotency_key=?')
    .bind(actor.subject,idempotencyKey).first();
  const replay = row => row.payload_hash !== payloadHash
    ? response({error:'Idempotency-Key já usada para outra checagem.'},409)
    : response({id:row.id,replayed:true,status:summarize({pending:JSON.parse(row.answers).filter(item=>item.answer==='pending')})});
  const existing = await previous();
  if (existing) return replay(existing);
  const brand = await db.prepare('SELECT items,config_version FROM brands WHERE id = ? AND active=1').bind(brandId).first();
  if (!brand) return response({ error: 'Marca não encontrada.' }, 404);
  if (brand.config_version !== configVersion) return response({error:'Checklist alterado. Atualize os itens antes de enviar.'},409);
  const items = JSON.parse(brand.items);
  if (Object.keys(answers).length !== items.length ||
      !items.every(({ id }) => answers[id] === 'ok' || answers[id] === 'pending')) {
    return response({ error: 'Responda todos os itens da marca.' }, 400);
  }
  const snapshot = items.map(item => ({ ...item, answer: answers[item.id] }));
  const id = crypto.randomUUID();
  await db.batch([
    db.prepare(`INSERT INTO opening_checks
      (id,brand_id,business_date,submitted_at,operator,answers,subject_id,idempotency_key,payload_hash,config_version)
      SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS
      (SELECT 1 FROM brands WHERE id=? AND active=1 AND config_version=?) ON CONFLICT DO NOTHING`)
      .bind(id,brandId,businessDate(now),now.toISOString(),actor.displayName,JSON.stringify(snapshot),actor.subject,idempotencyKey,payloadHash,configVersion,brandId,configVersion),
    db.prepare(`INSERT INTO audit_events(id,subject_id,action,brand_id,check_id,occurred_at)
      SELECT ?,?,'opening:write',?,id,? FROM opening_checks WHERE id=?`)
      .bind(crypto.randomUUID(),actor.subject,brandId,now.toISOString(),id),
  ]);
  const stored = await previous();
  if (!stored) return response({error:'Checklist alterado durante o envio. Atualize os itens.'},409);
  if (stored.id !== id) return replay(stored);
  return response({ id, status: summarize({ pending: snapshot.filter(item => item.answer === 'pending') }) }, 201);
}

async function dashboard(db, date, brandId = null) {
  const { results } = await db.prepare(`SELECT b.id, b.name, c.submitted_at, c.operator, c.answers
    FROM brands b LEFT JOIN opening_checks c ON c.id = (
      SELECT id FROM opening_checks WHERE brand_id = b.id AND business_date = ?
      ORDER BY submitted_at DESC, rowid DESC LIMIT 1
    )
    WHERE b.active=1 AND (? IS NULL OR b.id=?)
    ORDER BY b.name, b.id`).bind(date,brandId,brandId).all();
  return response({ date, brands: results.map(({ id, name, submitted_at, operator, answers }) => {
    const pending = answers ? JSON.parse(answers).filter(item => item.answer === 'pending') : [];
    return { id, name, submittedAt: submitted_at, operator, pending,
      status: summarize(answers ? { pending } : null) };
  }) });
}

// Code-owned injection supports signed local JWT integration tests. Production
// always uses authenticate; a request cannot choose or replace this function.
export function createWorker({identify=authenticate}={}) { return {
  async scheduled(controller, env) {
    if (env.CYCLE_ENABLED !== 'true' || !env.DB || !await schemaReady(env.DB)) return;
    const cycleEnv = {...env, REQUEST_ACTOR:{subject:'system:opening-cycle',role:'service'},
      SERVICE_ALLOWED_ACTIONS:'["opening:cycle"]'};
    if (!(await operationAllowed(cycleEnv, 'opening:cycle'))) return;
    await runOpeningCycle(env.DB, new Date(controller.scheduledTime));
  },
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (!env.DB) return response({ error: 'Serviço indisponível.' }, 503);
    try {
      if (!await schemaReady(env.DB)) return response({error:'Backend não configurado.'},503);
      if (request.method === 'GET' && path === '/health') return response({status:'ok'});
      const actor = await identify(request,env);
      if (!actor) return response({error:'Acesso negado.'},401);
      env = {...env, REQUEST_ACTOR:actor};
      if (request.method === 'POST' && request.headers.has('Origin') &&
          request.headers.get('Origin') !== (env.APP_ORIGIN || new URL(request.url).origin)) return denied();
      const now = new Date();
      if (request.method === 'GET' && path === '/api/setup') {
        if (!(await operationAllowed(env,'setup:read'))) return denied();
        const counts = await env.DB.prepare(`SELECT
          (SELECT count(*) FROM brands WHERE active=1) AS brands,
          (SELECT count(*) FROM access_users WHERE active=1) AS users,
          (SELECT count(*) FROM opening_schedule) AS schedules`).first();
        return response({status:counts.brands && counts.users ? 'CONFIGURED' : 'WAITING_CONFIGURATION',...counts});
      }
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
        const brandId = new URL(request.url).searchParams.get('brand');
        if (!(await operationAllowed(env, 'opening:read',brandId))) return denied();
        return await dashboard(env.DB, businessDate(now),brandId);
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
        const scope = actor.role === 'operator' ? actor.subject : null;
        const { results } = await env.DB.prepare(`SELECT b.id,b.name,b.items,b.config_version AS configVersion
          FROM brands b WHERE b.active=1 AND (? IS NULL OR EXISTS
          (SELECT 1 FROM user_brand_access a WHERE a.subject=? AND a.brand_id=b.id)) ORDER BY b.name,b.id`).bind(scope,scope).all();
        return response({ brands: results.map(brand => ({ ...brand, items: JSON.parse(brand.items) })) });
      }
      if (request.method === 'POST' && path === '/api/opening') return await register(request, env, now);
      return response({ error: 'Rota não encontrada.' }, 404);
    } catch {
      console.error(JSON.stringify({event:'griffe_backend_request_failed',requestId:crypto.randomUUID()}));
      return response({ error: 'Falha ao processar o checklist.' }, 500);
    }
  },
}; }

export default createWorker();
