// Garde toute l’appli sur l’appareil. VERSION, FICHIERS et PAQUETS sont remplis par construire.mjs.
// FICHIERS s’installe d’un bloc. Les voix (PAQUETS : chemin → empreinte) sont trop lourdes pour ça : chacune est
// gardée quand elle arrive, un échec se rattrape à l’ouverture suivante, et une mise à jour ne reprend que celles qui changent.
const VERSION = "ukrainien-16e0661dad7e", FICHIERS = ["./","alphabet.js","app.js","apple-touch-icon.png","fonts/marck-script-cyrillic-400-normal.woff2","fonts/marck-script-latin-400-normal.woff2","fonts/nunito-cyrillic-wght-normal.woff2","fonts/nunito-latin-wght-normal.woff2","icone-512.png","lecons.js","manifest.webmanifest","opus.js","paquets.js","sons.js","style.css","web.css","web.js"], PAQUETS = {"paquets/m07.js":"f235c1a285de","paquets/m08.js":"9bb77bd5501e","paquets/m09.js":"42c1addab931","paquets/m10.js":"a580b36c8d85","paquets/m11.js":"4bd011139f03","paquets/m12.js":"10fb042e4ed3","paquets/m13.js":"1e33cdade3f8","paquets/m14.js":"4bb194276b68","paquets/m15.js":"99a079262aa8","paquets/m16.js":"4900c5c14bc8","paquets/m17.js":"003feb892b83","paquets/m18.js":"d7fce1217602","paquets/m19.js":"e54f902f2aa2","paquets/m20.js":"f5c3f0a0227f","paquets/m21.js":"e05c8bbd6f68","paquets/m22.js":"874c43783d6a","paquets/m23.js":"0d8c0c4218ea","paquets/m24.js":"1c5c99ebf5ec","paquets/m25.js":"b5d7358bdfcd","paquets/m26.js":"48ba1d7b01f3","paquets/m27.js":"a1e1a23e3fcd","paquets/m28.js":"ce9ac3046720"}, VOIX = "voix-ukrainien";
const cleVoix = (f) => new URL(f + "?h=" + PAQUETS[f], registration.scope).href;
async function voix(f) {
  const c = await caches.open(VOIX), cle = cleVoix(f), la = await c.match(cle);
  if (la) return la;
  try {
    const r = await fetch(cle);
    if (!r.ok) throw new Error("HTTP " + r.status);
    await c.put(cle, r); // échoue si le fichier arrive incomplet
    for (const k of await c.keys()) if (k.url !== cle && k.url.split("?")[0] === cle.split("?")[0]) await c.delete(k);
  } catch { return (await c.match(cle, { ignoreSearch: true })) ?? Response.error(); }
  return c.match(cle);
}
self.addEventListener("install", (e) => e.waitUntil(caches.open(VERSION)
  .then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys()
  .then((n) => Promise.all(n.filter((x) => x.startsWith("ukrainien-") && x !== VERSION).map((x) => caches.delete(x))))
  .then(() => caches.open(VOIX)).then(async (c) => { for (const k of await c.keys()) if (!Object.keys(PAQUETS).some((f) => cleVoix(f).split("?")[0] === k.url.split("?")[0])) await c.delete(k); })
  .then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return; // les leçons de GitHub passent sans être gardées ici
  const f = u.href.split("?")[0].slice(registration.scope.length);
  if (Object.hasOwn(PAQUETS, f)) return e.respondWith(voix(f));
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request.mode === "navigate" ? "./" : e.request, { ignoreSearch: true })).then((r) => r ?? fetch(e.request)));
});
