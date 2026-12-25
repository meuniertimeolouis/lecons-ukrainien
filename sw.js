// Garde toute l’appli sur l’appareil. VERSION et FICHIERS sont remplis par construire.mjs.
const VERSION = "ukrainien-1a166cfd45e2", FICHIERS = ["./","alphabet.js","app.js","apple-touch-icon.png","fonts/marck-script-cyrillic-400-normal.woff2","fonts/marck-script-latin-400-normal.woff2","fonts/nunito-cyrillic-wght-normal.woff2","fonts/nunito-latin-wght-normal.woff2","icone-512.png","lecons.js","manifest.webmanifest","opus.js","sons.js","style.css","web.css","web.js"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(VERSION)
  .then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys()
  .then((n) => Promise.all(n.filter((x) => x.startsWith("ukrainien-") && x !== VERSION).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return; // les leçons de GitHub passent sans être gardées ici
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request.mode === "navigate" ? "./" : e.request, { ignoreSearch: true })).then((r) => r ?? fetch(e.request)));
});
