"use strict";
/* Version web (iPhone) : chargé après app.js, qui reste celui du PC et d’Android. */

/* ---------- Sons ----------
   Les enregistrements sont en Ogg Opus, que les iPhone un peu anciens ne lisent pas.
   On les décode ici (libopus) et on donne au lecteur un WAV, lu partout.
   Un décodeur garde la trace du son précédent : chaque son a le sien, préparé d’avance. */
let opus = null, suivant = null;
const preparer = () => {
  const d = new window["opus-decoder"].OpusDecoder({ channels: 1, streamCount: 1, coupledStreamCount: 0, channelMappingTable: [0] });
  suivant = d.ready.then(() => { opus?.free(); opus = d; });
};
preparer();

function paquetsOgg(o) {
  const vue = new DataView(o.buffer), paquets = [];
  let p = 0, bouts = [], fin = 0;
  while (p + 27 <= o.length) {
    if (vue.getUint32(p) !== 0x4f676753) throw new Error("ogg");
    fin = vue.getUint32(p + 6, true) + vue.getUint32(p + 10, true) * 2 ** 32;
    const n = o[p + 26];
    let d = p + 27 + n;
    for (let i = 0; i < n; i++) {
      const t = o[p + 27 + i];
      bouts.push(o.subarray(d, d + t)); d += t;
      if (t < 255) {
        const q = new Uint8Array(bouts.reduce((s, b) => s + b.length, 0));
        let k = 0; for (const b of bouts) { q.set(b, k); k += b.length; }
        paquets.push(q); bouts = [];
      }
    }
    p = d;
  }
  const debut = new DataView(paquets[0].buffer).getUint16(10, true);
  return { paquets: paquets.slice(2), debut, fin };
}
function wav(b64) {
  const { paquets, debut, fin } = paquetsOgg(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
  const x = opus.decodeFrames(paquets).channelData[0].subarray(debut, fin);
  preparer();
  const v = new DataView(new ArrayBuffer(44 + x.length * 2));
  const mot = (p, t) => { for (let i = 0; i < 4; i++) v.setUint8(p + i, t.charCodeAt(i)); };
  mot(0, "RIFF"); v.setUint32(4, 36 + x.length * 2, true); mot(8, "WAVE"); mot(12, "fmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 48000, true); v.setUint32(28, 96000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  mot(36, "data"); v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
  return new Blob([v], { type: "audio/wav" });
}
const OGG = "data:audio/ogg;base64,", srcNatif = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src");
let adresse = "";
Object.defineProperty(lecteur, "src", {
  get() { return srcNatif.get.call(this); },
  set(u) {
    const ancienne = adresse; adresse = "";
    if (opus && u.startsWith(OGG)) try { u = adresse = URL.createObjectURL(wav(u.slice(OGG.length))); } catch (e) { console.warn("son", e); }
    srcNatif.set.call(this, u);
    if (ancienne) URL.revokeObjectURL(ancienne);
  },
});

/* ---------- Hors connexion et mises à jour ---------- */
// Une nouvelle version s’affiche aussitôt si l’on est sur l’accueil, sinon à la prochaine ouverture.
if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener("controllerchange", () => { if (location.hash.length <= 2) location.reload(); }, { once: true });
navigator.serviceWorker?.register("sw.js").catch((e) => console.warn("hors connexion", e));
// Au tout premier lancement, les premières voix arrivent avant que sw.js soit actif : on lui fait garder celles qui manquent.
const voixEtat = document.getElementById("voix-etat");
async function garderVoix() {
  if (!navigator.serviceWorker || !window.PAQUETS?.length) return;
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise((ok) => navigator.serviceWorker.addEventListener("controllerchange", ok, { once: true }));
  const c = await caches.open("voix-ukrainien");
  const manquent = async () => { const la = (await c.keys()).map((k) => k.url); return PAQUETS.filter((m) => !la.some((u) => u.includes(`/paquets/${m}.js?`))); };
  let reste = await manquent();
  if (!reste.length) return;
  const suivi = setInterval(async () => { reste = await manquent(); afficher(); }, 1000);
  const afficher = () => {
    voixEtat.hidden = !reste.length || onglet() !== "lecons" || location.hash.length > 2;
    voixEtat.textContent = `Voix gardées pour écouter sans internet : ${PAQUETS.length - reste.length} sur ${PAQUETS.length} paquets. Laisse l’appli ouverte.`;
  };
  afficher();
  await paquetsPrets;
  for (const m of await manquent()) await fetch(`paquets/${m}.js`).then((r) => r.arrayBuffer()).catch(() => {});
  clearInterval(suivi); reste = await manquent(); afficher();
  if (reste.length) voixEtat.textContent = "Des voix manquent encore. Rouvre l’appli avec internet pour finir.";
}
garderVoix().catch((e) => console.warn("voix", e));
navigator.storage?.persist?.().catch(() => {});
// Sur iPhone l’appli reste ouverte en arrière-plan pendant des jours : on cherche aussi au retour.
let vuLe = Date.now();
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || Date.now() - vuLe < 6 * 3600000) return;
  vuLe = Date.now(); await chercher();
  if (!location.hash || location.hash === "#/") accueil();
});

/* ---------- Installation ---------- */
const installer = document.getElementById("installer");
const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const installee = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const montrerInstaller = () => { installer.hidden = !iPhone || installee || onglet() !== "lecons" || location.hash.length > 2; };
addEventListener("hashchange", montrerInstaller);
montrerInstaller();
