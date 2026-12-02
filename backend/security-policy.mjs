// Authentication and local role grants are server-owned. An optional external
// policy remains an additional veto; it never substitutes actor authentication.
export async function operationAllowed(env, action, brandId = null) {
  try {
    const actor = env.REQUEST_ACTOR;
    if (!actor) return false;
    let allowed = false;
    if (actor.role === 'service') {
      const actions = JSON.parse(env.SERVICE_ALLOWED_ACTIONS ?? '[]');
      allowed = Array.isArray(actions) && actions.includes(action);
    } else if (['admin','manager'].includes(actor.role)) {
      allowed = ['opening:write','opening:read','opening:missing:read','brands:read','alerts:read','assistant:read','setup:read'].includes(action);
    } else if (actor.role === 'viewer') {
      allowed = ['opening:read','opening:missing:read','brands:read','alerts:read','assistant:read'].includes(action);
    } else if (actor.role === 'operator') {
      allowed = action === 'brands:read' ||
        (['opening:write','opening:read','opening:missing:read'].includes(action) && brandId !== null && actor.brandIds.includes(brandId));
    }
    // Model calls are opt-in even for managers and service credentials.
    if (action.startsWith('model:') && env.MODEL_CALLS_ENABLED !== 'true') return false;
    if (!allowed) return false;
    if (!env.SECURITY_POLICY) return true;
    const result = await env.SECURITY_POLICY.fetch('https://authorization.internal/authorize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, brandId, subject:actor.subject, requestId: crypto.randomUUID() }),
      signal: AbortSignal.timeout(2000),
    });
    return result.ok && (await result.json()).allowed === true;
  } catch {
    return false;
  }
}
