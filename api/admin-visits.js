const { redis, validSession, secureHeaders } = require('../lib/admin-security');

module.exports = async function handler(req, res) {
  secureHeaders(res);
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido.' });
  try {
    if (!validSession(req)) return res.status(401).json({ error: 'Não autorizado.' });
    const rows = await redis([['LRANGE', 'vortex:visits', '0', '499']]);
    const visits = (rows[0] || []).map(value => {
      try { return JSON.parse(value); } catch { return null; }
    }).filter(Boolean);
    return res.status(200).json({ visits });
  } catch (error) {
    console.error('Falha ao carregar visitas:', error.message);
    return res.status(503).json({ error: 'Não foi possível carregar os acessos.' });
  }
};
