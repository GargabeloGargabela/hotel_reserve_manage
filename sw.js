// غيّر رقم النسخة مع كل إصدار جديد عشان الكاش القديم يتمسح
const CACHE_NAME = 'masayef-pro-v2';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './css/styles.css',
  './js/storage.js',
  './js/finance.js',
  './js/ui.js',
  './js/app.js'
];
const ORIGIN = (self.location && self.location.origin) ? self.location.origin : '';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

function shouldCache(url) {
  if (url.includes('gstatic.com/firebasejs')) return true;
  if (!/^https?:/.test(url)) return true; // مسار نسبي = نفس الموقع
  return !!ORIGIN && url.startsWith(ORIGIN);
}

// Network-first: لو فيه نت ناخد أحدث نسخة ونحدّث الكاش، ولو أوفلاين نرجع للكاش
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method && req.method !== 'GET') return;
  const url = req.url || '';
  // طلبات Firebase/Google API (Firestore, Auth) بتعدي مباشرة وفيها نظام الأوفلاين الخاص بيها
  if (url.includes('googleapis.com') || url.includes('firebaseapp.com/__/')) return;

  event.respondWith(
    fetch(req)
      .then((resp) => {
        if (resp && resp.status === 200 && shouldCache(url)) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone));
        }
        return resp;
      })
      .catch(() =>
        caches.match(req).then((cached) => cached || caches.match('./index.html'))
      )
  );
});
