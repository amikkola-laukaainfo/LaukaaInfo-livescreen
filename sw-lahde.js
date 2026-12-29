// Minimaalinen Service Worker PWA-asennusta ja Android Web Share Targetia varten
const CACHE_NAME = 'laukaainfo-lahde-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Päästetään kaikki pyynnöt suoraan verkkoon (ei offline-välimuistitusta admin-datalle)
  event.respondWith(fetch(event.request));
});

