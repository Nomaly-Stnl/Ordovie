// Ordovie — lien Contrats → Finances : une charge fixe peut « suivre » un ou plusieurs contrats.
// Son montant mensuel = somme des primes mensualisées des contrats liés, mis à jour automatiquement.
"use strict";

// Ligne de charges fixes proposée pour chaque type de contrat (par id de ligne, sinon par mot-clé dans le nom).
const LIEN_CIBLES = {
  "Assurance maladie (LAMal)": ["caissemaladie", /maladie|lamal/i],
  "Complémentaire (LCA)": ["caissemaladie", /maladie|compl/i],
  "RC / ménage": ["assdiverses", /assurance|rc|ménage/i],
  "Protection juridique": ["assdiverses", /assurance|juridique/i],
  "Véhicule": ["assdiverses", /voiture|véhicule|auto|assurance/i],
  "Bail / logement": ["loyer", /loyer|bail/i],
  "Téléphone / internet": ["telephone", /téléphone|internet|mobile/i],
};
const round2 = (x) => Math.round(x * 100) / 100;
function contratById(id) { return (admin.contrats || []).find((c) => c.id === id && !c._new); }
function lienLigne(budget, contratId) { return (budget.fixes || []).find((l) => (l.contrats || []).includes(contratId)); }

/* ---------- dettes (leasing, crédit) : la charge fixe suit la mensualité ---------- */
const curMonthKey = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
// Dette encore remboursée ce mois-ci ? (solde restant, et fin de contrat pas dépassée)
function detteActive(d, monthKey) {
  if (!d || !(Number(d.mensualite) > 0)) return false;
  if (/^\d{4}-\d{2}$/.test(d.finContrat || "") && d.finContrat < (monthKey || curMonthKey())) return false;
  return !(Number(d.solde) <= 0 && d.solde !== "" && d.solde !== undefined);
}
function detteLigne(budget, id) { return (budget.fixes || []).find((l) => l.dette === id); }
function dettesNonLiees(budget, dettes) { return (dettes || []).filter((d) => d.id && Number(d.mensualite) > 0 && detteActive(d) && !detteLigne(budget, d.id)); }
const DETTE_CIBLES = { Leasing: /leasing/i, Hypothèque: /hypoth/i, Crédit: /crédit|credit|prêt|pret/i };
function cibleDette(budget, d) {
  const re = DETTE_CIBLES[d.type] || /leasing|crédit|prêt/i;
  return (budget.fixes || []).find((l) => !l.dette && !(l.contrats || []).length && (re.test(l.nom) || l.nom === d.nom)) || null;
}
function lierDette(budget, d, ligne) {
  if (!ligne) { ligne = { id: uid("b"), nom: d.nom, montant: 0 }; budget.fixes.push(ligne); }
  ligne.dette = d.id;
}
// Accueil : prévenir de la dernière mensualité (le budget va se libérer).
function detteAlerts() {
  if (!state) return [];
  const now = new Date(), cur = now.getFullYear() * 12 + now.getMonth();
  return (state.dettes || []).filter((d) => /^\d{4}-\d{2}$/.test(d.finContrat || "") && Number(d.mensualite) > 0).map((d) => {
    const [y, m] = d.finContrat.split("-").map(Number), n = (y * 12 + m - 1) - cur;
    return n >= 0 && n <= 2 ? { c: "", t: `${d.nom} : dernière mensualité en ${monthLabel(d.finContrat)}${n === 0 ? " (ce mois)" : ""}` } : null;
  }).filter(Boolean);
}

// Recalcule les lignes liées. Retourne true si un montant a changé.
function syncLiens(budget, dettes) {
  if (!budget || !budget.fixes) return false;
  let changed = false;
  for (const l of budget.fixes) {
    if (l.dette) {
      const d = (dettes || []).find((x) => x.id === l.dette);
      if (!d) { delete l.dette; changed = true; continue; } // dette supprimée : la ligne redevient manuelle
      const v = detteActive(d, typeof wz !== "undefined" && wz ? wz.month : null) ? round2(Number(d.mensualite) || 0) : 0;
      if (Number(l.montant) !== v) { l.montant = v; changed = true; }
      continue;
    }
    if (!l.contrats || !l.contrats.length) continue;
    l.contrats = l.contrats.filter((id) => contratById(id));
    if (!l.contrats.length) { delete l.contrats; changed = true; continue; } // contrats supprimés : la ligne redevient manuelle
    const v = round2(l.contrats.reduce((s, id) => s + primeMensuelle(contratById(id)), 0));
    if (Number(l.montant) !== v) { l.montant = v; changed = true; }
  }
  return changed;
}
// Après une modification de contrat : met à jour le budget courant des finances.
function syncLiensFinances() { if (state && state.budget && syncLiens(state.budget, state.dettes)) saveData(); }

function cibleLigne(budget, c) {
  const def = LIEN_CIBLES[c.type]; if (!def) return null;
  return (budget.fixes || []).find((l) => l.id === def[0]) || (budget.fixes || []).find((l) => def[1].test(l.nom)) || null;
}
// Contrats avec une prime, pas encore liés à une charge fixe.
function contratsNonLies(budget) {
  return (admin.contrats || []).filter((c) => !c._new && primeMensuelle(c) > 0 && !lienLigne(budget, c.id));
}
function lier(budget, c, ligne) {
  if (!ligne) { ligne = { id: uid("b"), nom: c.fournisseur || c.type, montant: 0 }; budget.fixes.push(ligne); }
  // Une ligne saisie à la main devient « liée » : son montant manuel est remplacé par les primes.
  ligne.contrats = (ligne.contrats || []).concat([c.id]);
  syncLiens(budget);
}

/* ---------- étape « Charges fixes » de la clôture ---------- */
function liensHtml() {
  const b = wz.draft.budget, libres = contratsNonLies(b), dl = dettesNonLiees(b, wz.draft.dettes);
  if (!libres.length && !dl.length) return "";
  return `<div class="card lien-card"><div class="c-title">Depuis tes ${libres.length && dl.length ? "contrats et dettes" : libres.length ? "contrats" : "dettes"}</div>
    <p class="muted small">Lie une charge : son montant suivra automatiquement la prime ou la mensualité.</p>
    ${dl.map((d) => { const cible = cibleDette(b, d);
      return `<div class="lien-row"><div><strong>${esc(d.nom)}</strong><span class="r-sub">${esc(d.type || "Dette")} · ${fmtCHF2(Number(d.mensualite) || 0)}/mois${d.finContrat ? " · jusqu'en " + esc(monthLabel(d.finContrat)) : ""}</span></div>
        <button class="btn sm" data-lkd="${esc(d.id)}">${cible ? "Lier à « " + esc(cible.nom) + " »" : "Ajouter comme charge"}</button></div>`; }).join("")}
    ${libres.map((c) => { const cible = cibleLigne(b, c);
      return `<div class="lien-row"><div><strong>${esc(c.fournisseur || c.type)}</strong><span class="r-sub">${esc(c.type)} · ${fmtCHF2(primeMensuelle(c))}/mois</span></div>
        <button class="btn sm" data-lk="${esc(c.id)}">${cible ? "Lier à « " + esc(cible.nom) + " »" : "Ajouter comme charge"}</button></div>`; }).join("")}
    ${libres.length + dl.length > 1 ? `<button class="btn primary full" data-lk-all="1">Tout lier (${libres.length + dl.length})</button>` : ""}
  </div>`;
}
// Ligne liée : montant en lecture seule (il se modifie dans la fiche du contrat).
function ligneLieeHtml(r, i, extra) {
  let src, fin = "";
  if (r.dette) {
    const d = (wz.draft.dettes || []).find((x) => x.id === r.dette);
    src = "dette " + (d ? d.nom : "?") + (d && d.finContrat ? " · jusqu'en " + monthLabel(d.finContrat) : "");
    if (d && !detteActive(d, wz.month)) fin = `<p class="small gold">Remboursement terminé : cette charge peut être retirée. <button class="link-btn" data-rm="budget.fixes.${i}" data-rmname="${esc(r.nom)}">Retirer</button></p>`;
  } else src = r.contrats.map((id) => contratById(id)).filter(Boolean).map((c) => c.fournisseur || c.type).join(", ");
  return `<div class="line-item"><div class="li-head"><span>${esc(r.nom)}${extra || ""}</span><button class="link-btn" data-unlk="${i}">Délier</button></div>
    <div class="linked-val"><strong>${fmtCHF2(r.montant)}</strong><span class="r-sub">${ic("link", 13)} suit : ${esc(src)}</span></div>${fin}</div>`;
}

/* ---------- réserve pour factures ----------
   Réserve de fin de mois = (réserve du mois dernier + montants « réservés » de ce mois) − factures payées ce mois.
   Tu peux aussi corriger le chiffre à la main (ex. première mise en place, écart constaté). */
function reserveLignes(budget) { return (budget.fixes || []).filter((l) => l.reserve).reduce((s, l) => s + (Number(l.montant) || 0), 0); }
const payes = () => (wz.payments || []).reduce((s, p) => s + (Number(p.montant) || 0), 0);
// Réserve de départ : celle de la clôture précédant le mois clôturé. Si on refait un mois déjà clôturé,
// on ne repart donc pas de sa propre réserve (qui contient déjà ce mois) : pas de double ajout.
function reserveDepart() {
  const ks = Object.keys(state.historique || {}).sort(), last = ks[ks.length - 1];
  if (!last || wz.month > last) return Math.max(0, Number(state.reserve) || 0);
  const prev = ks.filter((k) => k < wz.month).pop();
  return prev && state.historique[prev].reserve != null ? Math.max(0, Number(state.historique[prev].reserve) || 0) : 0;
}
// Refaire un mois déjà clôturé : on reprend la réserve et les factures payées enregistrées pour ce mois
// (sinon le champ repartirait de l'estimation et ta correction semblerait perdue).
function reserveReprise() {
  if (wz._resFor === wz.month) return;
  wz._resFor = wz.month;
  const h = state.historique && state.historique[wz.month];
  if (h && h.reserve != null) {
    wz.payments = (h.facturesPayees || []).map((p) => Object.assign({}, p));
    wz.reserveManual = round2((Number(h.reserve) || 0) + payes());
  } else if (wz._repris) { wz.payments = []; wz.reserveManual = null; }
  wz._repris = !!(h && h.reserve != null);
}
function reserveBrute() {
  reserveReprise();
  wz.reserveBase = reserveDepart();
  return wz.reserveManual != null ? wz.reserveManual : round2(wz.reserveBase + reserveLignes(wz.draft.budget));
}
function reserveAuto() { if (!wz) return; wz.draft.reserve = round2(Math.max(0, reserveBrute() - payes())); }
function reserveVisible() { reserveBrute(); return wz.reserveBase > 0 || reserveLignes(wz.draft.budget) > 0; }
const reserveNoms = () => (wz.draft.budget.fixes || []).filter((l) => l.reserve).map((l) => l.nom);

// Étape Comptes : juste l'état (montant réservé, corrigeable) — pas d'action ici.
function reserveFieldHtml(where) {
  if (where !== "comptes" || !reserveVisible()) return "";
  const cash = onDraft(() => totalCash()), v = Number(wz.draft.reserve) || 0, lines = reserveLignes(wz.draft.budget);
  return `<div class="card reserve-card">
    <div class="li-head"><span class="c-title">Dont réservé aux factures</span><span class="r-sub">disponible <strong id="lv-dispo">${fmtCHF(cash - v)}</strong></span></div>
    <input type="text" inputmode="decimal" class="mid-input" data-wz="reserve" value="${esc(v)}">
    <p class="r-sub">${wz.reserveManual != null ? "Montant saisi" : `${fmtCHF(wz.reserveBase)} + ${fmtCHF(lines)} ce mois`}${payes() ? ` − ${fmtCHF(payes())} de factures payées` : ""} · factures payées : étape Charges fixes</p>
  </div>`;
}

// Étape Charges fixes, petite boîte toujours visible : montant réservé + « Facture payée ».
function reservePayHtml() {
  if (!reserveVisible()) return "";
  const noms = reserveNoms(), over = round2(payes() - reserveBrute());
  return `<div class="card reserve-card">
    <div class="li-head"><span class="c-title">Dont réservé aux factures</span><strong>${fmtCHF(Number(wz.draft.reserve) || 0)}</strong></div>
    ${(wz.payments || []).map((p, k) => `<div class="pay-row"><span>${esc(p.nom)}</span><span><strong>−${fmtCHF(p.montant)}</strong> <button class="link-btn" data-payrm="${k}">×</button></span></div>`).join("")}
    ${over > 0 ? `<p class="small gold">Plus que la réserve : ${fmtCHF(over)} pris sur ton épargne.</p>` : ""}
    ${wz.ui.payNew ? `<div class="pay-form">
        <select class="sm-input" id="pay-nom">${noms.concat(["Autre facture"]).map((n) => `<option>${esc(n)}</option>`).join("")}</select>
        <input type="text" inputmode="decimal" class="sm-input" id="pay-mt" placeholder="Montant payé (CHF)">
        <div class="btn-row"><button class="btn primary sm" data-act="pay-add">Ajouter</button><button class="btn sm" data-act="pay-cancel">Annuler</button></div></div>`
      : `<button class="btn sm" data-act="pay-new">+ Facture payée ce mois</button>`}
  </div>`;
}
// Le bandeau ouvre seulement le choix des lignes mises de côté (et, la 1re fois, le montant déjà mis de côté).
function reservePickHtml() {
  if (!wz.ui.resPick) return "";
  const first = reserveNoms().length && !(Number(state.reserve) > 0) && !Object.values(state.historique || {}).some((h) => h.reserve);
  return `<div class="card res-pick">
    ${(wz.draft.budget.fixes || []).map((l, i) => `<label class="tax-chk"><input type="checkbox" data-resv="${i}" ${l.reserve ? "checked" : ""}><span>${esc(l.nom)} <span class="r-sub">${fmtCHF(Number(l.montant) || 0)}</span></span></label>`).join("")}
    ${first ? `<label class="field">Déjà mis de côté aujourd'hui (ce mois compris)</label>
      <input type="text" inputmode="decimal" class="mid-input" data-wz="reserve" value="${esc(Number(wz.draft.reserve) || 0)}">` : ""}
    <button class="btn full" data-act="res-pick">Fermer</button></div>`;
}

$("#screen").addEventListener("click", (e) => {
  if (typeof wz === "undefined" || !wz || current !== "cloture") return;
  const t = e.target.closest("button"); if (!t) return;
  const b = wz.draft.budget;
  if (t.dataset.lk) { const c = contratById(t.dataset.lk); if (c) lier(b, c, cibleLigne(b, c)); }
  else if (t.dataset.lkd) { const d = (wz.draft.dettes || []).find((x) => x.id === t.dataset.lkd); if (d) lierDette(b, d, cibleDette(b, d)); }
  else if (t.dataset.lkAll) { contratsNonLies(b).forEach((c) => lier(b, c, cibleLigne(b, c))); dettesNonLiees(b, wz.draft.dettes).forEach((d) => lierDette(b, d, cibleDette(b, d))); }
  else if (t.dataset.unlk !== undefined) { const l = b.fixes[Number(t.dataset.unlk)]; if (l) { delete l.contrats; delete l.dette; } }
  else return;
  syncLiens(b, wz.draft.dettes);
  renderCloture();
});
// Coche « réservé » sur une charge fixe ; saisie manuelle de la réserve (elle n'est alors plus recalculée ce mois-ci).
$("#screen").addEventListener("change", (e) => {
  if (typeof wz === "undefined" || !wz || current !== "cloture" || e.target.dataset.resv === undefined) return;
  const l = wz.draft.budget.fixes[Number(e.target.dataset.resv)]; if (!l) return;
  l.reserve = e.target.checked; if (!l.reserve) delete l.reserve;
  renderCloture();
});
$("#screen").addEventListener("input", (e) => {
  if (typeof wz === "undefined" || !wz || current !== "cloture" || e.target.dataset.wz !== "reserve") return;
  const v = parseNum(e.target.value) || 0;
  wz.reserveManual = v + payes(); // le chiffre tapé est le résultat final : les paiements listés restent déduits
  const el = document.getElementById("lv-dispo");
  if (el) el.textContent = fmtCHF(onDraft(() => totalCash()) - v);
});
$("#screen").addEventListener("click", (e) => {
  if (typeof wz === "undefined" || !wz || current !== "cloture") return;
  const t = e.target.closest("button"); if (!t) return;
  if (t.dataset.act === "pay-new") { e.stopImmediatePropagation(); wz.ui = Object.assign({}, wz.ui, { payNew: true }); renderCloture(); }
  else if (t.dataset.act === "pay-cancel") { e.stopImmediatePropagation(); wz.ui = Object.assign({}, wz.ui, { payNew: false }); renderCloture(); }
  else if (t.dataset.act === "pay-add") {
    e.stopImmediatePropagation();
    const nom = document.getElementById("pay-nom").value, mt = parseNum(document.getElementById("pay-mt").value);
    if (!(mt > 0)) { alert("Indique le montant payé."); return; }
    (wz.payments = wz.payments || []).push({ nom, montant: round2(mt) }); wz.ui = Object.assign({}, wz.ui, { payNew: false }); renderCloture();
  } else if (t.dataset.payrm !== undefined) { wz.payments.splice(Number(t.dataset.payrm), 1); renderCloture(); }
}, true);
