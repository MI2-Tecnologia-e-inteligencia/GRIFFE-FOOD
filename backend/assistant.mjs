import { operationAllowed } from './security-policy.mjs';
import { missingChecks } from './agent.mjs';

const allowed = new Set(('quem ficou ficando esta estao sem checklist check list checagem checagens abertura ' +
  'ontem hoje anteontem ha faz dois 2 um 1 dia dias ultimos anterior anteriores marcas marca quais qual ' +
  'nos nas no na de do da das dos nos ultimas nos com registro registros tem teve nenhum e desde ' +
  'mostra mostrar diga me por favor quero saber consulta consultar').split(' '));

const prompt = 'Classifique a pergunta em português. Responda exatamente 1 se pede somente ontem, ' +
  '2 se pede os dois dias completos anteriores a hoje, ou 0 para qualquer outro período ou intenção. Pergunta: ';

function classify(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  return text === '1' || text === '2' || text === '0' ? Number(text) : null;
}

async function reserve(env, now, provider) {
  const limit = Number(env.ASSISTANT_DAILY_CALLS ?? 0);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) return false;
  const day = now.toISOString().slice(0, 10);
  const count = await env.DB.prepare(`INSERT INTO assistant_budget(day, provider, calls)
    VALUES (?, ?, 1) ON CONFLICT(day, provider) DO UPDATE SET calls = calls + 1
    WHERE calls < ? RETURNING calls`).bind(day, provider, limit).first();
  return Boolean(count);
}

async function gemini(env, input) {
  const result = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text: input }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 32 },
      }),
      signal: AbortSignal.timeout(3000),
    },
  );
  if (!result.ok) return null;
  const payload = await result.json();
  return classify(payload.candidates?.[0]?.content?.parts?.[0]?.text);
}

async function workersAI(env, input) {
  const result = await env.AI.run('@cf/meta/llama-3.1-8b-instruct', {
    prompt: input, temperature: 0, max_tokens: 12,
  });
  return classify(result.response);
}

export async function answerChecklist(env, now, question) {
  const words = question.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const unsupported = { answer: 'Pergunte quem ficou sem checklist ontem ou nos dois dias completos anteriores.' };
  if (!words.length || words.length > 32 || !words.every(word => allowed.has(word)) ||
      !words.includes('sem') || !words.some(word => ['checklist', 'checagem', 'check'].includes(word))) {
    return unsupported;
  }

  const phrase = words.join(' ');
  let days = null;
  if (/\b(dois|2) dias\b/.test(phrase) && !words.some(word => ['hoje', 'desde', 'ontem', 'anteontem'].includes(word))) days = 2;
  else if (words.includes('ontem') && !words.some(word => ['anteontem', 'hoje', 'desde', 'dois', '2'].includes(word))) days = 1;
  else if (words.some(word => ['ontem', 'anteontem', 'hoje', 'desde'].includes(word))) return unsupported;

  if (days === null) {
    if (!words.some(word => ['anterior', 'anteriores'].includes(word))) return unsupported;
    if (!(await operationAllowed(env, 'model:use'))) return unsupported;
    // Send only controlled vocabulary. Names, records and original text stay in the Worker.
    for (const [name, active, run] of [
      ['gemini', env.GEMINI_API_KEY, gemini],
      ['workers-ai', env.AI, workersAI],
    ]) {
      if (!active) continue;
      if (!(await operationAllowed(env, 'model:use:' + name))) return unsupported;
      try {
        if (!(await reserve(env, now, name))) continue;
        days = await run(env, prompt + phrase);
        if (days !== null) break;
      } catch {
        // Provider failures leave the deterministic routes available.
      }
    }
  }
  if (days !== 1 && days !== 2) return unsupported;
  const data = await missingChecks(env.DB, now, days);
  const dates = data.dates.map(date => date.split('-').reverse().join('/')).join(' e ');
  const names = data.brands.map(brand => brand.name).join(', ');
  const answer = names ? `Sem registro em ${dates}: ${names}.` :
    `Nenhuma marca consultada ficou sem registro em todos os dias: ${dates}.`;
  return { ...data, answer };
}
