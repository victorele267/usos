const { redis, validSession, secureHeaders } = require('../lib/admin-security');

async function locateIp(ip) {
  if (!ip || ip === 'unknown' || ip === 'desconhecido' || ip === '::1') return '';
  const octets = ip.split('.').map(Number);
  const privateIp = octets.length === 4 && (octets[0] === 10 || octets[0] === 127 || (octets[0] === 192 && octets[1] === 168) || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31));
  if (privateIp || /^(fc|fd|fe80):/i.test(ip)) return '';
  try {
    const response = await fetch('https://ipwho.is/' + encodeURIComponent(ip), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(2500)
    });
    if (!response.ok) return '';
    const data = await response.json();
    if (!data.success) return '';
    return [data.city, data.region, data.country].filter(Boolean).join(', ').slice(0, 160);
  } catch { return ''; }
}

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

    // Backfill older visits gradually, without making the admin request unbounded.
    const missing = order.filter(ip => latest[ip] && !latest[ip].city).slice(0, 20);
    const enriched = await Promise.all(missing.map(async ip => ({ ip, city: await locateIp(ip) })));
    const updates = enriched.filter(item => item.city);
    if (updates.length) {
      await redis(updates.map(item => {
        latest[item.ip].city = item.city;
        return ['HSET', 'vortex:visits:latest', item.ip, JSON.stringify(latest[item.ip])];
      }));
    }

    const visits = order.map(ip => latest[ip] ? { ...latest[ip], count: counts[ip] || 0 } : null).filter(Boolean);
    return res.status(200).json({ visits, remainingWithoutCity: Math.max(0, missing.length === 20 ? order.filter(ip => latest[ip] && !latest[ip].city).length - updates.length : 0) });
  } catch (error) {
    console.error('Falha ao carregar visitas:', error.message);
    return res.status(503).json({ error: 'Não foi possível carregar os acessos.' });
  }
};
