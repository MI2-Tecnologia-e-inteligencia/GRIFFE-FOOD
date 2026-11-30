// Public adapter contract. The policy service is bound in the deployment environment.
export async function operationAllowed(env, action, brandId = null) {
  if (!env.SECURITY_POLICY) return false;
  try {
    const result = await env.SECURITY_POLICY.fetch('https://authorization.internal/authorize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, brandId, requestId: crypto.randomUUID() }),
      signal: AbortSignal.timeout(2000),
    });
    return result.ok && (await result.json()).allowed === true;
  } catch {
    return false;
  }
}
