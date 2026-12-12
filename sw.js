/* Recomp Daily: keeps the app's own files on the device so it opens without a connection.
   Nothing you enter passes through here; your data stays in the app's storage on the device. */
const CACHE = 'recomp-daily-shell-v46';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'favicon-32.png'];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE)
    .then(cache => cache.addAll(SHELL.map(url => new Request(url, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.indexOf('recomp-daily-') === 0 && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (FONT_HOSTS.includes(url.hostname)) { event.respondWith(cacheFirst(event)); return; }
  if (url.origin !== self.location.origin) return;
  event.respondWith(networkFirst(event));
});

const slow = ms => new Promise((resolve, reject) => setTimeout(() => reject(new Error('slow network')), ms));

// Ask the server each time whether the app changed, so an update shows the next time it opens.
async function fromNetwork(request, cache) {
  const page = request.mode === 'navigate';
  let response = page ? await fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' }) : await fetch(request, { cache: 'no-cache' });
  if (response.redirected) response = new Response(response.body, { status: response.status, statusText: response.statusText, headers: response.headers });
  if (response.ok) cache.put(page ? request.url.split('#')[0] : request, response.clone()).catch(() => {});
  return response;
}

// The newest copy when there is a connection, the stored copy when there is not (or when the network is too slow to wait for).
async function networkFirst(event) {
  const request = event.request, cache = await caches.open(CACHE);
  const stored = (await cache.match(request, { ignoreSearch: true })) || (request.mode === 'navigate' ? await cache.match('index.html') : undefined);
  const fresh = fromNetwork(request, cache);
  if (!stored) return fresh;
  event.waitUntil(fresh.catch(() => {}));
  try { const response = await Promise.race([fresh, slow(4000)]); return response.ok ? response : stored; } catch (e) { return stored; }
}

// Typefaces never change under the same address: keep the first copy. A typeface is a nicety, so the page never waits long for one.
async function cacheFirst(event) {
  const request = event.request, cache = await caches.open(CACHE), stored = await cache.match(request);
  if (stored) return stored;
  const fresh = fetch(request).then(response => { if (response.ok || response.type === 'opaque') cache.put(request, response.clone()).catch(() => {}); return response; });
  event.waitUntil(fresh.catch(() => {}));
  try { return await Promise.race([fresh, slow(3000)]); }
  catch (e) { return request.destination === 'style' ? new Response('', { headers: { 'Content-Type': 'text/css' } }) : Response.error(); }
}
