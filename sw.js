// Garde toute l’appli sur l’appareil. VERSION, FICHIERS et PAQUETS sont remplis par construire.mjs.
// FICHIERS s’installe d’un bloc. Les voix (PAQUETS : chemin → empreinte) sont trop lourdes pour ça : chacune est
// gardée quand elle arrive, un échec se rattrape à l’ouverture suivante, et une mise à jour ne reprend que celles qui changent.
const VERSION = "ukrainien-9fd63f8d67fb", FICHIERS = ["./","alphabet.js","app.js","apple-touch-icon.png","fonts/commissioner-latin.woff2","fonts/literata-cyrillic.woff2","fonts/literata-latin.woff2","fonts/marck-script-cyrillic-400-normal.woff2","fonts/marck-script-latin-400-normal.woff2","icone-512.png","lecons.js","manifest.webmanifest","opus.js","paquets.js","sons.js","style.css","web.css","web.js"], PAQUETS = {"paquets/m04.js":"216d9eeadb7e","paquets/m07.js":"235edf926dff","paquets/m08.js":"ebc2039e6be2","paquets/m09.js":"35705c7c3b8b","paquets/m10.js":"b24265d91e23","paquets/m11.js":"f970f623c42a","paquets/m12.js":"7a575a346f9f","paquets/m13.js":"1e19cd2cec57","paquets/m14.js":"0f6d52500c8b","paquets/m15.js":"3c29c878f504","paquets/m16.js":"ff6e1d39fb99","paquets/m17.js":"5a1e9b207e29","paquets/m18.js":"8c4d7806fda7","paquets/m19.js":"cefbe18faab4","paquets/m20.js":"83b374406bcf","paquets/m21.js":"c1589573dbb2","paquets/m22.js":"bc0b0488a365","paquets/m23.js":"6115c99fdcc0","paquets/m24.js":"60b3cb317e63","paquets/m25.js":"87b5854df0c5","paquets/m26.js":"4f91afdc6070","paquets/m27.js":"01449064cfb4","paquets/m28.js":"b0d9d6278f43","paquets/m29.js":"b778db98de5c","paquets/m30.js":"592b3946cd2b","paquets/m31.js":"5dc3f6728bcb","paquets/m32.js":"8bee1889680e"}, VOIX = "voix-ukrainien";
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
