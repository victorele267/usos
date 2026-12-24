const { redis, safeEqual, createSession, clientIp, sameOrigin, secureHeaders } = require('../lib/admin-security');

module.exports = async function handler(req, res) {
  secureHeaders(res);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });
  if (!sameOrigin(req)) return res.status(403).json({ error: 'Origem não autorizada.' });

  try {
    const username = process.env.ADMIN_USERNAME || '';
    const password = process.env.ADMIN_PASSWORD || '';
    if (!username || !password || password.length < 14) {
      return res.status(503).json({ error: 'Credenciais administrativas não configuradas corretamente.' });
    }

    const ip = clientIp(req);
    const key = 'vortex:login-attempts:' + require('node:crypto').createHash('sha256').update(ip).digest('hex');
    const counts = await redis([['INCR', key], ['EXPIRE', key, '900']]);
    if (Number(counts[0]) > 8) return res.status(429).json({ error: 'Muitas tentativas. Aguarde 15 minutos.' });

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const inputUser = String(body.username || '');
    const inputPass = String(body.password || '');
    if (inputUser.length > 80 || inputPass.length > 200) {
      return res.status(400).json({ error: 'Dados de login inválidos.' });
    }

    const valid = safeEqual(inputUser, username) && safeEqual(inputPass, password);
    if (!valid) return res.status(401).json({ error: 'Usuário ou senha incorretos.' });

    await redis([['DEL', key]]);
    res.setHeader('Set-Cookie', 'vortex_admin=' + createSession(username) + '; Path=/api/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800');
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('Falha no login administrativo:', error.message);
    return res.status(503).json({ error: 'Serviço administrativo indisponível.' });
  }
};
