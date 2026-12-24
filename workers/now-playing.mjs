const BUILD = 'on-rotation-7';
class LookupFailure extends Error {
  constructor(kind, details = {}) { super(kind); this.kind = kind; this.details = details; }
}
const API = 'https://ws.audioscrobbler.com/2.0/';
const ART_HOST = 'lastfm.freetls.fastly.net';
const DEFAULT_ORIGINS = ['https://a4real.org', 'https://www.a4real.org'];
const FRESH_SECONDS = 60;
const STALE_SECONDS = 604800;
const ERROR_SECONDS = 30;

function clean(value, limit = 240) {
  const text = typeof value === 'string' ? value : '';
  return Array.from(text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uD800-\uDFFF\uFFFE\uFFFF]/gu, '').trim()).slice(0, limit).join('');
}
function label(value) { return clean(typeof value === 'object' && value ? value['#text'] : value); }
export function safeTrackUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'www.last.fm' && !url.username && !url.password && !url.port && url.pathname.startsWith('/music/') ? url.href : null;
  } catch { return null; }
}
export function safeArtworkUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash) return null;
    if (url.hostname === ART_HOST) {
      if (url.pathname.includes('2a96cbd8b46e442fc41c2b86b821562f')) return null;
      return /^\/i\/u\/(?:\d{1,4}x\d{1,4}|\d{1,4}s)\/[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp)$/.test(url.pathname) ? url.href : null;
    }
    if (['cdn-images.dzcdn.net', 'e-cdns-images.dzcdn.net'].includes(url.hostname)) {
      return /^\/images\/cover\/[a-f0-9]{32}\/250x250-000000-80-0-0\.jpg$/.test(url.pathname) ? url.href : null;
    }
    return null;
  } catch { return null; }
}
function lastfmArtwork(value) {
  const safe = safeArtworkUrl(value);
  return safe && new URL(safe).hostname === ART_HOST ? safe : null;
}
function matchingLabel(value) {
  return clean(value).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
export function artworkCandidates(payload, track) {
  if (!Array.isArray(payload?.data)) return [];
  const title = matchingLabel(track.title), artist = matchingLabel(track.artist), album = matchingLabel(track.album);
  return payload.data.slice(0, 10).filter(item =>
    matchingLabel(item?.title) === title && matchingLabel(item?.artist?.name) === artist &&
    Number.isSafeInteger(item?.album?.id) && item.album.id > 0 && safeArtworkUrl(item.album.cover_medium) &&
    new URL(item.album.cover_medium).hostname !== ART_HOST
  ).sort((a, b) => Number(matchingLabel(b.album.title) === album) - Number(matchingLabel(a.album.title) === album))
    .slice(0, 3).map(item => ({ artwork: safeArtworkUrl(item.album.cover_medium), artworkSource: 'deezer', artworkPage: `https://www.deezer.com/album/${item.album.id}` }));
}
function matchingAlbum(value) { return matchingLabel(value).replace(/\s+/g, ''); }
export function albumArtworkCandidates(payload, track) {
  if (!Array.isArray(payload?.data) || !matchingAlbum(track.album)) return [];
  const artist = matchingLabel(track.artist), album = matchingAlbum(track.album);
  return payload.data.slice(0, 10).filter(item =>
    matchingAlbum(item?.title) === album && matchingLabel(item?.artist?.name) === artist &&
    Number.isSafeInteger(item?.id) && item.id > 0 && safeArtworkUrl(item.cover_medium) &&
    new URL(item.cover_medium).hostname !== ART_HOST
  ).slice(0, 3).map(item => ({ artwork: safeArtworkUrl(item.cover_medium), artworkSource: 'deezer', artworkPage: `https://www.deezer.com/album/${item.id}` }));
}
export function appleMusicSearch(track) {
  return `https://music.apple.com/in/search?${new URLSearchParams({ term: `${track.artist} ${track.title}` })}`;
}
// Apple India sometimes omits these releases from search. Revalidate the
// track against the catalog before linking, even for known album IDs.
const albumHints = new Map([['yashraj/mayanagri', 6828409231]]);
function credited(name, artist) {
  const target = matchingLabel(artist);
  return !!target && [name, ...clean(name).split(/, | & /)].some(part => matchingLabel(part) === target);
}
export function appleMusicCandidate(payload, track) {
  if (!Array.isArray(payload?.results) || track.title === 'Unknown track' || track.artist === 'Unknown artist') return null;
  const album = matchingLabel(track.album);
  const matches = payload.results.filter(item =>
    item?.kind === 'song' && matchingLabel(item.trackName) === matchingLabel(track.title) &&
    (album ? matchingLabel(item.collectionName) === album && credited(item.artistName, track.artist)
           : matchingLabel(item.artistName) === matchingLabel(track.artist)) &&
    Number.isSafeInteger(item.trackId) && item.trackId > 0 &&
    Number.isSafeInteger(item.collectionId) && item.collectionId > 0
  );
  if (new Set(matches.map(item => item.trackId)).size !== 1) return null;
  const found = matches[0];
  return `https://music.apple.com/in/album/${found.collectionId}?i=${found.trackId}`;
}
function profile(username) { return `https://www.last.fm/user/${encodeURIComponent(username)}`; }
function unavailable(username, now) {
  return { status: 'unavailable', track: null, profileUrl: username ? profile(username) : null, checkedAt: new Date(now).toISOString(), stale: false };
}
export function normalizeRecentTracks(payload, username, now = Date.now()) {
  if (!payload || payload.error || !payload.recenttracks || !Object.hasOwn(payload.recenttracks, 'track')) throw new Error('Invalid upstream response');
  const rows = payload.recenttracks.track;
  const raw = Array.isArray(rows) ? rows[0] : rows;
  const base = { status: 'empty', track: null, profileUrl: profile(username), checkedAt: new Date(now).toISOString(), stale: false };
  if (!raw || (Array.isArray(rows) && !rows.length)) return base;
  if (typeof raw !== 'object') throw new Error('Invalid track');
  const timestamp = Number(raw.date?.uts);
  const playedAt = Number.isSafeInteger(timestamp) && timestamp > 0 && timestamp * 1000 <= now + 60000 ? new Date(timestamp * 1000).toISOString() : null;
  const artwork = (Array.isArray(raw.image) ? [...raw.image].reverse() : []).map(item => lastfmArtwork(item?.['#text'])).find(Boolean) || null;
  return {
    ...base,
    status: raw['@attr']?.nowplaying === 'true' ? 'playing' : 'recent',
    track: { title: label(raw.name) || 'Unknown track', artist: label(raw.artist) || 'Unknown artist', album: label(raw.album), url: safeTrackUrl(raw.url), artwork, artworkSource: artwork ? 'lastfm' : null, artworkPage: artwork ? safeTrackUrl(raw.url) || profile(username) : null, appleMusicUrl: null, appleMusicMatched: false, playedAt },
  };
}
function xml(value) { return clean(value, 1000).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c])); }
function width(char) { return /[\u0000-\u007f]/.test(char) ? (/[MW@]/.test(char) ? 0.9 : 0.6) : 1; }
function truncate(text, max) {
  let result = '', used = 0;
  for (const char of Array.from(text)) { if (used + width(char) > max) return result.trimEnd() + '…'; result += char; used += width(char); }
  return result;
}
function titleLines(text) {
  const chars = Array.from(text), lines = []; let line = '', used = 0;
  while (chars.length && lines.length < 2) {
    const char = chars.shift();
    if (used + width(char) > 15) { lines.push(line.trim()); line = ''; used = 0; }
    if (lines.length === 2) { lines[1] = truncate(lines[1], 14).replace(/…?$/, '…'); return lines; }
    line += char; used += width(char);
  }
  if (line) lines.push(line.trim());
  return lines;
}
export function renderSVG(data, artwork = null) {
  const direct = data.source === 'direct';
  const active = data.status === 'playing' && !data.stale;
  const state = active ? 'NOW PLAYING' : data.stale && data.track ? 'LAST SEEN · CACHED' : data.status === 'recent' ? (data.stale ? 'RECENTLY SCROBBLED · CACHED' : 'LAST PLAYED') : data.status === 'empty' ? 'NOTHING SCROBBLED YET' : 'LISTENING UNAVAILABLE';
  const title = data.track?.title || (data.status === 'empty' ? 'A quiet moment.' : 'Between tracks.');
  const artist = data.track?.artist || (direct ? 'Music' : 'Music, via Last.fm');
  const desc = `${state}. ${data.track ? `${title} by ${artist}${data.track.album ? `, from ${data.track.album}` : ''}.` : 'No listening data available.'} ${direct ? 'Device-reported activity may be delayed.' : 'Last.fm reports listening activity; scrobbles may be delayed.'}${data.track?.artworkSource === 'deezer' ? ' Artwork via Deezer.' : ''}`;
  const lines = titleLines(title);
  const image = artwork && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(artwork) ? `<image x="28" y="62" width="120" height="120" preserveAspectRatio="xMidYMid slice" href="${artwork}"/>` : '<rect x="28" y="62" width="120" height="120" fill="#ddd2bb"/><path d="M47 143V103h14v40m14 15V87h14v71m14-29v-16h14v16" fill="#24645b"/><path d="M28 62h120v120H28z" fill="none" stroke="#b3a991"/>';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="220" viewBox="0 0 640 220" role="img" aria-labelledby="title desc"><title id="title">${xml(`On rotation — ${title}`)}</title><desc id="desc">${xml(desc)}</desc><rect width="640" height="220" fill="#e9dfc8"/><path d="M0 2h640" stroke="#f68b69" stroke-width="4"/><g font-family="Arial, Helvetica, sans-serif" fill="#29251f"><text x="28" y="34" font-size="12" font-weight="700" letter-spacing="2">ON ROTATION</text><circle cx="181" cy="68" r="3" fill="${active ? '#24645b' : '#625c50'}"/><text x="194" y="72" font-size="11" letter-spacing="1.1" fill="${active ? '#24645b' : '#625c50'}">${state}</text>${lines.map((line, i) => `<text x="178" y="${109 + i * 32}" font-size="28" font-weight="700">${xml(line)}</text>`).join('')}<text x="178" y="166" font-size="16">${xml(truncate(artist, 25))}</text><text x="178" y="189" font-size="12" fill="#625c50">${xml(truncate(data.track?.album || (direct ? 'Device scrobble' : 'Scrobbled across devices · Last.fm'), 34))}</text></g>${image}<path d="M28 205h584" stroke="#b3a991"/></svg>`;
}
async function boundedBody(response, limit) {
  const length = Number(response.headers.get('content-length'));
  if (length > limit) { await response.body?.cancel(); throw new Error('Response too large'); }
  if (!response.body) throw new Error('Missing response body');
  const reader = response.body.getReader(), chunks = []; let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      total += value.byteLength;
      if (total > limit) throw new Error('Response too large');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  const all = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.byteLength; }
  return all;
}
function rasterType(bytes) {
  if (bytes.length >= 24 && [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return view.getUint32(16) <= 2048 && view.getUint32(20) <= 2048 ? 'image/png' : null;
  }
  if (bytes.length >= 12 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return 'image/jpeg';
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4))==='RIFF' && String.fromCharCode(...bytes.slice(8,12))==='WEBP') return 'image/webp';
  return null;
}
function base64(bytes) { let value = ''; for (const byte of bytes) value += String.fromCharCode(byte); return btoa(value); }
// Single-owner ListenBrainz submission subset. Never persist a raw request.
const MAX_SUBMISSION = 512 * 1024;
const WRITE = `INSERT INTO music_state(slot,stamp,expires,title,artist,album)
 VALUES(?,?,?,?,?,?) ON CONFLICT(slot) DO UPDATE SET
 stamp=excluded.stamp, expires=excluded.expires, title=excluded.title,
 artist=excluded.artist, album=excluded.album
 WHERE excluded.stamp > music_state.stamp`;

async function authenticated(request, secret) {
  const token = /^token ([!-~]{32,256})$/i.exec(request.headers.get('authorization') || '')?.[1];
  if (!token || !/^[!-~]{32,256}$/.test(secret || '')) return false;
  const hash = s => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  const [a,b] = await Promise.all([hash(token),hash(secret)]);
  if (crypto.subtle.timingSafeEqual) return crypto.subtle.timingSafeEqual(a,b);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i=0;i<x.length;i++) diff |= x[i]^y[i];
  return diff === 0;
}

function submission(body, now) {
  const type = body?.listen_type, rows = body?.payload;
  if (!['playing_now','single','import'].includes(type) || !Array.isArray(rows) ||
      !rows.length || rows.length > (type === 'import' ? 1000 : 1)) return null;
  let newest;
  for (const item of rows) {
    const meta = item?.track_metadata;
    const title = clean(meta?.track_name), artist = clean(meta?.artist_name);
    if (!title || !artist) return null;
    const album = clean(meta.release_name);
    if (type === 'playing_now') {
      if (item.listened_at != null) return null;
      const ms = meta.additional_info?.duration_ms;
      const ttl = Number.isSafeInteger(ms) && ms > 0 ? Math.min(ms,600000) : 90000;
      return ['playing',now,now+ttl,title,artist,album];
    }
    const stamp = item.listened_at * 1000;
    if (!Number.isSafeInteger(item.listened_at) || stamp < 1033410600000 || stamp > now+30000) return null;
    if (!newest || stamp > newest[1]) newest = ['recent',stamp,0,title,artist,album];
  }
  return newest;
}

async function ingest(request, env, path, now) {
  const reply = (body,status=200) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
  const validate = path === '/1/validate-token';
  if (request.method !== (validate?'GET':'POST')) return reply({error:'Method not allowed'},405);
  if (!env.MUSIC_DB || !env.SCROBBLE_TOKEN) return reply({error:'Disabled'},503);
  if (!await authenticated(request,env.SCROBBLE_TOKEN)) return reply({valid:false,error:'Unauthorized'},401);
  if (validate) return reply({valid:true,code:200,message:'Token valid.',user_name:'listener'});
  if (path === '/1/playing-now/delete') {
    await env.MUSIC_DB.prepare("DELETE FROM music_state WHERE slot='playing' AND stamp<=?").bind(now).run();
    return reply({status:'ok'});
  }
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||'')) return reply({error:'Expected JSON'},415);
  let row;
  try {
    const bytes = await boundedBody(request, MAX_SUBMISSION);
    row = submission(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),now);
  } catch (error) {
    return reply({error:'Invalid submission'},error.message==='Response too large'?413:400);
  }
  if (!row) return reply({error:'Invalid listen'},400);
  await env.MUSIC_DB.prepare(WRITE).bind(...row).run();
  return reply({status:'ok'});
}

async function directFeed(db, now) {
  const row = await db.prepare(`SELECT * FROM music_state
    WHERE slot='recent' OR expires>?
    ORDER BY stamp DESC, (slot='playing') DESC LIMIT 1`).bind(now).first();
  const data = {source:'direct',status:'empty',checkedAt:new Date(now).toISOString(),track:null,stale:false};
  if (!row) return data;
  data.status = row.slot;
  if (row.slot==='playing') data.expiresAt = new Date(row.expires).toISOString();
  data.track = {title:row.title,artist:row.artist,album:row.album,
    playedAt:row.slot==='recent'?new Date(row.stamp).toISOString():null,
    artwork:null,appleMusicMatched:false};
  return data;
}

export function createMusicService({ fetchImpl = (...args) => fetch(...args), cache = null, now = () => Date.now(), timeoutMs = 4500, logger = console, artworkFallback = true, appleMusicLookup = true } = {}) {
  const inflight = new Map();
  let lastDiagnostic = '', lastDiagnosticAt = 0;
  function diagnostic(kind, details = {}) {
    const record = { build: BUILD, kind, ...details };
    const signature = JSON.stringify(record);
    if (signature !== lastDiagnostic || now() - lastDiagnosticAt >= 60000) {
      lastDiagnostic = signature; lastDiagnosticAt = now();
      try { logger.warn('Music diagnostic', record); } catch { /* Diagnostics never block responses. */ }
    }
  }
  async function timed(url, limit, accept, timeout = timeoutMs, readErrorBody = false) {
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([
        (async () => {
          const response = await fetchImpl(url, { signal: controller.signal, redirect: 'manual', headers: { Accept: accept } });
          if (response.status >= 300 && response.status < 400) throw new LookupFailure('upstream_redirect');
          if ((!response.ok || response.status >= 300) && !readErrorBody) throw new LookupFailure('upstream_http', { status: response.status });
          return { status: response.status, ok: response.ok, bytes: await boundedBody(response, limit), type: response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() };
        })(),
        new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new LookupFailure('upstream_timeout')); }, timeout); }),
      ]);
    } finally { clearTimeout(timer); }
  }
  const activeCache = () => cache || globalThis.caches?.default;
  async function match(key) { try { return await activeCache()?.match(key); } catch { return null; } }
  async function put(key, value, ttl) {
    try { await activeCache()?.put(key, new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}` } })); } catch { /* Cache eviction must not prevent a response. */ }
  }
  const identity = track => encodeURIComponent(JSON.stringify([track.artist, track.title, track.album].map(matchingLabel)));
  const coverKey = (request, track) => `${new URL(request.url).origin}/__music-cover-lookup/${BUILD}/${identity(track)}`;
  const appleKey = (request, track) => `${new URL(request.url).origin}/__music-apple-v2/${BUILD}/${identity(track)}`;
  async function cachedJSON(key) { try { return await (await match(key))?.json(); } catch { return null; } }
  async function lastGood(base) {
    const previous = await cachedJSON(base + '/stale');
    const age = now() - Date.parse(previous?.checkedAt);
    return previous && age >= 0 && age < STALE_SECONDS * 1000 ? { ...previous, stale: true, enriching: false } : null;
  }
  async function appleFor(request, track) {
    const key = appleKey(request, track), cached = await cachedJSON(key);
    if (cached) return cached;
    if (inflight.has(key)) return inflight.get(key);
    const promise = (async () => {
      let value = { appleMusicUrl: appleMusicSearch(track), appleMusicMatched: false }, ttl = 86400;
      try {
        if (track.title !== 'Unknown track' && track.artist !== 'Unknown artist') {
          async function catalog(path, params) {
            const url = new URL(path, 'https://itunes.apple.com');
            url.search = new URLSearchParams(params);
            const result = await timed(url.href, 131072, 'application/json', Math.min(timeoutMs, 2000));
            const payload = JSON.parse(new TextDecoder().decode(result.bytes));
            if (!Array.isArray(payload?.results)) throw new Error('Invalid catalog');
            return payload;
          }
          const songs = await catalog('/search', { term: `${track.artist} ${track.title}`, entity: 'song', media: 'music', country: 'in', limit: '10' });
          let matched = appleMusicCandidate(songs, track);
          // Some collaborations are indexed under the album's full credits.
          if (!matched && matchingLabel(track.album)) {
            const hint = albumHints.get(`${matchingLabel(track.artist)}/${matchingLabel(track.album)}`);
            const ids = new Set();
            if (hint) ids.add(hint);
            else {
              const albums = await catalog('/search', { term: track.album, country: 'in', entity: 'album', limit: '10' });
              for (const a of albums.results) {
                if (a?.wrapperType === 'collection' && Number.isSafeInteger(a.collectionId) && a.collectionId > 0 &&
                    matchingLabel(a.collectionName) === matchingLabel(track.album) && credited(a.artistName, track.artist))
                  ids.add(a.collectionId);
              }
            }
            if (ids.size === 1) {
              const [id] = ids;
              const album = await catalog('/lookup', { id, country: 'in', entity: 'song' });
              matched = appleMusicCandidate({ results: album.results.filter(a => a?.collectionId === id) }, track);
            }
          }
          if (matched) { value = { appleMusicUrl: matched, appleMusicMatched: true }; ttl = 2592000; }
        }
      } catch { ttl = 300; }
      await put(key, value, ttl); return value;
    })();
    inflight.set(key, promise);
    try { return await promise; } finally { inflight.delete(key); }
  }
  async function warmEnrichment(request, data) {
    if (!data.track) return data;
    const copy = structuredClone(data);
    if (appleMusicLookup) {
      const cached = await cachedJSON(appleKey(request, copy.track));
      if (copy.source === 'direct') copy.enriching = !cached;
      Object.assign(copy.track, cached || { appleMusicUrl: appleMusicSearch(copy.track), appleMusicMatched: false });
    }
    if (artworkFallback) {
      const cover = await cachedJSON(coverKey(request, copy.track));
      if (cover) Object.assign(copy.track, cover);
    }
    return copy;
  }
  async function enrich(request, data, env, base) {
    const key = base + '/enrichment';
    if (inflight.has(key)) return inflight.get(key);
    const promise = (async () => {
      const copy = structuredClone(data);
      if (copy.track) {
        await Promise.all([
          artworkFallback ? resolveArtwork(request, copy.track, env, copy.profileUrl).then(value => Object.assign(copy.track, value)).catch(() => {}) : null,
          appleMusicLookup ? appleFor(request, copy.track).then(value => Object.assign(copy.track, value)).catch(() => {}) : null,
        ]);
      }
      copy.enriching = false;
      // A slow older enrichment must not overwrite a newer metadata snapshot.
      const current = await cachedJSON(base);
      if (!current || current.checkedAt === copy.checkedAt) {
        await put(base + '/stale', copy, STALE_SECONDS);
        await put(base, copy, FRESH_SECONDS);
      }
      return copy;
    })();
    inflight.set(key, promise);
    try { return await promise; } finally { inflight.delete(key); }
  }
  async function dataFor(request, env, ctx) {
    const username = /^[A-Za-z0-9_-]{1,64}$/.test(env.LASTFM_USERNAME || '') ? env.LASTFM_USERNAME : '';
    if (!username || !env.LASTFM_API_KEY) { diagnostic('configuration_missing', { usernameReady: !!username, apiKeyReady: !!env.LASTFM_API_KEY }); return unavailable(username, now()); }
    const base = `${new URL(request.url).origin}/__music-cache/${BUILD}/${encodeURIComponent(username)}`;
    const background = typeof ctx?.waitUntil === 'function';
    const cached = await cachedJSON(base);
    if (cached) return cached;
    async function refresh() {
      if (inflight.has(base)) return structuredClone(await inflight.get(base));
      const promise = (async () => {
        try {
          const url = new URL(API);
          url.search = new URLSearchParams({ method: 'user.getRecentTracks', user: username, api_key: env.LASTFM_API_KEY, format: 'json', limit: '1' });
          const result = await timed(url.href, 65536, 'application/json', timeoutMs, true);
          let payload;
          try { payload = JSON.parse(new TextDecoder().decode(result.bytes)); }
          catch { throw new LookupFailure(result.ok ? 'invalid_response' : 'upstream_http', result.ok ? {} : { status: result.status }); }
          if (payload?.error) {
            const code = Number(payload.error);
            throw new LookupFailure('lastfm_error', { lastfmCode: Number.isInteger(code) && code > 0 && code < 1000 ? code : null });
          }
          if (!result.ok) throw new LookupFailure('upstream_http', { status: result.status });
          const data = await warmEnrichment(request, normalizeRecentTracks(payload, username, now()));
          data.enriching = !!data.track && (artworkFallback || appleMusicLookup);
          await put(base + '/stale', data, STALE_SECONDS);
          await put(base, data, FRESH_SECONDS);
          if (!data.enriching) return data;
          if (background) { ctx.waitUntil(enrich(request, data, env, base)); return data; }
          return enrich(request, data, env, base);
        } catch (error) {
          diagnostic(error instanceof LookupFailure ? error.kind : 'network_or_invalid_response', error instanceof LookupFailure ? error.details : {});
          const data = await lastGood(base) || unavailable(username, now());
          await put(base, data, ERROR_SECONDS); return data;
        }
      })();
      inflight.set(base, promise);
      try { return structuredClone(await promise); } finally { inflight.delete(base); }
    }
    const previous = background ? await lastGood(base) : null;
    if (previous) { ctx.waitUntil(refresh()); return previous; }
    return refresh();
  }
  async function artworkFor(request, value, operationTimeout = 2500) {
    const url = safeArtworkUrl(value); if (!url) return null;
    const key = `${new URL(request.url).origin}/__music-art/${BUILD}/${encodeURIComponent(url)}`;
    const cached = await match(key); if (cached) return (await cached.json()).image;
    if (inflight.has(key)) return inflight.get(key);
    const promise = (async () => {
      try {
        const result = await timed(url, 102400, 'image/jpeg,image/png,image/webp', Math.min(timeoutMs, operationTimeout, 2500));
        const type = rasterType(result.bytes);
        if (!type || type !== result.type) throw new Error('Invalid artwork');
        const image = `data:${type};base64,${base64(result.bytes)}`;
        await put(key, { image }, 86400);
        return image;
      } catch { await put(key, { image: null }, 300); return null; }
    })();
    inflight.set(key, promise);
    try { return await promise; } finally { inflight.delete(key); }
  }
  async function resolveArtwork(request, track, env, profileUrl) {
    const deadline = Date.now() + 3000;
    const remaining = () => Math.max(0, Math.min(timeoutMs, 1200, deadline - Date.now()));
    const empty = { artwork: null, artworkSource: null, artworkPage: null };
    const usable = async value => remaining() > 0 && !!(await artworkFor(request, value, remaining()));
    let transient = false;
    const primary = lastfmArtwork(track.artwork);
    if (primary && await usable(primary)) return { artwork: primary, artworkSource: 'lastfm', artworkPage: safeTrackUrl(track.url) || profileUrl };
    if (primary) transient = true;
    if (!matchingLabel(track.title) || !matchingLabel(track.artist) || track.title === 'Unknown track' || track.artist === 'Unknown artist') return empty;
    const identity = [track.artist, track.title, track.album].map(matchingLabel);
    const key = `${new URL(request.url).origin}/__music-cover-lookup/${BUILD}/${encodeURIComponent(JSON.stringify(identity))}`;
    try {
      const cached = await (await match(key))?.json();
      if (cached) {
        if (!cached.artwork) return empty;
        if (safeArtworkUrl(cached.artwork) && await usable(cached.artwork)) return cached;
        transient = true;
      }
    } catch { transient = true; }
    if (inflight.has(key)) return inflight.get(key);
    const promise = (async () => {
      async function metadata(url) {
        const budget = remaining(); if (!budget) throw new Error('Artwork budget exhausted');
        const result = await timed(url, 65536, 'application/json', budget);
        return JSON.parse(new TextDecoder().decode(result.bytes));
      }
      if (env.LASTFM_API_KEY && track.album && remaining()) {
        try {
          const url = new URL(API);
          url.search = new URLSearchParams({ method: 'album.getInfo', artist: track.artist, album: track.album, api_key: env.LASTFM_API_KEY, format: 'json', autocorrect: '1' });
          const info = await metadata(url.href);
          if (info.error && ![6, 7].includes(Number(info.error))) transient = true;
          if (matchingLabel(label(info.album?.artist)) === identity[0] && matchingLabel(label(info.album?.name)) === identity[2]) {
            const images = (Array.isArray(info.album?.image) ? [...info.album.image].reverse() : []).map(item => lastfmArtwork(item?.['#text'])).filter(Boolean);
            for (const candidate of [...new Set(images)].slice(0, 2)) {
              if (await usable(candidate)) {
                const cover = { artwork: candidate, artworkSource: 'lastfm', artworkPage: safeTrackUrl(info.album.url) || safeTrackUrl(track.url) || profileUrl };
                await put(key, cover, 604800); return cover;
              }
              transient = true;
            }
          }
        } catch { transient = true; }
      }
      if (track.album && remaining()) {
        try {
          const url = new URL('https://api.deezer.com/search/album');
          // Separate a joined catalogue suffix such as DL91FM without relaxing artist matching.
          const albumQuery = track.album.replace(/(\d)([A-Za-z])/g, '$1 $2');
          url.search = new URLSearchParams({ q: `${track.artist} ${albumQuery}`, limit: '10' });
          const catalog = await metadata(url.href);
          if (!Array.isArray(catalog?.data)) throw new Error('Invalid artwork catalog');
          for (const candidate of albumArtworkCandidates(catalog, track)) {
            if (await usable(candidate.artwork)) { await put(key, candidate, 604800); return candidate; }
            transient = true;
          }
        } catch { transient = true; }
      }
      if (remaining()) {
        try {
          const url = new URL('https://api.deezer.com/search');
          url.search = new URLSearchParams({ q: `${track.artist} ${track.title}`, limit: '10' });
          const catalog = await metadata(url.href);
          if (!Array.isArray(catalog?.data)) throw new Error('Invalid artwork catalog');
          for (const candidate of artworkCandidates(catalog, track)) {
            if (await usable(candidate.artwork)) { await put(key, candidate, 604800); return candidate; }
            transient = true;
          }
        } catch { transient = true; }
      }
      await put(key, empty, transient ? 300 : 3600);
      return empty;
    })();
    inflight.set(key, promise);
    try { return await promise; } finally { inflight.delete(key); }
  }
  return {
    async fetch(request, env = {}, ctx) {
      const url = new URL(request.url), svg = url.pathname === '/api/now-playing.svg';
      if (['/1/validate-token','/1/submit-listens','/1/playing-now/delete'].includes(url.pathname)) {
        try { return await ingest(request,env,url.pathname,now()); }
        catch { return Response.json({error:'Service unavailable'},{status:503,headers:{'Cache-Control':'no-store'}}); }
      }
      if (!svg && url.pathname !== '/api/now-playing') return new Response('Not found', { status: 404 });
      const origin = request.headers.get('Origin');
      const allowed = (env.PORTFOLIO_ORIGINS || DEFAULT_ORIGINS.join(',')).split(',').map(value => value.trim()).filter(value => { try { return new URL(value).origin === value && value.startsWith('https://'); } catch { return false; } });
      const headers = new Headers({ 'X-Music-Build': BUILD, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=60', 'Content-Type': svg ? 'image/svg+xml; charset=utf-8' : 'application/json; charset=utf-8' });
      if (svg) headers.set('Content-Security-Policy', "default-src 'none'; img-src data:; style-src 'none'; sandbox");
      else {
        headers.set('Vary', 'Origin');
        if (origin && !allowed.includes(origin)) { diagnostic('origin_denied', { apexAllowed: allowed.includes(DEFAULT_ORIGINS[0]), wwwAllowed: allowed.includes(DEFAULT_ORIGINS[1]) }); return new Response('{"error":"Origin not allowed"}', { status: 403, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Music-Build': BUILD, 'Vary': 'Origin' } }); }
        if (origin) headers.set('Access-Control-Allow-Origin', origin);
      }
      if (request.method === 'OPTIONS') {
        headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
        headers.set('Access-Control-Max-Age', '86400');
        return new Response(null, { status: 204, headers });
      }
      if (!['GET', 'HEAD'].includes(request.method)) { headers.set('Allow', 'GET, HEAD, OPTIONS'); return new Response(null, { status: 405, headers }); }
      let data;
      const direct = !!(env.MUSIC_DB || env.SCROBBLE_TOKEN);
      if (direct) headers.set('X-Music-Build', BUILD+'-direct-1');
      if (direct) {
        try {
          if (!env.SCROBBLE_TOKEN || !env.MUSIC_DB) throw new Error('Incomplete setup');
          data = await directFeed(env.MUSIC_DB,now());
          if (data.track) {
            data = await warmEnrichment(request,data);
            const jobs = [];
            if (appleMusicLookup && !data.track.appleMusicMatched)
              jobs.push(appleFor(request,data.track).then(v=>Object.assign(data.track,v)));
            if (artworkFallback && svg)
              jobs.push(resolveArtwork(request,data.track,{},null).then(v=>Object.assign(data.track,v)));
            if (svg || !ctx?.waitUntil) { await Promise.allSettled(jobs); data.enriching = false; }
            else ctx.waitUntil(Promise.allSettled(jobs));
          }
        } catch { data = {...unavailable(null,now()),source:'direct'}; }
      } else data = await dataFor(request, env, ctx);
      if (svg && data.enriching) {
        const username = env.LASTFM_USERNAME;
        const base = `${url.origin}/__music-cache/${BUILD}/${encodeURIComponent(username)}`;
        data = await enrich(request, data, env, base);
      }
      if (data.stale || data.enriching) headers.set('Cache-Control', 'no-cache');
      else if (data.status === 'unavailable') headers.set('Cache-Control', 'public, max-age=30');
      if (direct) headers.set('Cache-Control','no-store');
      const image = svg && request.method !== 'HEAD' ? await artworkFor(request, data.track?.artwork) : null;
      return new Response(request.method === 'HEAD' ? null : svg ? renderSVG(data, image) : JSON.stringify(data), { headers });
    },
  };
}
const service = createMusicService();
export default { fetch(request, env, ctx) { return service.fetch(request, env, ctx); } };
