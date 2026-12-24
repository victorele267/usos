const { redis, clientIp, secureHeaders } = require('../lib/admin-security');

async function locateIp(ip) {
  const octets = ip.split('.').map(Number);\n  const privateIp = octets.length === 4 && (octets[0] === 10 || octets[0] === 127 || (octets[0] === 192 && octets[1] === 168) || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31));\n  if (!ip || ip === 'unknown' || privateIp || ip === '::1') return '';
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1800);
    const response = await fetch('https://ipwho.is/' + encodeURIComponent(ip), { signal: controller.signal, headers: { Accept: 'application/json' } });
    clearTimeout(timeout);
    if (!response.ok) return '';
    const data = await response.json();
    if (!data.success) return '';
    return [data.city, data.region, data.country].filter(Boolean).join(', ').slice(0, 160);
  } catch { return ''; }
}

function detectSystem(ua) {
  if (/Windows NT 10\\.0/i.test(ua)) return 'Windows 10/11';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS';
  if (/CrOS/i.test(ua)) return 'ChromeOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Desconhecido';
}

module.exports = async function handler(req, res) {
  secureHeaders(res);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const page = typeof body.page === 'string' && /^\\/[a-zA-Z0-9/_-]{0,180}$/.test(body.page) ? body.page : '/';
    if (page.startsWith('/admin')) return res.status(204).end();
    const ua = String(req.headers['user-agent'] || '').slice(0, 500);
    const ip = String(clientIp(req)).slice(0, 64);
    const city = await locateIp(ip);
    const visit = {
      ip,
      city,
      timestamp: new Date().toISOString(),
      system: detectSystem(ua),
      userAgent: ua,
      page,
      referrer: typeof body.referrer === 'string' ? body.referrer.slice(0, 300) : ''
    };
    const script = "local ip=ARGV[1]; local value=ARGV[2]; local score=tonumber(ARGV[3]); local count=redis.call('HINCRBY',KEYS[1],ip,1); redis.call('HSET',KEYS[2],ip,value); redis.call('ZADD',KEYS[3],score,ip); local n=redis.call('ZCARD',KEYS[3]); if n>5000 then local old=redis.call('ZRANGE',KEYS[3],0,n-5001); for _,v in ipairs(old) do redis.call('HDEL',KEYS[1],v); redis.call('HDEL',KEYS[2],v); redis.call('ZREM',KEYS[3],v); end end; return count";
    await redis([['EVAL', script, '3', 'vortex:visits:counts', 'vortex:visits:latest', 'vortex:visits:index', ip, JSON.stringify(visit), visit.timestamp.replace(/\\D/g, '').slice(0, 14)]]);
    return res.status(204).end();
  } catch (error) {
    console.error('Falha ao registrar visita:', error.message);
    return res.status(503).json({ error: 'Não foi possível registrar a visita.' });
  }
};
