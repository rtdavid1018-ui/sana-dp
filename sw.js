/* SANA 전시 화면: offline copy. Change VERSION whenever a file here changes. */
const VERSION = 'sana-dp-pwa-2026-11-28-1';
const FILES = ["index.html", "manifest.webmanifest", "icons/apple-touch-icon.png", "icons/favicon-32.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "media/hover.mp4", "media/inter.mp4", "media/reel.mp4"];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

/* clips: Safari asks for video in byte ranges, so a saved clip answers with the part asked for (206) */
const whole = new Map();          // url -> the saved clip, read once while this worker runs
async function clip(req) {
  let got = whole.get(req.url);
  if (!got) {
    const hit = await (await caches.open(VERSION)).match(req.url, { ignoreSearch: true });
    if (!hit) return fetch(req);    // not saved yet: the network answers, ranges and all
    got = { type: hit.headers.get('Content-Type') || 'video/mp4', buf: await hit.arrayBuffer() };
    whole.set(req.url, got);
  }
  const { type, buf } = got, size = buf.byteLength;
  const m = /^bytes=(\d*)-(\d*)$/.exec((req.headers.get('range') || '').trim());
  if (!m) return new Response(buf, { headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } });
  let start, end;
  if (m[1] === '') { start = Math.max(0, size - Number(m[2] || 0)); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  return new Response(buf.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers: {
    'Content-Type': type, 'Content-Length': String(end - start + 1),
    'Content-Range': 'bytes ' + start + '-' + end + '/' + size, 'Accept-Ranges': 'bytes' } });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.headers.has('range') || req.destination === 'video') { e.respondWith(clip(req)); return; }
  if (req.mode !== 'navigate') {    // icons, manifest: the saved copy, else the network
    e.respondWith(caches.open(VERSION).then((c) => c.match(req, { ignoreSearch: true })).then((hit) => hit || fetch(req)));
    return;
  }
  /* the page: the saved copy at once; when the network is there a newer upload is saved quietly for the next launch */
  const update = fetch(req).then(async (r) => {
    if (r.ok && r.status === 200 && r.type === 'basic' && !r.redirected) await (await caches.open(VERSION)).put('index.html', r.clone());
    return r;
  }).catch(() => null);
  e.waitUntil(update);
  e.respondWith(caches.open(VERSION)
    .then((c) => c.match('index.html'))
    .then((hit) => hit || update.then((r) => r || Response.error())));
});
