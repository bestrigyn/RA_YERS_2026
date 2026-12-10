 // Прокси для сайта «RA Итоги года». Cloudflare Worker.
// Если в запросе нет ключа, подставляет ключ из секретов.
// Можно задать два ключа: RA_USER + RA_KEY и RA_USER2 + RA_KEY2.
// Если у одного ключа лимит (429) или он не принят, воркер сам пробует второй.
const ALLOW = new Set([
  'API_GetUserProfile.php',
  'API_GetAchievementsEarnedBetween.php',
  'API_GetGame.php',
  'API_GetGameProgression.php',
  'API_GetUserAwards.php',
  'API_GetUsersIFollow.php',
  'API_GetUsersFollowingMe.php'
]);
export default {
  async fetch(req, env) {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': '*'
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    let t;
    try { t = new URL(new URL(req.url).searchParams.get('url')); }
    catch (e) { return new Response('bad url', { status: 400, headers: cors }); }

    if (t.hostname === 'media.retroachievements.org') {
      const m = await fetch(t.toString());
      const mh = new Headers(cors);
      mh.set('Content-Type', m.headers.get('Content-Type') || 'image/png');
      mh.set('Cache-Control', 'public, max-age=86400');
      return new Response(m.body, { status: m.status, headers: mh });
    }

    const method = t.pathname.replace('/API/', '');
    if (t.hostname !== 'retroachievements.org' || !t.pathname.startsWith('/API/') || !ALLOW.has(method)) {
      return new Response('forbidden', { status: 403, headers: cors });
    }

    const send = async (u) => {
      const r = await fetch(u.toString(), { headers: { 'User-Agent': 'ra-wrapped-proxy' } });
      const h = new Headers(cors);
      h.set('Content-Type', r.headers.get('Content-Type') || 'application/json');
      return new Response(r.body, { status: r.status, headers: h });
    };

    // запрос со своим ключом пользователя: пропускаем как есть
    if (t.searchParams.get('y')) return send(t);

    if (method === 'API_GetUsersIFollow.php' || method === 'API_GetUsersFollowingMe.php') {
      return new Response('forbidden', { status: 403, headers: cors });
    }
    const pairs = [];
    if (env.RA_USER && env.RA_KEY) pairs.push([env.RA_USER, env.RA_KEY]);
    if (env.RA_USER2 && env.RA_KEY2) pairs.push([env.RA_USER2, env.RA_KEY2]);
    if (!pairs.length) return new Response('server key is not set', { status: 500, headers: cors });

    // сначала случайный ключ (нагрузка делится), потом запасной
    const start = Math.floor(Math.random() * pairs.length);
    let last = null;
    for (let i = 0; i < pairs.length; i++) {
      const [u, k] = pairs[(start + i) % pairs.length];
      const url = new URL(t.toString());
      url.searchParams.set('z', u);
      url.searchParams.set('y', k);
      const res = await send(url);
      if (res.status !== 429 && res.status !== 401 && res.status !== 403) return res;
      last = res;
    }
    return last;
  }
};
