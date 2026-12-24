const { redis, validSession, secureHeaders } = require('../lib/admin-security');

module.exports = async function handler(req, res) {
  secureHeaders(res);
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido.' });
  try {
    if (!validSession(req)) return res.status(401).json({ error: 'Não autorizado.' });
    const result = await redis([
      ['HGETALL', 'vortex:visits:counts'],
      ['HGETALL', 'vortex:visits:latest'],
      ['ZRANGE', 'vortex:visits:index', '0', '-1', 'REV']
    ]);
    const countsRaw = result[0] || [];
    const latestRaw = result[1] || [];
    const order = result[2] || [];
    const counts = {};
    const latest = {};
    for (let i = 0; i < countsRaw.length; i += 2) counts[countsRaw[i]] = Number(countsRaw[i + 1]) || 0;
    for (let i = 0; i < latestRaw.length; i += 2) {
      try { latest[latestRaw[i]] = JSON.parse(latestRaw[i + 1]); } catch {}
    }
    const visits = order.map(ip => latest[ip] ? { ...latest[ip], count: counts[ip] || 0 } : null).filter(Boolean);
    return res.status(200).json({ visits });
  } catch (error) {
    console.error('Falha ao carregar visitas:', error.message);
    return res.status(503).json({ error: 'Não foi possível carregar os acessos.' });
  }
};
