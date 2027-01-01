"use strict";
const DEPOT = "https://raw.githubusercontent.com/meuniertimeolouis/lecons-ukrainien/main/";
const ACCENT = /\u0301/g;
const JOUR = 86400000;
const DELAIS = [0, 1, 3, 7, 14, 30, 60]; // jours avant la prochaine révision, par boîte

/* ---------- Données ---------- */
const lire = (cle, defaut) => { try { return JSON.parse(localStorage.getItem(cle)) ?? defaut; } catch { return defaut; } };
const ecrire = (cle, v) => localStorage.setItem(cle, JSON.stringify(v));
let faites = lire("faites", {}), cartes = lire("cartes", {}), recues = lire("recues", {}), lettresSues = lire("lettres", {}), etatReseau = "";

const textes = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string");
const lignes = (v, n) => Array.isArray(v) && v.every((x) => textes(x) && x.length >= n);
const BLOCS = {
  texte: (b) => typeof b.x === "string", titre: (b) => typeof b.x === "string", attention: (b) => typeof b.x === "string",
  mots: (b) => lignes(b.l, 2), dialogue: (b) => lignes(b.l, 3), tableau: (b) => textes(b.tete) && lignes(b.l, 1), manuscrit: (b) => textes(b.l),
  culture: (b) => typeof b.titre === "string" && typeof b.x === "string", epeler: (b) => typeof b.mot === "string", lettres: (b) => textes(b.l),
  decoupe: (b) => lignes(b.l, 2) && typeof b.fr === "string" && typeof b.son === "string", transfo: (b) => lignes(b.l, 3), frise: (b) => lignes(b.l, 3),
  arbre: (b) => typeof b.q === "string" && lignes(b.l, 3),
};
const QUESTIONS = {
  choix: (q) => textes(q.r) && q.r.length > 1, saisie: (q) => textes(q.rep), ordre: (q) => textes(q.rep), manuscrit: (q) => typeof q.mot === "string",
  ecoute: (q) => textes(q.r) && q.r.length > 1 && typeof q.son === "string", dictee: (q) => textes(q.rep) && typeof q.son === "string",
  paires: (q) => textes(q.l) && q.l.length > 1,
};
function valide(l) {
  return !!l && /^[a-z0-9-]{1,60}$/.test(l.id) && typeof l.titre === "string" && typeof l.but === "string" && /^\d{4}-\d\d-\d\d$/.test(l.date) &&
    Number.isInteger(l.version) && Array.isArray(l.cours) && l.cours.every((b) => b && Object.hasOwn(BLOCS, b.t) && BLOCS[b.t](b)) &&
    Array.isArray(l.test) && l.test.length > 0 && l.test.every((q) => q && Object.hasOwn(QUESTIONS, q.t) && typeof q.q === "string" && QUESTIONS[q.t](q));
}
function lecons() {
  const m = new Map(LECONS.map((l) => [l.id, l]));
  for (const l of Object.values(recues)) if (!m.has(l.id) || l.version > m.get(l.id).version) m.set(l.id, l);
  return [...m.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
const auj = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const enClair = (d) => new Date(d + "T12:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: d.slice(0, 4) === auj().slice(0, 4) ? undefined : "numeric" });

async function chercher() {
  const prendre = async (f) => {
    const r = await fetch(DEPOT + f, { cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  };
  try {
    const index = await prendre("index.json");
    const connues = new Map(lecons().map((l) => [l.id, l.version]));
    let n = 0, ratees = 0;
    for (const { id, version } of index.lecons) {
      if (!/^[a-z0-9-]{1,60}$/.test(id) || (connues.get(id) ?? 0) >= version) continue;
      try {
        const l = await prendre(`lecons/${id}.json`);
        if (!valide(l) || l.id !== id) throw new Error("format");
        // Une leçon sans voix ne serait jamais complétée : si le fichier existe mais ne vient pas, on réessaiera la leçon.
        const sons = await prendre(`sons/${id}.json`).catch((e) => { if (e.message === "HTTP 404") return null; throw e; });
        if (sons && Object.values(sons).every((x) => typeof x === "string")) await garderSons(id, sons);
        recues[id] = l; n++; ecrire("recues", recues); // tout de suite : fermer l’appli en route ne perd rien
      } catch { ratees++; }
    }
    etatReseau = ratees ? `${ratees} leçon${ratees > 1 ? "s n’ont" : " n’a"} pas pu être téléchargée${ratees > 1 ? "s" : ""}. Réessaie plus tard.`
      : n ? `${n} leçon${n > 1 ? "s" : ""} téléchargée${n > 1 ? "s" : ""}.` : "Tu as toutes les leçons publiées.";
    return n;
  } catch {
    etatReseau = navigator.onLine ? "Les nouvelles leçons sont injoignables pour l’instant. Les tiennes restent utilisables." : "Pas d’internet. Tes leçons restent utilisables.";
    return 0;
  }
}

/* ---------- Sons reçus avec les nouvelles leçons ---------- */
const base = new Promise((ok) => {
  try {
    const d = indexedDB.open("sons", 1);
    d.onupgradeneeded = () => d.result.createObjectStore("paquets");
    d.onsuccess = () => ok(d.result);
    d.onerror = () => ok(null);
  } catch { ok(null); }
});
const parTexte = new Map(); // « привіт » → clé, pour retrouver un son sans l’accent écrit
function ajouterSons(sons) {
  Object.assign(SONS, sons);
  for (const c of Object.keys(sons)) { const n = normal(c.slice(2)); if (!parTexte.has(n)) parTexte.set(n, c); }
}
async function garderSons(id, sons) {
  ajouterSons(sons);
  const b = await base;
  if (b) await new Promise((ok) => { const t = b.transaction("paquets", "readwrite"); t.objectStore("paquets").put(sons, id); t.oncomplete = t.onerror = t.onabort = ok; });
}
// Une leçon livrée avec l’appli dans la même version, ou une plus récente, garde ses propres sons.
const paquetsPrets = (async () => {
  for (const m of window.PAQUETS ?? []) await new Promise((ok) => {
    const s = document.createElement("script");
    s.src = `paquets/${m}.js`; s.onload = s.onerror = ok;
    document.head.append(s);
  });
})();
const sonsPrets = Promise.all([base, paquetsPrets]).then(([b]) => b && new Promise((ok) => {
  const q = b.transaction("paquets").objectStore("paquets").openCursor();
  q.onsuccess = () => {
    const c = q.result;
    if (!c) return ok();
    const livree = LECONS.find((l) => l.id === c.key);
    if (!livree || (recues[c.key]?.version ?? 0) > livree.version) ajouterSons(c.value);
    c.continue();
  };
  q.onerror = ok;
}));

/* ---------- Synchro PC / téléphone ---------- */
const PC = window.__TAURI__?.core;
let etatLien = "", essai = 0;
const etat = () => JSON.stringify({ faites, cartes, lettres: lettresSues });
const nombre = (x) => Number.isFinite(x) && x >= 0;
function fusionner(json) {
  const autre = JSON.parse(json);
  for (const [id, f] of Object.entries(autre.faites ?? {})) {
    if (!nombre(f?.score) || !nombre(f.total) || typeof f.le !== "string") continue;
    const m = faites[id];
    if (!m || (f.total === m.total ? f.score > m.score : f.le > m.le)) faites[id] = { score: f.score, total: f.total, le: f.le };
  }
  for (const [mot, c] of Object.entries(autre.cartes ?? {})) {
    if (typeof c?.f !== "string" || !nombre(c.le) || !DELAIS[c.boite] && c.boite !== 0) continue;
    const m = cartes[mot], vu = nombre(c.vu) ? c.vu : 0;
    if (!m) cartes[mot] = { f: c.f, boite: c.boite, le: c.le, vu };
    else if (vu > (m.vu ?? 0)) Object.assign(m, { boite: c.boite, le: c.le, vu }); // même objet : une révision en cours le garde
  }
  for (const [l, c] of Object.entries(autre.lettres ?? {})) {
    if (nombre(c?.juste) && nombre(c.faux) && nombre(c.vu) && c.vu > (lettresSues[l]?.vu ?? 0)) lettresSues[l] = { juste: c.juste, faux: c.faux, vu: c.vu };
  }
  ecrire("faites", faites); ecrire("cartes", cartes); ecrire("lettres", lettresSues);
  window.Lien?.poser(etat());
  etatLien = "Synchronisé à " + new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) + ".";
  compter();
  if (!location.hash || location.hash === "#/") accueil();
  const e = document.getElementById("lien"); if (e) e.textContent = etatLien;
}
window.recevoir = fusionner; // appelé par l’appli Android quand le PC se manifeste
async function synchroniser() {
  const code = lire("code", "");
  if (!PC || !code) return;
  const n = ++essai;
  try { const r = await PC.invoke("synchroniser", { code, etat: etat() }); if (n === essai) fusionner(r); }
  catch (e) {
    if (n !== essai) return;
    etatLien = e === "absent" ? "Téléphone introuvable. Ouvre l’appli dessus, sur le même Wi-Fi." : e === "code" ? "Le téléphone a refusé ce code. Vérifie-le." : "L’échange a échoué. Nouvel essai dans 30 secondes.";
    const p = document.getElementById("lien"); if (p) p.textContent = etatLien;
  }
}
function garder() {
  ecrire("faites", faites); ecrire("cartes", cartes); ecrire("lettres", lettresSues);
  window.Lien?.poser(etat()); synchroniser();
}

/* ---------- Outils d’affichage ---------- */
// La police place mal l’accent sur le і cyrillique : on affiche le í latin, identique à l’œil.
// Sur ї elle le mêle aux deux points : le style « ac » le pose au-dessus.
// Les espaces insécables évitent un « ? » ou un « » » seul en début de ligne.
const joli = (x) => x.replace(/і\u0301/g, "í").replace(/І\u0301/g, "Í").replace(/ ([?!:;»])/g, "\u00a0$1").replace(/« /g, "«\u00a0")
  .split(/([їЇ])\u0301/).map((p, i) => (i % 2 ? h("span", { class: p === "Ї" ? "ac haut" : "ac" }, p) : p));
function h(balise, attrs = {}, ...enfants) {
  const e = document.createElement(balise);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === "function") e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...enfants.flat(2).filter((x) => x != null && x !== false).flatMap((x) => (typeof x === "string" ? joli(x) : x)));
  return e;
}
const uk = (x, c = "uk") => h("span", { lang: "uk", class: c }, x);
const vue = document.getElementById("vue");
function montrer(...e) { vue.replaceChildren(...e.flat(2).filter(Boolean)); }
const melanger = (t) => { t = [...t]; for (let i = t.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [t[i], t[j]] = [t[j], t[i]]; } return t; };

/* ---------- Dessins : icônes et point de croix ---------- */
const svg = (vb, dedans, classe) => { const s = h("span", { class: classe, "aria-hidden": "true" }); s.innerHTML = `<svg viewBox="${vb}">${dedans}</svg>`; return s; };
const TRAITS = {
  son: "M4 9.500v5h3.500L12.500 19V5L7.500 9.500zM16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11", juste: "M5 12.500l4.500 4.500L19 7.500", faux: "M6.500 6.500l11 11m0-11l-11 11",
  retour: "M14.500 5.500L8 12l6.500 6.500", ouvrir: "M6 9.500l6 6 6-6", lire: "M8 5.500v13l10.500-6.500z",
};
const icone = (nom) => svg("0 0 24 24", `<path d="${TRAITS[nom]}"/>`, "icone i-" + nom);
// fil(x, y) donne la couleur du point (0 : aucun, 1 : rouge, 2 : encre), brode(x, y) dit s’il est déjà brodé.
function points(l, H, fil, brode) {
  const d = {};
  for (let y = 0; y < H; y++) for (let x = 0; x < l; x++) {
    const f = fil(x, y);
    if (f) { const c = brode(x, y) ? "fil" + f : "vide"; d[c] = (d[c] ?? "") + `M${x + 0.16} ${y + 0.16}l.68.68m0-.68l-.68.68`; }
  }
  return Object.entries(d).map(([c, t]) => `<path class="${c}" d="${t}"/>`).join("");
}
// Le motif de la bande, répété tous les 16 points : une étoile à huit branches, un losange entre deux étoiles, deux lisières.
function motif(x, y) {
  const a = Math.max(Math.abs(x), Math.abs(y)), b = Math.min(Math.abs(x), Math.abs(y)), d = 8 - Math.abs(x) + Math.abs(y);
  if (Math.abs(y) === 7) return x % 2 ? 0 : 1;
  if (!a) return 2;
  if (b && b < a && a < 7 && (a < 4 || (b >= a - 3 && b < 4))) return a < 4 ? 2 : 1;
  return d === 0 || d === 2 ? 2 : Math.abs(x) === 8 && Math.abs(y) === 5 ? 1 : 0;
}
// La bande d’un niveau : une colonne de points par leçon, brodée quand la leçon est acquise.
// La toile fait au moins 96 points de large : un niveau encore court garde la même hauteur et le même point que les autres.
function bande(l) {
  const c = (l.length - 1) / 2, faits = l.map((x) => acquise(x.id));
  return svg(`0 0 ${Math.max(l.length, 96)} 15`, points(l.length, 15, (x, y) => motif(((Math.round(x - c) % 16) + 24) % 16 - 8, y - 7), (x) => faits[x]), "bande");
}
// L’étoile à huit branches du résultat : brodée depuis le centre, à proportion du score.
function etoile(part) {
  const fil = (x, y) => { const a = Math.max(Math.abs(x), Math.abs(y)), b = Math.min(Math.abs(x), Math.abs(y)); return !a ? 2 : b && b < a && (a < 5 || (b >= a - 4 && b < 5)) ? (a < 4 ? 2 : 1) : 0; };
  let d = "";
  for (let r = 0; r < 9; r++) d += `<g style="--r:${r}">${points(17, 17, (x, y) => (Math.max(Math.abs(x - 8), Math.abs(y - 8)) === r ? fil(x - 8, y - 8) : 0), () => r <= 8 * part)}</g>`;
  return svg("0 0 17 17", d, "etoile");
}
// Une croix par question : juste, ratée, reprise, ou pas encore faite.
const couture = (etats) => h("div", { class: "couture", "aria-hidden": "true" }, etats.map((e) => svg("0 0 1 1", '<path d="M.16.16l.68.68m0-.68l-.68.68"/>', e || "vide")));

/* ---------- Voix : enregistrements de l’appli, sinon voix du système ---------- */
const voixUk = () => window.speechSynthesis?.getVoices().find((v) => /^uk/i.test(v.lang));
const aVoix = () => (window.Voix ? window.Voix.disponible() : !!voixUk());
const net = (x) => x.replace(/\*\*/g, "").trim();
const cleSon = (x, v = "f") => { x = net(x); return SONS[v + "|" + x] ? v + "|" + x : SONS["f|" + x] ? "f|" + x : parTexte.get(normal(x)); };
const lecteur = new Audio();
let dernier = "", lent = false, fini = null;
function dire(x, v) {
  const c = cleSon(x, v);
  return new Promise((ok) => {
    fini?.(); fini = ok;
    lent = dernier === (c ?? x) && !lent; dernier = c ?? x; // un deuxième appui ralentit
    if (c) {
      lecteur.src = "data:audio/ogg;base64," + SONS[c];
      lecteur.playbackRate = lent ? 0.65 : 1;
      lecteur.onended = lecteur.onerror = () => ok();
      lecteur.play().catch(() => ok());
      return;
    }
    x = net(x).replace(ACCENT, "");
    if (window.Voix) { window.Voix.dire(x); return ok(); }
    const u = new SpeechSynthesisUtterance(x);
    u.voice = voixUk(); u.lang = "uk-UA"; u.rate = lent ? 0.6 : 0.85;
    speechSynthesis.cancel(); speechSynthesis.speak(u); ok();
  });
}
const audible = (x, v) => !!cleSon(x, v) || aVoix();
// Une lettre seule est brève : on la dit, puis on la redit dans un mot. Tout autre son interrompt la suite.
async function enoncer(a) {
  dernier = ""; await dire(a.nom);
  if (lecteur.ended) { dernier = ""; dire(a.mot); }
}
const taire = () => { lecteur.pause(); fini?.(); };
const ecouter = (x, v, texte = "") => audible(x, v) && h("button", { class: texte ? "voix" : "voix seule", type: "button", "aria-label": "Écouter " + net(x).replace(ACCENT, ""), onclick: () => dire(x, v) }, icone("son"), texte);

/* ---------- Texte enrichi ---------- */
const riche = (x) => x.split("**").map((p, i) => (i % 2 ? h("b", { class: "fin" }, p) : p));
// Une cellule ukrainienne enregistrée devient un bouton : la toucher la prononce.
function dit(x, c = "") {
  const seul = net(x).split(",")[0];
  return cleSon(seul) ? h("button", { type: "button", class: "dit " + c, lang: "uk", onclick: () => dire(seul) }, riche(x)) : h("span", { class: c }, riche(x));
}
const cursif = (x) => uk(net(x).replace(ACCENT, ""), "cursif");

/* ---------- Leçons ---------- */
// Une leçon est acquise à partir de 90 % de bonnes réponses du premier coup.
const acquise = (id) => !!faites[id] && faites[id].score >= 0.9 * faites[id].total;
const aFaire = () => { const j = auj(); return lecons().find((l) => l.date <= j && !acquise(l.id)); };
function modules(toutes) {
  const m = new Map();
  for (const l of toutes) { const nom = typeof l.module === "string" ? l.module : ""; if (!m.has(nom)) m.set(nom, []); m.get(nom).push(l); }
  return [...m];
}
// Dernier module de chaque niveau du parcours.
const NIVEAUX = [["A1", 13], ["A2", 28], ["B1", 55]];
const niveau = (nom) => (NIVEAUX.find(([, fin]) => parseInt(nom, 10) <= fin) ?? [""])[0];
// Ce que l’élève a déroulé ou replié reste ainsi quand il revient d’une leçon.
const deroule = new Map();
function depliant(classe, nom, titre, l, ouvert, dessin, contenu) {
  const n = l.filter((x) => acquise(x.id)).length;
  return h("details", { class: classe, open: deroule.get(nom) ?? ouvert },
    h("summary", { onclick: (e) => deroule.set(nom, !e.currentTarget.parentNode.open) }, titre, h("small", {}, n === l.length ? "Acquis" : `${n} sur ${l.length}`), icone("ouvrir"), dessin), contenu);
}
function titreModule(nom) {
  const [, n, reste] = nom.match(/^(\d+)\. (.*)$/) ?? [null, "", nom];
  return h("strong", {}, n && h("span", { class: "chiffre" }, n), n && " ", h("span", {}, reste));
}
function parcours(toutes, suivante) {
  const groupes = new Map();
  for (const m of modules(toutes)) { const v = niveau(m[0]); if (!groupes.has(v)) groupes.set(v, []); groupes.get(v).push(m); }
  return [...groupes].map(([v, ms]) => {
    const dedans = ms.map(([nom, l]) => nom ? depliant("module", nom, titreModule(nom), l, l.includes(suivante), null, liste(l, toutes)) : liste(l, toutes));
    if (!v) return dedans;
    const [a, b] = [ms[0], ms.at(-1)].map(([nom]) => parseInt(nom, 10));
    const l = ms.flatMap(([, l]) => l);
    return depliant("niveau", "Niveau " + v, h("strong", {}, "Niveau " + v, h("span", {}, a === b ? `Module ${a}` : `Modules ${a} à ${b}`)), l, false, bande(l), dedans);
  });
}
function liste(l, toutes) {
  const j = auj();
  return h("ol", { class: "liste" }, l.map((x) => {
    const f = faites[x.id], ok = acquise(x.id), avenir = x.date > j;
    return h("li", {}, h("a", { href: "#/lecon/" + x.id, class: ok ? "faite" : f ? "reprendre" : avenir ? "avenir" : "" },
      h("span", { class: "num" }, ok ? icone("juste") : f ? icone("faux") : String(toutes.indexOf(x) + 1)),
      h("span", {}, h("strong", {}, x.titre), h("small", {}, f ? `${ok ? "Acquise" : "À reprendre"} : ${f.score} sur ${f.total}` : avenir ? "Prévue le " + enClair(x.date) : x.but))));
  }));
}
// Le mot affiché en grand : le premier mot court et enregistré de la leçon.
function motDe(l) {
  const m = l.cours.filter((b) => b.t === "mots").flatMap((b) => b.l).filter(([u]) => net(u).replace(ACCENT, "").length < 15);
  return m.find(([u]) => cleSon(u)) ?? m[0];
}
let ecrit = false; // le mot ne s’écrit sous les yeux qu’à l’ouverture de l’appli
function une(l, toutes) {
  if (!l) return h("header", { class: "une" }, h("div", {}, h("h1", {}, "Tu es à jour"), h("p", { class: "doux" }, "Passe aux révisions en attendant la prochaine leçon."), h("div", { class: "rang" }, h("a", { class: "bouton principal", href: "#/revisions" }, "Réviser"))));
  const m = motDe(l), anime = !ecrit; ecrit = true;
  return h("header", { class: "une" },
    h("div", { class: "une-texte" }, h("p", { class: "doux" }, `À faire maintenant : leçon ${toutes.indexOf(l) + 1}`), h("h1", {}, l.titre), h("p", {}, l.but),
      h("a", { class: "bouton principal", href: "#/lecon/" + l.id }, faites[l.id] ? "Reprendre la leçon" : "Commencer la leçon")),
    m && h("div", { class: "cahier" }, h("span", { class: anime ? "plume" : "" }, cursif(m[0])),
      h("div", { class: "legende" }, ecouter(m[0]), h("span", {}, uk(m[0]), h("span", { class: "doux" }, m[1])))));
}
function accueil() {
  const toutes = lecons(), suivante = aFaire(), n = dues().length;
  montrer(une(suivante, toutes),
    n > 0 && h("div", { class: "rappel" }, h("p", {}, n > 1 ? `${n} mots à revoir aujourd’hui` : "1 mot à revoir aujourd’hui"), h("a", { class: "bouton", href: "#/revisions" }, "Réviser")),
    h("h2", { class: "titre-parcours" }, "Ton parcours"),
    h("p", { class: "doux" }, "Chaque leçon acquise brode une colonne de la bande."),
    parcours(toutes, suivante),
    h("div", { class: "rang reseau" }, h("button", { onclick: async (e) => { e.target.disabled = true; e.target.textContent = "Recherche…"; await chercher(); if (onglet() === "lecons" && !location.hash.includes("/lecon/")) accueil(); } }, "Chercher de nouvelles leçons"),
      h("p", { class: "doux", role: "status" }, etatReseau)));
}

const RENDU = {
  titre: (b) => h("h2", {}, b.x),
  texte: (b) => h("p", {}, b.x),
  attention: (b) => h("div", { class: "attention" }, h("strong", {}, "Attention"), h("p", {}, b.x)),
  culture: (b) => h("aside", { class: "culture" }, h("strong", {}, b.titre), h("p", {}, b.x)),
  mots: (b) => h("div", { class: "mots" }, b.l.map(([u, f]) => h("div", { class: "mot" }, ecouter(u) || h("span"), h("div", {}, uk(u), h("span", { class: "fr" }, f)), cursif(u)))),
  dialogue: (b) => {
    const v4 = b.l[0].length > 3, r = b.l.map((x) => (v4 ? x : [x[0], "f", x[1], x[2]]));
    const voix = [...new Set(r.map((x) => x[0]))], duo = voix.length === 2; // à deux, chacun son côté
    const rangs = r.map(([q, v, u, f], i) => h("div", { class: "rep" + (duo && q === voix[1] ? " droite" : "") }, r[i - 1]?.[0] !== q && h("b", {}, q), h("div", { class: "bulle" }, h("div", {}, uk(u), h("span", { class: "fr" }, f)), ecouter(u, v))));
    const tout = h("button", { type: "button", onclick: async () => {
      tout.disabled = true;
      for (const [i, [, v, u]] of r.entries()) {
        if (!tout.isConnected) break;
        dernier = ""; rangs[i].classList.add("actif"); await dire(u, v); rangs[i].classList.remove("actif");
      }
      tout.disabled = false;
    } }, icone("son"), "Écouter tout le dialogue");
    return [h("div", { class: "dialogue" }, rangs), r.every(([, v, u]) => cleSon(u, v)) && h("div", { class: "rang" }, tout)];
  },
  tableau: (b) => h("div", { class: "defile" }, h("table", {}, h("thead", {}, h("tr", {}, b.tete.map((x) => h("th", {}, x)))), h("tbody", {}, b.l.map((r) => h("tr", {}, r.map((x) => h("td", {}, dit(x)))))))),
  manuscrit: (b) => h("div", { class: "mots" }, b.l.map((x) => h("div", { class: "cur" }, h("div", { class: "ligne" }, cursif(x)), h("div", { class: "legende" }, ecouter(x), uk(x))))),
  epeler: (b) => h("div", { class: "epeler" }, [...b.mot].map((c) => {
    const a = lettre(c);
    return h("button", { type: "button", onclick: () => dire(a.mot) }, uk(c, "imp"), uk(c, "cursif"), h("span", { class: "api" }, a.api === "ʲ" ? "muet" : "[" + a.api + "]"), h("small", {}, a.comme), h("small", { lang: "uk" }, a.mot));
  })),
  lettres: (b) => h("div", { class: "fiches" }, b.l.map((c) => fiche(lettre(c)))),
  decoupe: (b) => h("div", { class: "decoupe" }, h("div", { class: "pieces" }, b.l.map(([u, f, role]) => h("div", {}, uk(u), h("span", {}, f), role && h("small", {}, role)))), h("div", { class: "sens" }, h("span", {}, "« " + b.fr.replace(/ ([!?])$/, "\u00a0$1") + " »"), ecouter(b.son))),
  transfo: (b) => h("ul", { class: "transfo" }, b.l.map(([x, y, n]) => h("li", {}, dit(x), h("span", { class: "fleche", "aria-label": "devient" }, "→"), dit(y), h("small", {}, n)))),
  frise: (b) => h("ol", { class: "frise" }, b.l.map(([q, u, f]) => h("li", {}, h("small", {}, q), dit(u, "uk"), h("span", { class: "doux" }, f)))),
  arbre: (b) => h("div", { class: "arbre" }, h("div", { class: "racine" }, b.q), h("ul", {}, b.l.map(([c, u, n]) => h("li", {}, h("span", {}, c), dit(u, "uk"), h("small", {}, n))))),
};
const lettre = (c) => ALPHABET.find((a) => a.min === c.toLowerCase()) ?? { min: c, maj: c, api: "", comme: "", mot: "", sens: "", conseil: "", nom: "" };
const fiche = (a) => h("div", { class: "fiche" },
  h("div", { class: "face" }, uk(a.maj + " " + a.min, "imp"), uk(a.maj + " " + a.min, "cursif")),
  h("div", {}, h("p", {}, h("strong", {}, a.comme), " ", h("span", { class: "api" }, a.api === "ʲ" ? "" : "[" + a.api + "]")), h("p", { class: "doux" }, a.conseil),
    h("div", { class: "exemple" }, uk(a.mot), cursif(a.mot), h("span", { class: "doux" }, a.sens), ecouter(a.mot))));

/* ---------- Vidéos à regarder, avec compte rendu ---------- */
async function copier(zone, texte) {
  try { await navigator.clipboard.writeText(texte); return true; } catch { /* refusé hors page sûre : ancienne méthode */ }
  const avant = zone.value; zone.value = texte; zone.select();
  const ok = document.execCommand("copy"); zone.value = avant; return ok;
}
// « De 2:10 à 4:29 » ou « À partir de 1:25 » : la vidéo démarre au bon moment.
function depart(texte) {
  const [, m, s] = texte.match(/(?:[Dd]e|À partir de) (\d+):(\d\d)/) ?? [null, 0, 0];
  return m * 60 + +s;
}
// Le lecteur ne se charge qu’au clic. YouTube exige de connaître la page qui l’intègre : dans l’appli Android,
// ouverte depuis un fichier, il passe par video.html, une petite page servie par l’appli elle-même (Accueil.java).
function ecran(x) {
  const boite = h("div", { class: "ecran" }), t = depart(x.regarder), info = h("span", { role: "status" });
  boite.append(h("button", { type: "button", "aria-label": "Lire la vidéo « " + x.titre + " »", onclick: () => {
    if (!navigator.onLine) { info.textContent = "Connecte-toi à internet pour lire la vidéo."; return; }
    taire();
    const suite = `${x.id}?autoplay=1&playsinline=1&rel=0&hl=fr&start=${t}`;
    boite.replaceChildren(h("iframe", { src: (location.protocol === "file:" ? "https://fr.lecons.ukrainien/video.html#" : "https://www.youtube-nocookie.com/embed/") + suite,
      title: x.titre, allow: "autoplay; encrypted-media; fullscreen; picture-in-picture", allowfullscreen: true, referrerpolicy: "strict-origin-when-cross-origin" }));
  } }, icone("lire"), h("span", {}, "Lire la vidéo", t > 0 && ` à partir de ${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`), info));
  return boite;
}
function videos(l) {
  const v = (Array.isArray(l.videos) ? l.videos : []).filter((x) => /^[\w-]{11}$/.test(x?.id) && typeof x.titre === "string" && typeof x.regarder === "string" && textes(x.compte_rendu));
  return v.length > 0 && h("section", {}, h("h2", {}, v.length > 1 ? "Vidéos à regarder" : "Vidéo à regarder"), v.map((x) => {
    const url = "https://www.youtube.com/watch?v=" + x.id, etat = h("span", { class: "doux", role: "status" });
    const zone = h("textarea", { rows: 6, "aria-label": "Ton compte rendu", placeholder: "Tes réponses, en français", oninput: () => ecrire("cr-" + x.id, zone.value) });
    zone.value = lire("cr-" + x.id, "");
    return h("div", { class: "video" }, h("strong", {}, x.titre), h("p", { class: "doux" }, [x.chaine, x.duree, x.langue && "en " + x.langue, "internet nécessaire"].filter(Boolean).join(", ")), h("p", {}, x.regarder), ecran(x),
      h("p", { class: "secours" }, "Si elle ne démarre pas, ", h("a", { href: url, target: "_blank", rel: "noopener", onclick: (e) => { if (PC) { e.preventDefault(); PC.invoke("ouvrir_video", { id: x.id }); } } }, "ouvre-la sur YouTube"), "."),
      h("p", {}, h("strong", {}, "Ton compte rendu"), " Réponds sans revenir en arrière, puis envoie-le à Claude pour correction."),
      h("ol", {}, x.compte_rendu.map((q) => h("li", {}, q))), zone,
      h("div", { class: "rang" }, h("button", { type: "button", onclick: async () => {
        const ok = await copier(zone, `Compte rendu de la vidéo « ${x.titre} » (${url})\n` + x.compte_rendu.map((q, i) => `${i + 1}. ${q}`).join("\n") + `\n\nMes réponses :\n${zone.value}`);
        etat.textContent = ok ? "Copié. Colle-le dans la conversation." : "La copie a échoué. Sélectionne ton texte et copie-le à la main.";
      } }, "Copier le compte rendu"), etat));
  }));
}

function lecon(id) {
  const l = lecons().find((x) => x.id === id);
  if (!l) return accueil();
  const freres = lecons().filter((x) => x.module === l.module);
  const corps = h("article", {},
    h("a", { class: "retour", href: "#/" }, icone("retour"), "Toutes les leçons"),
    h("header", { class: "tete" }, h("p", { class: "doux" }, l.module && `Module ${l.module.replace(/^(\d+)\. /, "$1, ")}, leçon ${freres.indexOf(l) + 1} sur ${freres.length}`), h("h1", {}, l.titre), h("p", { class: "but" }, l.but),
      l.date > auj() && h("p", { class: "doux" }, `Cette leçon est prévue le ${enClair(l.date)}. Rien ne t’empêche de la commencer.`)),
    l.cours.map((b) => RENDU[b.t](b)),
    videos(l),
    h("div", { class: "epreuve" }, h("p", {}, "La leçon est acquise à partir de 90 % de bonnes réponses du premier coup."), h("a", { class: "bouton principal", href: "#/test/" + id }, `Passer le test (${l.test.length} questions)`)));
  const titres = [...corps.querySelectorAll("h2")];
  montrer(h("div", { class: "lecon" }, corps, titres.length > 1 && h("aside", { class: "sommaire", "aria-label": "Dans cette leçon" }, titres.map((t) => h("button", { type: "button", onclick: () => t.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" }) }, t.textContent)))));
}

/* ---------- Tests ---------- */
// Deux colonnes à relier : l’imprimé à gauche, le manuscrit à droite.
function paires(zone, l, terminer) {
  let choisi = null, reste = l.length, erreurs = 0;
  const cote = (mots, main) => melanger(mots).map((m) => {
    const b = h("button", { type: "button", "data-m": m, onclick: () => {
      if (!choisi || choisi.main === main) { choisi?.b.classList.remove("pris"); choisi = { b, m, main }; b.classList.add("pris"); return; }
      const a = choisi; choisi = null; a.b.classList.remove("pris");
      if (a.m === m) {
        for (const x of [a.b, b]) { x.disabled = true; x.classList.add("bon"); }
        dernier = ""; if (cleSon(m)) dire(m);
        if (!--reste) terminer(erreurs === 0);
      } else {
        erreurs++;
        for (const x of [a.b, b]) { x.classList.add("mauvais"); setTimeout(() => x.classList.remove("mauvais"), 600); }
      }
    } }, main ? cursif(m) : uk(m));
    return b;
  });
  zone.className = "paires";
  zone.append(h("div", {}, cote(l, false)), h("div", {}, cote(l, true)));
}

const normal = (x) => x.toLowerCase().replace(ACCENT, "").replace(/[ʼ’‘`´]/g, "'").replace(/[^\p{L}\p{N}' ]/gu, " ").replace(/\s+/g, " ").trim();

const TOUCHES = ["йцукенгшщзхї", "фівапролджєґ", "ячсмитьбю’"];
function clavier(champ) {
  const inserer = (c) => { const [a, b] = [champ.selectionStart, champ.selectionEnd]; champ.setRangeText(c, a, b, "end"); };
  const touche = (c, texte, action, cl) => h("button", { type: "button", class: cl, "aria-label": texte === "⌫" ? "Effacer" : texte, onmousedown: (e) => e.preventDefault(), onclick: action ?? (() => inserer(c)) }, texte);
  return h("div", { class: "clavier", lang: "uk" }, TOUCHES.map((r, i) => h("div", {}, [...r].map((c) => touche(c, c)),
    i === 2 && touche("", "⌫", () => { const a = champ.selectionStart, b = champ.selectionEnd; champ.setRangeText("", a === b ? Math.max(0, a - 1) : a, b, "end"); }))),
    h("div", {}, touche(" ", "Espace", null, "large")));
}

function test(id) {
  const l = lecons().find((x) => x.id === id);
  if (!l) return accueil();
  // Une question ratée repasse à la fin, jusqu’à la bonne réponse. Seul le premier essai compte dans le score.
  const file = l.test.map((q) => ({ q })), n = l.test.length;
  let i = 0, score = 0;
  const erreurs = [], etats = l.test.map(() => "");

  const suite = () => {
    if (i === n) noter();
    if (i < file.length) question(file[i]); else bilan();
  };
  function question({ q, reprise }) {
    const zone = h("div"), verdict = h("div", { "aria-live": "polite" }), rail = couture(etats);
    let fini = false;
    const conclure = (juste, attendu) => {
      if (fini) return;
      fini = true;
      if (!juste) file.push({ q, reprise: true });
      const k = l.test.indexOf(q); etats[k] = !juste ? "rate" : reprise ? "repris" : "reussi"; rail.replaceWith(couture(etats));
      if (!reprise) { if (juste) score++; else erreurs.push({ q, attendu }); }
      const b = h("button", { class: "principal", onclick: () => { i++; suite(); } }, i + 1 === n && file.length > n ? "Reprendre les questions ratées" : i + 1 < file.length ? "Question suivante" : "Voir le résultat");
      verdict.replaceChildren(
        h("div", { class: "verdict " + (juste ? "juste" : "faux") }, icone(juste ? "juste" : "faux"), h("strong", {}, juste ? "Juste" : "Faux"),
          !juste && h("p", {}, "Réponse attendue : ", h("strong", {}, attendu)), q.fr && h("p", {}, "Sens : " + q.fr + "."), q.e && h("p", {}, q.e),
          ["choix", "saisie", "manuscrit", "ordre"].includes(q.t) && cleSon(attendu) && h("p", {}, ecouter(attendu, "f", "Écouter la réponse"))), b);
      b.focus({ preventScroll: true }); b.scrollIntoView({ block: "nearest" });
    };

    const rejouer = q.son && h("button", { type: "button", class: "grand-son", onclick: () => dire(q.son) }, icone("son"), "Réécouter");
    if (q.son) { zone.append(rejouer); dernier = ""; dire(q.son); }
    if (q.t === "paires") paires(zone, q.l, (ok) => conclure(ok, q.l.join(", ")));
    else if (q.t === "choix" || q.t === "ecoute") {
      zone.className = "choix";
      zone.append(...melanger(q.r).map((r) => h("button", { "data-r": r, onclick: (e) => {
        if (fini) return;
        for (const b of zone.querySelectorAll("[data-r]")) { b.disabled = true; if (b.dataset.r === q.r[0]) b.classList.add("bon"); }
        if (r !== q.r[0]) e.currentTarget.classList.add("mauvais");
        conclure(r === q.r[0], q.r[0]);
      } }, q.cursif ? cursif(r) : r)));
    } else if (q.t === "ordre") {
      const depot = h("div", { class: "depot", "aria-label": "Ta phrase" }), reserve = h("div", { class: "rang" });
      const solution = q.rep[0].split(" ");
      let ordre = melanger(solution);
      for (let k = 0; k < 9 && ordre.join(" ") === q.rep[0]; k++) ordre = melanger(solution);
      const v = h("button", { class: "principal", disabled: true, onclick: () => {
        const dit = normal([...depot.children].map((b) => b.textContent).join(" "));
        for (const b of [...depot.children]) b.disabled = true;
        v.remove(); conclure(q.rep.some((r) => normal(r) === dit), q.rep[0]);
      } }, "Vérifier");
      for (const m of ordre) reserve.append(h("button", { lang: "uk", onclick: (e) => {
        const b = e.currentTarget; (b.parentNode === reserve ? depot : reserve).append(b); v.disabled = reserve.children.length > 0;
      } }, m.toLowerCase()));
      zone.append(depot, reserve, v);
    } else {
      const reps = q.t === "manuscrit" ? [q.mot] : q.rep;
      const champ = h("input", { type: "text", lang: "uk", autocomplete: "off", autocapitalize: "off", spellcheck: "false", "aria-label": "Ta réponse en ukrainien" });
      const aide = h("p", { class: "doux", role: "status" });
      const cl = clavier(champ), v = h("button", { class: "principal", type: "submit" }, "Vérifier");
      const f = h("form", { onsubmit: (e) => {
        e.preventDefault();
        const dit = normal(champ.value);
        if (!dit) { aide.textContent = "Écris ta réponse avant de vérifier."; return; }
        if (/\p{Script=Latin}/u.test(dit)) { aide.textContent = "Ta réponse contient des lettres latines. Utilise le clavier ukrainien ci-dessous."; return; }
        champ.disabled = true; cl.remove(); v.remove(); aide.remove();
        conclure(reps.some((r) => normal(r) === dit), reps[0]);
      } }, champ, aide, cl, v);
      if (q.t === "manuscrit") zone.append(h("div", { class: "ligne modele" }, uk(q.mot, "cursif")));
      zone.append(f);
    }
    montrer(h("div", { class: "epreuve-tete" }, h("a", { class: "retour", href: "#/lecon/" + id }, icone("retour"), "Revenir au cours"),
      h("div", { class: "doux" }, reprise ? `À reprendre : encore ${file.length - i}` : `Question ${i + 1} sur ${n}`)), rail,
      h("div", { class: "question" }, q.q), zone, verdict);
    scrollTo(0, 0);
    if (matchMedia("(pointer:fine)").matches) zone.querySelector("input")?.focus();
  }

  function noter() {
    const avant = faites[id];
    if (!avant || score > avant.score || avant.total !== n) faites[id] = { score, total: n, le: auj() };
    for (const b of l.cours) if (b.t === "mots") for (const [u, f] of b.l) cartes[u] ??= { f, boite: 0, le: 0, vu: 0 };
    garder(); compter();
  }
  function bilan() {
    dernier = "";
    const ok = score >= 0.9 * n, apres = aFaire();
    montrer(h("div", { class: "resultat" }, etoile(score / n), h("div", {}, h("h1", {}, `${score} sur ${n}`), h("p", {}, h("strong", {}, ok ? "Leçon acquise. " : "Leçon à reprendre. "), ok ? (erreurs.length ? "Relis le point manqué." : "Aucune erreur.") : "Il faut 90 % de bonnes réponses du premier coup. Relis ces points, puis refais le test."))),
      erreurs.map(({ q, attendu }) => h("div", { class: "verdict faux" }, icone("faux"), h("div", {}, q.q), h("strong", {}, attendu), q.e && h("p", {}, q.e))),
      h("p", { class: "doux" }, "Les mots de la leçon sont dans tes révisions."),
      h("div", { class: "rang" }, ok && apres && h("a", { class: "bouton principal", href: "#/lecon/" + apres.id }, "Leçon suivante"),
        h("button", { class: ok ? "" : "principal", onclick: () => test(id) }, "Refaire le test"), h("a", { class: "bouton", href: "#/lecon/" + id }, "Relire le cours"), h("a", { class: "bouton", href: "#/" }, "Revenir aux leçons")));
    scrollTo(0, 0);
  }
  suite();
}

/* ---------- Révisions espacées ---------- */
const dues = () => Object.entries(cartes).filter(([, c]) => c.le <= Date.now());
function compter() {
  const n = dues().length, e = document.getElementById("dues");
  e.hidden = !n; e.textContent = n;
}
function revisions() {
  const file = melanger(dues());
  if (!file.length) {
    const p = Object.values(cartes).map((c) => c.le).sort((a, b) => a - b)[0];
    return montrer(h("h1", {}, "Révisions"), h("p", {}, p ? `Rien à revoir. Prochains mots le ${new Date(p).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}.` : "Termine le test d’une leçon : ses mots arriveront ici."),
      h("div", { class: "rang" }, h("a", { class: "bouton principal", href: "#/" }, "Voir les leçons")));
  }
  const carte = () => {
    if (!file.length) return revisions();
    const [mot, c] = file[0];
    const noter = (su) => {
      file.shift();
      c.boite = su ? Math.min(c.boite + 1, DELAIS.length - 1) : 0;
      if (su) { const d = new Date(); d.setHours(0, 0, 0, 0); c.le = d.getTime() + DELAIS[c.boite] * JOUR; } else { c.le = 0; file.push([mot, c]); }
      c.vu = Date.now(); garder(); compter(); carte();
    };
    const boite = h("div", { class: "carte" }, h("div", { class: "sens-carte" }, c.f)), actions = h("div", { class: "rang actions" });
    const voir = h("button", { class: "principal", onclick: () => {
      boite.append(uk(mot), h("div", { class: "ligne" }, cursif(mot))); boite.classList.add("retournee"); dernier = ""; if (cleSon(mot)) dire(mot);
      const su = h("button", { class: "principal", onclick: () => noter(true) }, "Je savais");
      actions.replaceChildren(h("button", { onclick: () => noter(false) }, "À revoir"), su, ecouter(mot) || "");
      su.focus({ preventScroll: true });
    } }, "Voir la réponse");
    actions.append(voir);
    montrer(h("h1", {}, "Révisions"), h("p", { class: "doux" }, `${file.length} mot${file.length > 1 ? "s" : ""} à revoir. Dis l’ukrainien à voix haute, puis vérifie.`), boite, actions);
    voir.focus({ preventScroll: true });
  };
  carte();
}

/* ---------- Atelier des lettres ---------- */
const GROUPES = [["toutes", "Toutes"], ["manuscrit", "Forme manuscrite trompeuse"], ["faux-ami", "Faux amis imprimés"], ["nouvelle", "Lettres nouvelles"], ["simple", "Comme en français"]];
// Formes que l’œil confond, pour proposer de vrais pièges.
const SOSIES = { т: "шмп", ш: "тищ", щ: "цшт", ц: "щич", и: "йшп", й: "иїц", п: "нти", н: "пкю", д: "узр", у: "дчр", з: "дєж", в: "бьл", б: "вдо", г: "чґт", ґ: "гтч", ч: "гук", л: "мяи", м: "лтш", я: "лью", ь: "вяб", е: "єсо", є: "есз", і: "їйл", ї: "ійи", о: "аюе", а: "оюя", ю: "оня", к: "нжх", р: "фуд", с: "еєо", ф: "рюж", х: "жкг", ж: "хкф" };
let groupe = "toutes";
function lettres(id) {
  if (id === "serie") return serie();
  if (id && ALPHABET[id]) return uneLettre(+id);
  const sue = (a) => { const c = lettresSues[a.min]; return c && c.juste >= 3 && c.juste > 2 * c.faux; };
  montrer(h("h1", {}, "Lettres"), h("p", { class: "doux" }, `Imprimé, manuscrit et son. Tu en maîtrises ${ALPHABET.filter(sue).length} sur 33.`),
    couture(ALPHABET.map((a) => (sue(a) ? "acquis" : ""))),
    h("div", { class: "rang" }, h("a", { class: "bouton principal", href: "#/lettres/serie" }, "S’entraîner")),
    h("div", { class: "filtres", role: "group", "aria-label": "Filtrer les lettres" }, GROUPES.map(([g, n]) => h("button", { type: "button", "aria-pressed": String(g === groupe), onclick: () => { groupe = g; lettres(); } }, n))),
    h("div", { class: "grille" }, ALPHABET.map((a, i) => (groupe === "toutes" || a.groupe === groupe) && h("a", { href: "#/lettres/" + i, class: sue(a) ? "sue" : "" },
      uk(a.maj + a.min, "imp"), uk(a.maj + a.min, "cursif"), h("small", {}, a.api === "ʲ" ? "muet" : "[" + a.api + "]")))));
}
function uneLettre(i) {
  const a = ALPHABET[i];
  montrer(h("a", { class: "retour", href: "#/lettres" }, icone("retour"), "Toutes les lettres"), h("h1", {}, "La lettre ", uk(a.maj + " " + a.min, "")), fiche(a),
    a.min !== "ь" && h("p", {}, "Son nom : ", uk(a.nom), " ", ecouter(a.nom)),
    h("h2", {}, "Trace-la"), h("p", { class: "doux" }, "Repasse sur le modèle avec le doigt, un stylet ou la souris."), tracer(a),
    h("div", { class: "rang" }, i > 0 && h("a", { class: "bouton", href: "#/lettres/" + (i - 1) }, "Précédente"), i < 32 && h("a", { class: "bouton principal", href: "#/lettres/" + (i + 1) }, "Suivante")));
}
function tracer(a) {
  const t = h("canvas", { class: "trace", role: "img", "aria-label": "Zone pour tracer la lettre " + a.min });
  let modele = true, traits = [];
  const peindre = () => {
    const c = t.getContext("2d"), k = devicePixelRatio || 1, l = t.clientWidth, H = t.clientHeight, st = getComputedStyle(t);
    t.width = l * k; t.height = H * k; c.scale(k, k);
    c.strokeStyle = st.getPropertyValue("--trait"); c.lineWidth = 1;
    for (const y of [0.4, 0.68]) { c.beginPath(); c.moveTo(0, H * y); c.lineTo(l, H * y); c.stroke(); }
    if (modele) { c.fillStyle = st.getPropertyValue("--guide"); c.textAlign = "center"; c.font = `${Math.min(H * 0.72, l * 0.42)}px Marck`; c.fillText(a.min === "ь" ? "ь" : a.maj + " " + a.min, l / 2, H * 0.68); }
    c.strokeStyle = st.getPropertyValue("--bleu"); c.lineWidth = 5; c.lineCap = c.lineJoin = "round";
    for (const p of traits) { c.beginPath(); p.forEach(([x, y], n) => c[n ? "lineTo" : "moveTo"](x, y)); if (p.length === 1) c.lineTo(p[0][0] + 0.1, p[0][1]); c.stroke(); }
  };
  const ici = (e) => { const r = t.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  t.addEventListener("pointerdown", (e) => { t.setPointerCapture(e.pointerId); traits.push([ici(e)]); peindre(); });
  t.addEventListener("pointermove", (e) => { if (t.hasPointerCapture(e.pointerId)) { traits.at(-1).push(ici(e)); peindre(); } });
  const cacher = h("button", { type: "button", onclick: () => { modele = !modele; cacher.textContent = modele ? "Cacher le modèle" : "Montrer le modèle"; peindre(); } }, "Cacher le modèle");
  document.fonts.load("100px Marck", a.maj + a.min).then(() => t.isConnected && peindre());
  new ResizeObserver(() => t.isConnected && peindre()).observe(t);
  return h("div", {}, t, h("div", { class: "rang" }, h("button", { type: "button", onclick: () => { traits = []; peindre(); } }, "Effacer"), cacher));
}
function serie() {
  // Les lettres ratées ou jamais vues sortent plus souvent.
  const poids = (a) => { const c = lettresSues[a.min]; return Math.random() * (c ? (1 + c.faux) / (1 + c.juste) : 1.5) + (a.groupe === "manuscrit" ? 0.25 : 0); };
  const file = [...ALPHABET].sort((a, b) => poids(b) - poids(a)).slice(0, 12);
  let i = 0, justes = 0;
  const etats = file.map(() => "");
  const suivante = () => {
    if (i === file.length) {
      return montrer(h("div", { class: "resultat" }, etoile(justes / file.length), h("div", {}, h("h1", {}, `${justes} sur ${file.length}`), h("p", {}, justes === file.length ? "Aucune erreur." : "Les lettres ratées reviendront plus vite."))),
        h("div", { class: "rang" }, h("button", { class: "principal", onclick: serie }, "Une autre série"), h("a", { class: "bouton", href: "#/lettres" }, "Revoir les lettres")));
    }
    const a = file[i], genres = ["lire", "ecrire", "son"].concat(a.min === "ь" ? [] : ["entendre", "entendre"]), g = genres[Math.floor(Math.random() * genres.length)];
    const pieges = melanger([...new Set([...(SOSIES[a.min] ?? "")].filter((c) => c !== a.min))]).map(lettre);
    for (const x of melanger(ALPHABET)) if (pieges.length < 3 && x !== a && !pieges.includes(x)) pieges.push(x);
    const face = { lire: (x) => uk(x.min, "imp"), ecrire: (x) => uk(x.min, "cursif"), son: (x) => x.comme, entendre: (x) => uk(x.min, "cursif") }[g];
    const consigne = { lire: "Quelle est cette lettre à l’imprimé ?", ecrire: "Quelle est sa forme manuscrite ?", son: "Quel son fait cette lettre ?", entendre: "Écoute la lettre, puis un mot qui la contient. Choisis la forme manuscrite." }[g];
    const sujet = { lire: () => uk(a.min, "cursif geante"), ecrire: () => uk(a.min, "imp geante"), son: () => uk(a.min, "cursif geante"), entendre: () => h("button", { type: "button", class: "grand-son", onclick: () => enoncer(a) }, icone("son"), "Réécouter") }[g]();
    const suite = h("div", { "aria-live": "polite" }), rail = couture(etats);
    const zone = h("div", { class: "choix " + (g === "son" ? "" : "carres") }, melanger([a, ...pieges.slice(0, 3)]).map((x) => h("button", { type: "button", "data-l": x.min, onclick: (e) => {
      const ok = x === a, c = (lettresSues[a.min] ??= { juste: 0, faux: 0, vu: 0 });
      for (const b of zone.children) { b.disabled = true; if (b.dataset.l === a.min) b.classList.add("bon"); }
      if (ok) justes++; else e.currentTarget.classList.add("mauvais");
      c[ok ? "juste" : "faux"]++; c.vu = Date.now(); garder(); etats[i] = ok ? "reussi" : "rate"; rail.replaceWith(couture(etats));
      const n = h("button", { class: "principal", onclick: () => { i++; suivante(); } }, "Suite");
      suite.replaceChildren(h("div", { class: "verdict " + (ok ? "juste" : "faux") }, icone(ok ? "juste" : "faux"), h("strong", {}, ok ? "Juste" : "Faux"), fiche(a)), n);
      dernier = ""; dire(a.mot); n.focus({ preventScroll: true }); n.scrollIntoView({ block: "nearest" });
    } }, face(x))));
    montrer(h("div", { class: "epreuve-tete" }, h("a", { class: "retour", href: "#/lettres" }, icone("retour"), "Arrêter"), h("div", { class: "doux" }, `Lettre ${i + 1} sur ${file.length}`)), rail,
      h("div", { class: "question" }, consigne), h("div", { class: "sujet" + (g === "lire" || g === "son" ? " ligne" : "") }, sujet), zone, suite);
    scrollTo(0, 0);
    if (g === "entendre") enoncer(a);
  };
  suivante();
}

/* ---------- Réglages ---------- */
function reglages() {
  const info = h("p", { class: "doux", role: "status" });
  const fichier = h("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: async () => {
    try {
      const l = JSON.parse(await fichier.files[0].text());
      if (!valide(l)) throw new Error("format");
      recues[l.id] = l; ecrire("recues", recues); info.textContent = `Leçon ajoutée : ${l.titre}.`;
    } catch { info.textContent = "Ce fichier n’est pas une leçon valide."; }
    fichier.value = "";
  } });
  const code = h("input", { type: "text", id: "code", autocomplete: "off", spellcheck: "false", value: lire("code", ""), placeholder: "XXXX-XXXX-XXXX" });
  montrer(h("h1", {}, "Réglages"),
    window.Lien && [h("h2", {}, "Relier ton PC"), h("p", {}, "Sur le PC, ouvre Réglages et tape ce code. Une seule fois suffit."), h("p", { class: "question" }, window.Lien.code())],
    PC && [h("h2", {}, "Relier ton téléphone"), h("p", {}, "Ouvre l’appli sur le téléphone, va dans Réglages et recopie ici le code affiché."),
      h("form", { onsubmit: (e) => { e.preventDefault(); ecrire("code", code.value.trim()); document.getElementById("lien").textContent = code.value.trim() ? "Recherche du téléphone…" : ""; synchroniser(); } },
        h("label", { for: "code" }, "Code du téléphone"), code, h("div", { class: "rang" }, h("button", { class: "principal", type: "submit" }, "Relier et synchroniser")))],
    (PC || window.Lien) && [h("p", { class: "doux" }, "L’échange se fait par ton Wi-Fi quand l’appli est ouverte sur les deux appareils."), h("p", { id: "lien", class: "doux", role: "status" }, etatLien)],
    h("h2", {}, "Voix"), h("p", {}, "Les leçons sont lues par deux voix de synthèse enregistrées dans l’appli, sans internet. Touche deux fois de suite un bouton Écouter pour l’entendre au ralenti. Dans les tableaux, touche un mot souligné pour l’entendre."),
    h("p", { class: "doux" }, "Modèle vocal : HolosTTS, de Serhiy Stetskovych (licence MIT)."),
    h("h2", {}, "Ajouter une leçon depuis un fichier"), h("p", {}, "Utile si l’appareil n’a jamais internet."),
    fichier, h("button", { onclick: () => fichier.click() }, "Choisir un fichier"), info,
    h("h2", {}, "Tes données"), h("p", {}, "Tes résultats et tes révisions restent sur tes appareils. Ils ne passent par aucun serveur."),
    (PC || window.Lien) && [h("h2", {}, "Mises à jour"), h("p", {}, `Les leçons et la présentation arrivent seules par internet, à l’ouverture de l’appli. Présentation n° ${window.INTERFACE_ACTIVE ?? 1}.`)]);
}

/* ---------- Navigation ---------- */
const onglet = () => (location.hash.startsWith("#/lettres") ? "lettres" : location.hash.startsWith("#/revisions") ? "revisions" : location.hash.startsWith("#/reglages") ? "reglages" : "lecons");
function router() {
  const [, page, id] = location.hash.split("/");
  for (const a of document.querySelectorAll("nav a")) a.toggleAttribute("aria-current", a.dataset.onglet === onglet());
  ({ lecon, test, lettres, revisions, reglages })[page]?.(id) ?? (page ? null : accueil());
  document.body.classList.toggle("concentre", page === "test" || id === "serie");
  scrollTo(0, 0); compter();
}
addEventListener("hashchange", () => { taire(); router(); });
ajouterSons(SONS);
sonsPrets.then(() => { if (location.hash.includes("/lecon/")) router(); });
window.speechSynthesis?.addEventListener?.("voiceschanged", () => { if (location.hash.includes("/lecon/")) router(); });
router();
chercher().then(() => { if (!location.hash || location.hash === "#/") accueil(); });
window.Lien?.poser(etat());
synchroniser();
setInterval(synchroniser, 30000);
