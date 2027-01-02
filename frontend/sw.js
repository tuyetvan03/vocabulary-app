/**
 * VocabFlow CEFR Service Worker — Network-First App Shell for Offline Resilience
 * Always fetches latest code when online; serves cached app shell seamlessly when Wi-Fi/4G drops.
 * Never intercepts /api/* endpoints (per-user offline data caching is handled in app.js).
 */
const CACHE_NAME = 'vocabflow-shell-v3';
const PRECACHE_URLS = [
    '/',
    '/index.html',
    '/css/styles.css',
    '/js/api.js',
    '/js/app.js',
    '/manifest.json',
    '/icon.svg'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => Promise.all(
                PRECACHE_URLS.map((url) => cache.add(url).catch(() => {}))
            ))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;
    if (url.pathname.startsWith('/api/')) return;
    if (url.pathname === '/sw.js') return;

    // Network-first: fresh updates when online, instant cached shell when offline!
    event.respondWith(
        fetch(req)
            .then((networkRes) => {
                if (networkRes && networkRes.ok && networkRes.type === 'basic') {
                    const copyExact = networkRes.clone();
                    const copyCanonical = url.search ? networkRes.clone() : null;
                    caches.open(CACHE_NAME)
                        .then((cache) => {
                            cache.put(req, copyExact).catch(() => {});
                            if (copyCanonical) {
                                cache.put(url.pathname, copyCanonical).catch(() => {});
                            }
                        })
                        .catch(() => {});
                }
                return networkRes;
            })
            .catch(async () => {
                const cached = await caches.match(req);
                if (cached) return cached;
                const cachedNoQuery = await caches.match(url.pathname);
                if (cachedNoQuery) return cachedNoQuery;
                if (req.mode === 'navigate') {
                    const indexCached = (await caches.match('/')) || (await caches.match('/index.html'));
                    if (indexCached) return indexCached;
                }
                return new Response('Offline', { status: 503, statusText: 'Offline' });
            })
    );
});
