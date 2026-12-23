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

async function audiomackPost(path, params, extraHeaders = {}) {
  const oauth = makeOAuthParams(params);
  const signature = sign('POST', path, oauth);
  const url = new URL(API_BASE + path);
  Object.entries({ ...oauth, oauth_signature: signature }).forEach(([k, v]) => {
    if (!(k in params)) url.searchParams.set(k, String(v));
  });
  const body = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => body.set(k, String(v)));
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      accept: 'application/json, text/plain, */*',
      'content-type': 'application/x-www-form-urlencoded',
      'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8',
      ...extraHeaders
    },
    body
  });
  const text = await response.text();
  console.warn('Audiomack POST result:', JSON.stringify({ status: response.status, contentType: response.headers.get('content-type'), bodyLength: text.length, isUrl: text.trim().startsWith('https://') }));
  if (!response.ok) {
    const error = new Error('Audiomack POST respondeu HTTP ' + response.status + ': ' + text.slice(0, 180));
    error.status = response.status;
    throw error;
  }
  try { return JSON.parse(text); } catch { return text.trim().replace(/^"|"$/g, ''); }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido.' });

  // Credenciais próprias configuradas na Vercel têm prioridade; na ausência delas,
  // usa o par público distribuído no plugin de referência.

  try {
    const sendStream = async stream => {
      if (req.query.probe === '1') {
        const check = await fetch(stream, {
          headers: { Range: 'bytes=0-1', 'user-agent': 'Mozilla/5.0' }
        });
        return res.status(200).json({
          url: stream,
          probe: {
            status: check.status,
            contentType: check.headers.get('content-type'),
            allowOrigin: check.headers.get('access-control-allow-origin'),
            contentRange: check.headers.get('content-range'),
            acceptRanges: check.headers.get('accept-ranges')
          }
        });
      }
      return res.status(200).json({ url: stream });
    };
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
      const wanted = results.filter(item => String(item.title || '').toLowerCase().includes('lets go 4'));
      if (wanted.length) console.warn('Audiomack matching search results:', JSON.stringify(wanted.map(item => ({ keys: Object.keys(item), id: item.id, idType: typeof item.id, title: item.title, slug: item.url_slug, uploader: item.uploader?.url_slug }))));
      return res.status(200).json({
        results: results.map(item => ({
          id: item.id,
          title: item.title,
          artist: item.artist,
          album: item.album,
          duration: Number(item.duration) || 0,
          artwork: item.image || item.image_base || null,
          audiomackPath: item.uploader?.url_slug && item.url_slug
            ? item.uploader.url_slug + '/song/' + item.url_slug
            : null
        }))
      });
    }

    if (action === 'stream') {
      const id = String(req.query.id || '').trim();
      const trackPath = String(req.query.path || '').trim();
      console.warn('Audiomack stream input:', JSON.stringify({ id, idType: typeof req.query.id, path: trackPath }));
      if (!/^\d+$/.test(id) && !/^[a-z0-9-]+\/song\/[a-z0-9-]+$/i.test(trackPath)) {
        return res.status(400).json({ error: 'Identificação da faixa inválida.' });
      }

      const browserHeaders = {
        'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        accept: 'application/json, text/plain, */*',
        'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8',
        origin: 'https://audiomack.com',
        referer: trackPath ? 'https://audiomack.com/' + trackPath : 'https://audiomack.com/'
      };

      // O endpoint legado resolve pela URL pública da faixa e evita depender
      // do section genérico "/search", que pode provocar HTTP 403.
      if (trackPath) {
        try {
          const legacyPath = trackPath.replace('/song/', '/');
          const legacyUrl = new URL(
            'https://www.audiomack.com/api/music/url/song/' + legacyPath
          );
          legacyUrl.searchParams.set('extended', '1');
          legacyUrl.searchParams.set('_', String(Date.now()));
          const legacyResponse = await fetch(legacyUrl, { headers: browserHeaders });
          const legacyData = await legacyResponse.json().catch(() => ({}));
          const stream = legacyData.url || legacyData.streaming_url;
          if (legacyResponse.ok && typeof stream === 'string' && /^https:\/\//i.test(stream)) {
            return res.status(200).json({ url: stream });
          }
          console.warn('Audiomack legacy resolver returned no stream:', JSON.stringify({ status: legacyResponse.status, keys: Object.keys(legacyData || {}), error: legacyData?.error || null, message: legacyData?.message || null, id: legacyData?.id || null, title: legacyData?.title || null, artist: legacyData?.artist || null, path: trackPath }));
        } catch (error) {
          console.warn('Audiomack legacy resolver failed:', error.message);
        }
      }

      if (/^\d+$/.test(id)) {
        let lastError;
        // O endpoint POST legado documentado retorna a URL assinada como texto.
        for (const hq of ['true', 'false']) {
          try {
            const posted = await audiomackPost('/music/' + encodeURIComponent(id) + '/play', { hq }, browserHeaders);
            const stream = typeof posted === 'string'
              ? posted
              : posted?.url || posted?.streaming_url || posted?.signedUrl;
            if (typeof stream === 'string' && /^https:\/\//i.test(stream)) {
              return res.status(200).json({ url: stream });
            }
            lastError = new Error('Audiomack POST não retornou uma URL de áudio.');
          } catch (error) {
            lastError = error;
          }
        }
        for (const hq of ['true', 'false']) {
          try {
            const section = trackPath ? '/' + trackPath : '/search';
            const data = await audiomackGet('/music/play/' + encodeURIComponent(id), {
              environment: 'desktop-web',
              hq,
              section
            }, browserHeaders);
            if (data.signedUrl) return res.status(200).json({ url: data.signedUrl });
            lastError = new Error('Audiomack não retornou uma URL assinada.');
          } catch (error) {
            lastError = error;
            if (error.status && ![403, 404, 429, 500, 502, 503, 504].includes(error.status)) throw error;
          }
        }
        if (lastError) throw lastError;
      }
      return res.status(404).json({ error: 'O Audiomack não disponibilizou o áudio desta faixa.' });
    }

    return res.status(400).json({ error: 'Ação inválida.' });
  } catch (error) {
    console.error('Audiomack API error:', error.message);
    return res.status(error.status || 502).json({ error: 'Falha ao consultar o Audiomack. ' + error.message });
  }
};
