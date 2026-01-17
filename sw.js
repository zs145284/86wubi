const STATIC_CACHE = '86wubi-static-v20260116-1';
const GIF_CACHE = '86wubi-gif-v20260116-1';

const PRECACHE_URLS = [
	'./',
	'./index.html',
	'./style.css',
	'./script.js',
	'./alpinejs-3.12.2.js',
	'./text.txt'
];

self.addEventListener('install', (event) => {
	event.waitUntil((async () => {
		const cache = await caches.open(STATIC_CACHE);
		await cache.addAll(PRECACHE_URLS);
		await self.skipWaiting();
	})());
});

self.addEventListener('activate', (event) => {
	event.waitUntil((async () => {
		const keys = await caches.keys();
		await Promise.all(keys.map((k) => {
			if (k === STATIC_CACHE || k === GIF_CACHE) {
				return null;
			}
			if (k.startsWith('86wubi-static-') || k.startsWith('86wubi-gif-')) {
				return caches.delete(k);
			}
			return null;
		}));
		await self.clients.claim();
	})());
});

function isGifRequest(url) {
	return url.pathname.startsWith('/cache/') && url.pathname.endsWith('.gif');
}

async function staleWhileRevalidateGif(request) {
	const cache = await caches.open(GIF_CACHE);
	const cached = await cache.match(request);
	const fetchPromise = fetch(request).then((resp) => {
		if (resp && resp.ok) {
			cache.put(request, resp.clone());
		}
		return resp;
	}).catch(() => null);
	if (cached) {
		fetchPromise;
		return cached;
	}
	const network = await fetchPromise;
	if (network) {
		return network;
	}
	return new Response('', {status: 504});
}

async function cacheFirstStatic(request) {
	const cache = await caches.open(STATIC_CACHE);
	const cached = await cache.match(request);
	if (cached) {
		return cached;
	}
	try {
		const resp = await fetch(request);
		if (resp && resp.ok) {
			cache.put(request, resp.clone());
		}
		return resp;
	} catch (e) {
		const fallback = await cache.match('./index.html');
		if (fallback) {
			return fallback;
		}
		return new Response('', {status: 504});
	}
}

self.addEventListener('fetch', (event) => {
	const request = event.request;
	if (request.method !== 'GET') {
		return;
	}
	const url = new URL(request.url);
	if (url.origin !== self.location.origin) {
		return;
	}
	if (url.pathname.endsWith('/sw.js') || url.pathname === '/sw.js') {
		return;
	}
	if (isGifRequest(url)) {
		event.respondWith(staleWhileRevalidateGif(request));
		return;
	}
	if (request.mode === 'navigate') {
		event.respondWith(cacheFirstStatic('./index.html'));
		return;
	}
	event.respondWith(cacheFirstStatic(request));
});

