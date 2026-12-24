const { sameOrigin, secureHeaders } = require('../lib/admin-security');

module.exports = function handler(req, res) {
  secureHeaders(res);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });
  if (!sameOrigin(req)) return res.status(403).json({ error: 'Origem não autorizada.' });
  res.setHeader('Set-Cookie', 'vortex_admin=; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0');
  return res.status(200).json({ success: true });
};
