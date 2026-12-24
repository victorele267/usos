const crypto = require('node:crypto');

function redisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL ||
    process.env.KV_REST_API_URL ||
    process.env.VORTEXMUSIC_CONNECTION_KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    process.env.VORTEXMUSIC_CONNECTION_KV_REST_API_TOKEN;
  if (!url || !token) throw new Error('Banco de dados não configurado.');
  return { url: url.replace(/\/$/, ''), token };
}

async function redis(commands) {
  const { url, token } = redisConfig();
  const response = await fetch(url + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new Error('Falha no banco de dados.');
  const result = await response.json();
  if (!Array.isArray(result) || result.some(item => item.error)) throw new Error('Falha ao executar operação no banco.');
  return result.map(item => item.result);
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function sessionSecret() {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error('ADMIN_SESSION_SECRET precisa ter pelo menos 32 caracteres.');
  return secret;
}

function sign(value) {
  return crypto.createHmac('sha256', sessionSecret()).update(value).digest('base64url');
}

function createSession(username) {
  const payload = Buffer.from(JSON.stringify({ u: username, exp: Date.now() + 8 * 60 * 60 * 1000 })).toString('base64url');
  return payload + '.' + sign(payload);
}

function validSession(req) {
  const cookie = req.headers.cookie || '';
  const match = cookie.match(/(?:^|;\\s*)vortex_admin=([^;]+)/);
  if (!match) return false;
  const parts = match[1].split('.');
  if (parts.length !== 2 || !safeEqual(sign(parts[0]), parts[1])) return false;
  try {
    const data = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    return data.u === process.env.ADMIN_USERNAME && Number(data.exp) > Date.now();
  } catch { return false; }
}

function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const ip = (Array.isArray(forwarded) ? forwarded[0] : String(forwarded || '')).split(',')[0].trim();
  return ip || req.headers['x-real-ip'] || 'desconhecido';
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  const host = req.headers.host;
  return !origin || (host && new URL(origin).host === host);
}

function secureHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}

module.exports = { redis, safeEqual, createSession, validSession, clientIp, sameOrigin, secureHeaders };
