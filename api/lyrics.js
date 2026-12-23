const BASE = 'https://apic-desktop.musixmatch.com/ws/1.1/';
const APP_ID = 'web-desktop-app-v1.0';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
let cachedToken = '';
let tokenAt = 0;
let tokenPromise = null;

const cache = new Map();
const CACHE_TTL = 6 * 60 * 60 * 1000;

function json(res, status, body) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(status).json(body);
}
function deepFind(value, key) {
  if (!value || typeof value !== 'object') return undefined;
  if (Object.prototype.hasOwnProperty.call(value, key)) return value[key];
  for (const child of Object.values(value)) {
    const found = deepFind(child, key);
    if (found !== undefined && found !== null) return found;
  }
  return undefined;
}
function normalize(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\(feat\.[^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}
function similar(a, b) {
  const x = normalize(a), y = normalize(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
}
function parseLrc(lrc) {
  const out = [];
  for (const line of String(lrc || '').split(/\r?\n/)) {
    const text = line.replace(/\[(?:\d{1,2}:\d{2}(?:\.\d{1,3})?|[a-z]{2}:[^\]]*)\]/gi, '').trim();
    if (!text) continue;
    const re = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
    let m;
    while ((m = re.exec(line))) {
      const fraction = Number('0.' + (m[3] || '0'));
      out.push({ time: Number(m[1]) * 60 + Number(m[2]) + fraction, text });
    }
  }
  return out.sort((a, b) => a.time - b.time);
}
function parseYrc(yrc) {
  const rows = [];
  for (const line of String(yrc || '').split(/\r?\n/)) {
    const head = line.match(/^\[(\d+),(\d+)\]/);
    if (!head) continue;
    const start = Number(head[1]) / 1000;
    const body = line.slice(head[0].length);
    const re = /\((\d+),(\d+)\)([^()]*)/g;
    const words = [];
    let m;
    while ((m = re.exec(body))) {
      const character = m[3];
      if (character) words.push({ character, time: Number(m[1]) / 1000 });
    }
    if (words.length) rows.push({ start, end: start + Number(head[2]) / 1000, lyric: words.map(w => w.character).join(''), syncedLyric: words });
  }
  return rows;
}
async function request(url, options = {}, timeout = 6500) {
  const response = await fetch(url, {
    ...options,
    headers: { 'user-agent': UA, accept: 'application/json,text/plain,*/*', ...(options.headers || {}) },
    signal: AbortSignal.timeout(timeout)
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}
async function getMusixmatchToken(force = false) {
  if (!force && cachedToken && Date.now() - tokenAt < CACHE_TTL) return cachedToken;
  if (!force && tokenPromise) return tokenPromise;
  tokenPromise = (async () => {
    const url = new URL('token.get', BASE);
    url.searchParams.set('app_id', APP_ID);
    url.searchParams.set('format', 'json');
    url.searchParams.set('t', String(Date.now()));
    const data = await request(url.toString(), { headers: { cookie: 'x-mxm-token-guid=' } }, 5500);
    const token = data?.message?.body?.user_token;
    if (!token || /^UpgradeOnly|^0{20,}/.test(token)) throw new Error('Token Musixmatch indisponível');
    cachedToken = token;
    tokenAt = Date.now();
    return token;
  })();
  try { return await tokenPromise; }
  finally { tokenPromise = null; }
}
async function musixmatchCall(endpoint, params, token) {
  const url = new URL(endpoint, BASE);
  url.searchParams.set('app_id', APP_ID);
  url.searchParams.set('format', 'json');
  url.searchParams.set('usertoken', token);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }
  return request(url.toString(), { headers: { cookie: 'x-mxm-token-guid=' } }, 7000);
}
async function musixmatchLyrics(track, artist, album, duration) {
  let token = await getMusixmatchToken();
  const params = {
    namespace: 'lyrics_richsynched',
    subtitle_format: 'lrc',
    q_track: track,
    q_artist: artist,
    q_artists: artist,
    q_album: album,
    q_duration: duration ? Math.round(duration) : '',
    f_subtitle_length: duration ? Math.floor(duration) : ''
  };
  let macro = await musixmatchCall('macro.subtitles.get', params, token);
  let header = macro?.message?.header || {};
  if (header.status_code === 401 || header.hint === 'renew') {
    token = await getMusixmatchToken(true);
    macro = await musixmatchCall('macro.subtitles.get', params, token);
  }
  const calls = macro?.message?.body?.macro_calls || {};
  const matchCall = calls['matcher.track.get'];
  const matchHeader = matchCall?.message?.header || {};
  const matchedTrack = matchCall?.message?.body?.track;
  if (matchHeader.status_code !== 200 || !matchedTrack || matchedTrack.instrumental) return null;
  if (!similar(track, matchedTrack.track_name) || !similar(artist, matchedTrack.artist_name)) return null;
  const actualDuration = Number(matchedTrack.track_length || 0);
  if (duration && actualDuration && Math.abs(actualDuration - duration) > 20) return null;

  if (matchedTrack.has_richsync && matchedTrack.commontrack_id) {
    try {
      const rich = await musixmatchCall('track.richsync.get', { commontrack_id: matchedTrack.commontrack_id }, token);
      const raw = deepFind(rich, 'richsync_body');
      const entries = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (Array.isArray(entries)) {
        const rows = entries.map((entry, index) => {
          const start = Number(entry.ts) || 0;
          const words = (Array.isArray(entry.l) ? entry.l : []).filter(w => w && w.c !== undefined && String(w.c) !== '')
            .map(w => ({ character: String(w.c), time: Number(w.o) || 0 }));
          const lyric = String(entry.x || words.map(w => w.character).join('')).trim();
          return { start, end: Number(entries[index + 1]?.ts) || start, lyric, syncedLyric: words };
        }).filter(row => row.lyric && row.syncedLyric.length);
        if (rows.length) return { kind: 'word', source: 'Musixmatch', rows };
      }
    } catch (_) {}
  }

  const subtitle = deepFind(macro, 'subtitle_body');
  const lineRows = parseLrc(typeof subtitle === 'string' ? subtitle : '');
  if (lineRows.length) return { kind: 'line', source: 'Musixmatch', rows: lineRows };
  return null;
}
function parseQrc(xml, title, artist) {
  const match = String(xml || '').match(/LyricContent="([\\s\\S]*?)"\\s*(?:\\/?>|[a-zA-Z]+=)/);
  const body = (match ? match[1] : String(xml || ''))
    .replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'");
  const rows = [];
  for (const raw of body.split(/\\r?\\n/)) {
    const line = raw.trim();
    const header = line.match(/^\\[(\\d+),(\\d+)\\]/);
    if (!header) continue;
    const startMs = Number(header[1]);
    const rest = line.slice(header[0].length);
    const words = [];
    let textStart = 0;
    const re = /\\((\\d+),(\\d+)\\)/g;
    let token;
    while ((token = re.exec(rest))) {
      const character = rest.slice(textStart, token.index);
      if (character) words.push({ character, time: Math.max(0, (Number(token[1]) - startMs) / 1000) });
      textStart = token.index + token[0].length;
    }
    const lyric = words.map(word => word.character).join('').trim();
    if (!lyric || !words.length) continue;
    if (/^(lyrics by|composed by|arranged by|producer|作词|作曲|编曲|制作人|演唱|混音|母带)/i.test(lyric)) continue;
    rows.push({ start: startMs / 1000, end: (startMs + Number(header[2])) / 1000, lyric, syncedLyric: words });
  }
  const titleNorm = normalize(title), artistNorm = normalize(artist);
  return rows.filter((row, index) => {
    if (index > 1) return true;
    const text = normalize(row.lyric);
    return !(titleNorm && text.includes(titleNorm)) && !(artistNorm && text === artistNorm);
  });
}
async function qqLyrics(track, artist, album, duration) {
  const params = new URLSearchParams({
    s: track, a: artist, al: album || '', d: String(Math.round(duration || 0))
  });
  const data = await request('https://api.betterlyrics.org/qq/getLyrics?' + params.toString(), {}, 6500);
  const rows = parseQrc(data?.lyrics || '', track, artist);
  return rows.length ? { kind: 'word', source: 'QQ Music · Better Lyrics', rows } : null;
}
async function neteaseLyrics(track, artist, duration) {
  const query = encodeURIComponent((track + ' ' + artist).trim());
  const search = await request('https://music.163.com/api/cloudsearch/pc?type=1&limit=8&offset=0&s=' + query, {
    headers: { referer: 'https://music.163.com/' }
  }, 6500);
  const songs = search?.result?.songs || [];
  const ranked = songs.map(song => {
    const titleOk = similar(track, song.name);
    const artists = (song.ar || []).map(a => a.name).join(' ');
    const artistOk = similar(artist, artists);
    const seconds = Number(song.dt || 0) / 1000;
    const durationOk = !duration || !seconds || Math.abs(seconds - duration) <= 18;
    return { song, score: (titleOk ? 2 : 0) + (artistOk ? 2 : 0) + (durationOk ? 1 : 0), valid: titleOk && artistOk && durationOk };
  }).filter(x => x.valid).sort((a, b) => b.score - a.score);
  if (!ranked.length) return null;
  const id = ranked[0].song.id;
  const lyric = await request('https://music.163.com/api/song/lyric?id=' + encodeURIComponent(id) + '&lv=-1&kv=-1&tv=-1', {
    headers: { referer: 'https://music.163.com/' }
  }, 6500);
  const yrc = lyric?.yrc?.lyric || lyric?.klyric?.lyric || '';
  const wordRows = parseYrc(yrc);
  if (wordRows.length) return { kind: 'word', source: 'NetEase', rows: wordRows };
  const lrc = lyric?.lrc?.lyric || '';
  const lineRows = parseLrc(lrc);
  return lineRows.length ? { kind: 'line', source: 'NetEase', rows: lineRows } : null;
}
async function lrclibLyrics(track, artist, album, duration) {
  const params = new URLSearchParams({ track_name: track, artist_name: artist });
  if (album) params.set('album_name', album);
  if (duration) params.set('duration', String(Math.round(duration)));
  let data = null;
  try {
    const exact = await request('https://lrclib.net/api/get?' + params.toString(), { headers: { 'user-agent': 'VortexMusic/1.0 (synced lyrics)' } }, 5500);
    if (exact?.syncedLyrics) data = exact;
  } catch (_) {}
  if (!data) {
    const search = await request('https://lrclib.net/api/search?q=' + encodeURIComponent(track + ' ' + artist), {}, 5500);
    const candidates = Array.isArray(search) ? search : [];
    data = candidates.find(item => item.syncedLyrics && similar(track, item.trackName) && similar(artist, item.artistName) &&
      (!duration || !item.duration || Math.abs(Number(item.duration) - duration) <= 18)) || null;
  }
  const rows = parseLrc(data?.syncedLyrics);
  return rows.length ? { kind: 'line', source: 'LRCLIB', rows } : null;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=3600');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return json(res, 405, { error: 'Método não permitido.' });

  const track = String(req.query.track || '').trim().slice(0, 180);
  const artist = String(req.query.artist || '').trim().slice(0, 180);
  const album = String(req.query.album || '').trim().slice(0, 180);
  const duration = Number(req.query.length || 0) / 1000;
  if (!track || !artist) return json(res, 400, { error: 'Informe o título e o artista da faixa.' });
  const key = [normalize(track), normalize(artist), Math.round(duration)].join('|');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL) return json(res, 200, hit.data);

  const jobs = await Promise.allSettled([
    qqLyrics(track, artist, album, duration),
    musixmatchLyrics(track, artist, album, duration),
    neteaseLyrics(track, artist, duration),
    lrclibLyrics(track, artist, album, duration)
  ]);
  const found = jobs.filter(x => x.status === 'fulfilled' && x.value).map(x => x.value);
  const bestWord = found.find(x => x.kind === 'word');
  const best = bestWord || found[0];
  if (!best) return json(res, 404, { error: 'Não encontrei letra sincronizada nas fontes disponíveis.' });

  const lyrics = best.kind === 'word'
    ? { wordSynced: { source: best.source, lyrics: best.rows }, lineSynced: null }
    : { wordSynced: null, lineSynced: { source: best.source, lyrics: best.rows.map(x => '[' + String(Math.floor(x.time / 60)).padStart(2, '0') + ':' + (x.time % 60).toFixed(2).padStart(5, '0') + '] ' + x.text).join('\n') } };
  const result = { trackId: null, lyrics };
  cache.set(key, { at: Date.now(), data: result });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return json(res, 200, result);
};
