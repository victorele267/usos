const crypto = require('node:crypto');

const API_BASE = 'https://api.audiomack.com/v1';
// Credenciais públicas incorporadas ao plugin MusicFree Audiomack fornecido pelo usuário.
// Podem deixar de funcionar se o Audiomack revogar ou limitar esse cliente.
const PUBLIC_CONSUMER_KEY = 'audiomack-js';
const PUBLIC_CONSUMER_SECRET = 'f3ac5b086f3eab260520d8e3049561e6';

function encode(value) {
  return encodeURIComponent(String(value))
    .replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function makeOAuthParams(extra = {}) {
  return {
    ...extra,
    oauth_consumer_key: process.env.AUDIOMACK_CONSUMER_KEY || PUBLIC_CONSUMER_KEY,
    oauth_nonce: crypto.randomBytes(18).toString('hex'),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_version: '1.0'
  };
}

function sign(method, path, params) {
  const baseUrl = API_BASE + path;
  const normalized = Object.keys(params).sort().flatMap(key => {
    const values = Array.isArray(params[key]) ? params[key] : [params[key]];
    return values.map(value => encode(key) + '=' + encode(value)).sort();
  }).join('&');
  const base = [
    method.toUpperCase(),
    encode(baseUrl),
    encode(normalized)
  ].join('&');
  const key = encode(process.env.AUDIOMACK_CONSUMER_SECRET || PUBLIC_CONSUMER_SECRET) + '&';
  return crypto.createHmac('sha1', key).update(base).digest('base64');
}

async function audiomackGet(path, params, extraHeaders = {}) {
  const oauth = makeOAuthParams(params);
  const signature = sign('GET', path, oauth);
  const url = new URL(API_BASE + path);
  Object.entries({ ...oauth, oauth_signature: signature }).forEach(([k, v]) => {
    url.searchParams.set(k, String(v));
  });
  const response = await fetch(url, {
    headers: {
      'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36',
      accept: 'application/json',
      'accept-language': 'en-US,en;q=0.9',
      ...extraHeaders
    }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error('Audiomack respondeu HTTP ' + response.status);
    error.status = response.status;
    throw error;
  }
  return body;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido.' });

  // Credenciais próprias configuradas na Vercel têm prioridade; na ausência delas,
  // usa o par público distribuído no plugin de referência.

  try {
    const action = String(req.query.action || 'search');
    if (action === 'search') {
      const q = String(req.query.q || '').trim();
      if (!q) return res.status(200).json({ results: [] });
      const data = await audiomackGet('/search', {
        limit: '20',
        page: '1',
        q,
        show: 'songs',
        sort: 'popular'
      });
      const results = Array.isArray(data.results) ? data.results : [];
      return res.status(200).json({
        results: results.map(item => ({
          id: item.id,
          title: item.title,
          artist: item.artist,
          album: item.album,
          duration: Number(item.duration) || 0,
          artwork: item.image || item.image_base || null
        }))
      });
    }

    if (action === 'stream') {
      const id = String(req.query.id || '').trim();
      if (!/^\d+$/.test(id)) return res.status(400).json({ error: 'ID de faixa inválido.' });
      let data;
      let lastError;
      // Algumas faixas só entregam URL assinada em qualidade padrão.
      for (const hq of ['true', 'false']) {
        try {
          data = await audiomackGet('/music/play/' + encodeURIComponent(id), {
            environment: 'desktop-web',
            hq,
            section: '/search'
          }, {
            origin: 'https://audiomack.com',
            referer: 'https://audiomack.com/'
          });
          if (data.signedUrl) break;
        } catch (error) {
          lastError = error;
          if (error.status && ![403, 404, 429, 500, 502, 503, 504].includes(error.status)) throw error;
        }
      }
      if (!data || !data.signedUrl) {
        if (lastError) throw lastError;
        return res.status(404).json({ error: 'Audiomack não disponibilizou um stream para esta faixa.' });
      }
      return res.status(200).json({ url: data.signedUrl });
    }

    return res.status(400).json({ error: 'Ação inválida.' });
  } catch (error) {
    console.error('Audiomack API error:', error.message);
    return res.status(error.status || 502).json({ error: 'Falha ao consultar o Audiomack. ' + error.message });
  }
};
