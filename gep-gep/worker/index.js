/* v6 */
/* Gep Gep — yapay zeka aracısı (Cloudflare Worker)
   Telefondaki uygulama bu adrese istek atar; Gemini anahtarı yalnızca burada, gizli kasada durur. */
const ORIGINS = ['https://okuzey3-cmyk.github.io'];
const MODELS = ['gemini-flash-latest', 'gemini-flash-lite-latest'];
const MAX_BYTES = 6 * 1024 * 1024;
const OVP = ['https://overpass-api.de/api/interpreter','https://maps.mail.ru/osm/tools/overpass/api/interpreter','https://overpass.private.coffee/api/interpreter','https://overpass.kumi.systems/api/interpreter'];
const UA = 'GepGep/1.0 (https://okuzey3-cmyk.github.io/gep-gep/; oyunlaricin1905t@gmail.com)';
const GEO_TTL = 60 * 60 * 24 * 3;   /* yer verisi 3 gün saklanır */

/* Harita verisi: aynı sorguyu bir kez çek, herkese önbellekten ver. Kullanıcıların telefonları harita servislerine hiç dokunmaz. */
async function geoOverpass(req, ctx, origin) {
  let data;
  try { data = await req.json(); } catch (e) { return reply({error: 'json'}, 400, origin); }
  const q = data && data.q;
  if (typeof q !== 'string' || q.length > 4000 || !q.startsWith('[out:json]')) return reply({error: 'bad'}, 400, origin);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(q));
  const key = new Request('https://geo.cache/ovp/' + [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join(''));
  const cache = caches.default;
  const hit = await cache.match(key);
  if (hit) return new Response(hit.body, {status: 200, headers: {'Content-Type': 'application/json', 'X-Cache': 'HIT', ...cors(origin)}});
  let lastStatus = 502; const errs = [], t0 = Date.now();
  const body = 'data=' + encodeURIComponent(q.replace(/\[timeout:\d+\]/, '[timeout:15]'));
  /* üç yedek sunucuya aynı anda sor, ilk geçerli cevabı al (sırayla beklemek telefonu bekletiyordu) */
  const ask = async url => {
    const host = new URL(url).host.split('.').slice(-2, -1)[0];
    try {
      const r = await fetch(url, {method: 'POST', body, headers: {'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA}, signal: AbortSignal.timeout(16000)});
      lastStatus = r.status;
      if (!r.ok) throw new Error('http ' + r.status);
      const txt = await r.text();
      const j = JSON.parse(txt);
      if (j.remark && /runtime error|timed out/i.test(j.remark)) throw new Error('remark');
      return txt;
    } catch (e) { errs.push(host + ':' + String(e && e.message || e).slice(0, 40) + '@' + (Date.now() - t0) + 'ms'); throw e; }
  };
  try {
    const txt = await Promise.any(OVP.map(ask));
    const out = new Response(txt, {status: 200, headers: {'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=' + GEO_TTL}});
    ctx.waitUntil(cache.put(key, out.clone()));
    ctx.waitUntil(cache.put(new Request(key.url + '/stale'), new Response(txt, {headers: {'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=' + 60*60*24*30}})));
    return new Response(txt, {status: 200, headers: {'Content-Type': 'application/json', 'X-Cache': 'MISS', ...cors(origin)}});
  } catch (e) { /* hepsi başarısız */ }
  const old = await cache.match(new Request(key.url + '/stale'));   /* hepsi düştüyse eski kopyayı ver */
  if (old) return new Response(old.body, {status: 200, headers: {'Content-Type': 'application/json', 'X-Cache': 'STALE', ...cors(origin)}});
  return reply({error: 'upstream', status: lastStatus, detail: errs.join(' ')}, 502, origin);
}

const cors = origin => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin'
});
const reply = (obj, status, origin) =>
  new Response(JSON.stringify(obj), {status, headers: {'Content-Type': 'application/json', ...cors(origin)}});

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('Origin') || '';
    if (!ORIGINS.includes(origin)) return new Response('forbidden', {status: 403});
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors(origin)});
    if (req.method !== 'POST') return reply({error: 'method'}, 405, origin);

    if (new URL(req.url).pathname === '/geo/overpass') {
      if (env.GEOLIMIT) {
        const { success } = await env.GEOLIMIT.limit({ key: req.headers.get('CF-Connecting-IP') || 'anon' });
        if (!success) return reply({error: 'rate'}, 429, origin);
      }
      return geoOverpass(req, ctx, origin);
    }

    // kullanıcı başına dakikalık sınır
    if (env.LIMITER) {
      const ip = req.headers.get('CF-Connecting-IP') || 'anon';
      const { success } = await env.LIMITER.limit({ key: ip });
      if (!success) return reply({error: 'rate'}, 429, origin);
    }

    const len = +req.headers.get('Content-Length') || 0;
    if (len > MAX_BYTES) return reply({error: 'big'}, 413, origin);
    let data;
    try { data = await req.json(); } catch (e) { return reply({error: 'json'}, 400, origin); }
    const { model, body } = data || {};
    if (!MODELS.includes(model) || !body || !Array.isArray(body.contents)) return reply({error: 'bad'}, 400, origin);
    if (!env.GEMINI_API_KEY) return reply({error: 'nokey'}, 500, origin);

    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY},
      body: JSON.stringify({contents: body.contents, generationConfig: body.generationConfig || {},
        ...(Array.isArray(body.tools) && body.tools.length && body.tools.every(t => t && Object.keys(t).join() === 'google_search') ? {tools: [{google_search: {}}]} : {})})
    });
    return new Response(await r.text(), {status: r.status, headers: {'Content-Type': 'application/json', ...cors(origin)}});
  }
};
