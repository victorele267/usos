module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=86400');
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    return res.status(204).end();
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido.' });

  const track = String(req.query.track || '').trim();
  const artist = String(req.query.artist || '').trim();
  const album = String(req.query.album || '').trim();
  const length = Number(req.query.length || 0);

  if (!track || !artist) {
    return res.status(400).json({ error: 'Informe o título e o artista da faixa.' });
  }

  const params = new URLSearchParams({ track, artist });
  if (album) params.set('album', album);
  if (Number.isFinite(length) && length > 0) params.set('length', String(Math.round(length)));

  try {
    const response = await fetch('https://lyrics-api.stefdp.lol/lyrics?' + params.toString(), {
      headers: {
        accept: 'application/json',
        'user-agent': 'VortexMusic/1.0 lyrics integration'
      },
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) {
      return res.status(502).json({ error: 'O serviço de letras respondeu HTTP ' + response.status + '.' });
    }
    const data = await response.json();
    const lyrics = data && data.lyrics;
    if (!lyrics || (!lyrics.wordSynced && !lyrics.lineSynced)) {
      return res.status(404).json({ error: 'Não foi encontrada letra sincronizada para esta faixa.' });
    }
    return res.status(200).json({
      trackId: data.trackId || null,
      lyrics: {
        wordSynced: lyrics.wordSynced || null,
        lineSynced: lyrics.lineSynced || null,
        plain: lyrics.plain || null
      }
    });
  } catch (error) {
    console.error('Lyrics API error:', error.message);
    return res.status(502).json({ error: 'Não foi possível consultar o serviço de letras.' });
  }
};
