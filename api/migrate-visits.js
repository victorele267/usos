const { redis, validSession, secureHeaders } = require('../lib/admin-security');

module.exports = async function handler(req, res) {
  secureHeaders(res);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });
  try {
    if (!validSession(req)) return res.status(401).json({ error: 'Não autorizado.' });
    const script = `
      if redis.call('EXISTS', KEYS[5]) == 1 then
        return { -1, redis.call('GET', KEYS[5]) }
      end
      local rows = redis.call('LRANGE', KEYS[4], 0, -1)
      local migrated = 0
      local unique = {}
      for _, raw in ipairs(rows) do
        local ok, v = pcall(cjson.decode, raw)
        if ok and type(v) == 'table' and type(v.ip) == 'string' and v.ip ~= '' then
          local ip = v.ip
          local stamp = type(v.timestamp) == 'string' and v.timestamp or ''
          redis.call('HINCRBY', KEYS[1], ip, 1)
          local previous = redis.call('HGET', KEYS[2], ip)
          local replace = true
          if previous then
            local oldOk, old = pcall(cjson.decode, previous)
            if oldOk and type(old.timestamp) == 'string' and old.timestamp > stamp then replace = false end
          end
          if replace then
            redis.call('HSET', KEYS[2], ip, raw)
            local score = tonumber(string.match(stamp, '^(%d%d%d%d)%-(%d%d)%-(%d%d)'))
            local y, mo, d = string.match(stamp, '^(%d%d%d%d)%-(%d%d)%-(%d%d)')
            local hh, mm, ss = string.match(stamp, 'T(%d%d):(%d%d):(%d%d)')
            if y then
              local t = os.time({year=tonumber(y), month=tonumber(mo), day=tonumber(d), hour=tonumber(hh) or 0, min=tonumber(mm) or 0, sec=tonumber(ss) or 0})
              redis.call('ZADD', KEYS[3], t * 1000, ip)
            else
              redis.call('ZADD', KEYS[3], 0, ip)
            end
          end
          unique[ip] = true
          migrated = migrated + 1
        end
      end
      local n = 0
      for _ in pairs(unique) do n = n + 1 end
      local summary = cjson.encode({records=migrated, unique=n})
      redis.call('SET', KEYS[5], summary)
      return { migrated, n }
    `;
    const result = await redis([['EVAL', script, '5', 'vortex:visits:counts', 'vortex:visits:latest', 'vortex:visits:index', 'vortex:visits', 'vortex:visits:migration:v1']]);
    const values = result[0] || [];
    if (Number(values[0]) === -1) {
      let previous = {};
      try { previous = JSON.parse(values[1]); } catch {}
      return res.status(200).json({ alreadyMigrated: true, records: previous.records || 0, unique: previous.unique || 0 });
    }
    return res.status(200).json({ alreadyMigrated: false, records: Number(values[0]) || 0, unique: Number(values[1]) || 0 });
  } catch (error) {
    console.error('Falha ao migrar histórico:', error.message);
    return res.status(503).json({ error: 'Não foi possível migrar o histórico antigo.' });
  }
};
