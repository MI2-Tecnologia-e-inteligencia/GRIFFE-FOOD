import { createRemoteJWKSet, jwtVerify } from 'jose';

const roles = new Set(['admin', 'manager', 'viewer', 'operator']);

async function tokenMatches(provided, secret) {
  if (typeof provided !== 'string' || !provided || provided.length > 4096 || typeof secret !== 'string' || secret.length < 32) return false;
  const bytes = x => new TextEncoder().encode(x);
  const key = await crypto.subtle.importKey('raw', bytes(secret), {name:'HMAC', hash:'SHA-256'}, false, ['verify']);
  const candidate = await crypto.subtle.importKey('raw', bytes(provided), {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
  const challenge = bytes('griffe-food-service');
  return crypto.subtle.verify('HMAC', key, await crypto.subtle.sign('HMAC', candidate, challenge), challenge);
}

/** keySet is a code-owned test seam; never loaded from requests or env JSON. */
export async function authenticate(request, env, {keySet} = {}) {
  try {
    const bearer = request.headers.get('Authorization');
    if (env.SERVICE_API_ENABLED === 'true' && bearer?.startsWith('Bearer ') &&
        await tokenMatches(bearer.slice(7), env.CHECKLIST_API_TOKEN))
      return Object.freeze({subject:'service:checklist', displayName:'Integração de serviço', role:'service', brandIds:[]});
    if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.ACCESS_TEAM_DOMAIN ?? '') ||
        typeof env.ACCESS_AUD !== 'string' || !env.ACCESS_AUD.trim()) return null;
    const token = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!token || token.length > 8192) return null;
    const keys = keySet ?? createRemoteJWKSet(new URL(env.ACCESS_TEAM_DOMAIN + '/cdn-cgi/access/certs'), {timeoutDuration:3000});
    const {payload} = await jwtVerify(token, keys, {issuer:env.ACCESS_TEAM_DOMAIN, audience:env.ACCESS_AUD,
      algorithms:['RS256'], requiredClaims:['sub','exp','iat','iss','aud'], clockTolerance:5});
    if (typeof payload.sub !== 'string' || payload.sub.length > 256) return null;
    const user = await env.DB.prepare('SELECT subject, display_name, role FROM access_users WHERE subject = ? AND active = 1').bind(payload.sub).first();
    if (!user || !roles.has(user.role)) return null;
    const {results} = await env.DB.prepare('SELECT a.brand_id FROM user_brand_access a JOIN brands b ON b.id=a.brand_id WHERE a.subject = ? AND b.active = 1').bind(user.subject).all();
    return Object.freeze({subject:user.subject, displayName:user.display_name, role:user.role,
      brandIds:Object.freeze(results.map(row=>row.brand_id))});
  } catch { return null; }
}
