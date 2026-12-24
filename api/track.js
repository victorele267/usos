const { redis, clientIp, secureHeaders } = require('../lib/admin-security');

function detectSystem(ua) {
  if (/Windows NT 10\.0/i.test(ua)) return 'Windows 10/11';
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
    const page = typeof body.page === 'string' && /^\/[a-zA-Z0-9/_-]{0,180}$/.test(body.page) ? body.page : '/';
    if (page.startsWith('/admin')) return res.status(204).end();
    const ua = String(req.headers['user-agent'] || '').slice(0, 500);
    const visit = {
      id: require('node:crypto').randomUUID(),
      timestamp: new Date().toISOString(),
      ip: String(clientIp(req)).slice(0, 64),
      system: detectSystem(ua),
      userAgent: ua,
      page,
      referrer: typeof body.referrer === 'string' ? body.referrer.slice(0, 300) : ''
    };
    await redis([['LPUSH', 'vortex:visits', JSON.stringify(visit)], ['LTRIM', 'vortex:visits', '0', '4999']]);
    return res.status(204).end();
  } catch (error) {
    console.error('Falha ao registrar visita:', error.message);
    return res.status(503).json({ error: 'Não foi possível registrar a visita.' });
  }
};
