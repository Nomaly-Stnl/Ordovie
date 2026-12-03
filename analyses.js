// Ordovie — Analyses : projections du patrimoine et variation mensuelle.
// Calculs repris du moteur v20 (projectionSeriesAtRate, tauxPondere) : aucune formule nouvelle.
"use strict";

let projYears = 10;

function lineChart(series, years) {
  const W = 340, H = 200, l = 44, r = 8, t = 12, b = 22;
  const all = series.flatMap((s) => s.pts.map((p) => p.valeur));
  const max = Math.max(...all, 1), min = Math.min(...all, 0);
  const X = (y) => l + (W - l - r) * y / years, Y = (v) => t + (H - t - b) * (1 - (v - min) / (max - min || 1));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => min + (max - min) * f);
  const k = (v) => maskedNow() ? "•••" : Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1) + "M" : Math.round(v / 1000) + "k";
  return `<svg class="lchart" viewBox="0 0 ${W} ${H}" width="100%">
    ${ticks.map((v) => `<line x1="${l}" x2="${W - r}" y1="${Y(v)}" y2="${Y(v)}" class="grid"></line><text x="${l - 6}" y="${Y(v) + 3}" text-anchor="end">${k(v)}</text>`).join("")}
    ${[0, Math.round(years / 2), years].map((y) => `<text x="${X(y)}" y="${H - 6}" text-anchor="${y === years ? "end" : y === 0 ? "start" : "middle"}">${y === 0 ? "auj." : "+" + y + " ans"}</text>`).join("")}
    ${series.map((s) => `<polyline class="${s.cls}" fill="none" points="${s.pts.map((p) => X(p.annee) + "," + Y(p.valeur)).join(" ")}"></polyline>`).join("")}
  </svg>`;
}

let anaTab = "evolution";
// Deux familles : ce que tu possèdes (patrimoine) / tes investissements en bourse (ETF & actions).
const ANA_GROUPS = [["Mon patrimoine", [["evolution", "Évolution"], ["patrimoine", "Projection"]]],
                    ["ETF & actions", [["portefeuille", "Portefeuille"], ["explorer", "Explorer"]]],
                    ["Mon budget", [["budget", "Où va mon argent"]]]];

// Épargne mensuelle lissée : moyenne (revenus − dépenses) des 12 dernières clôtures.
// Un seul mois (bonus, gros achat, déficit) ne doit pas fausser une projection sur 10 ans.
function epargneLissee() {
  const ks = historiqueMonthsSorted().slice(-12).filter((k) => {
    const h = state.historique[k]; return h && (Number(h.revenus) || Number(h.depenses));
  });
  if (!ks.length) return { v: budgetSurplus(), n: 0 };
  const v = ks.reduce((s, k) => s + (Number(state.historique[k].revenus) || 0) - (Number(state.historique[k].depenses) || 0), 0) / ks.length;
  return { v, n: ks.length, from: ks[0], to: ks[ks.length - 1] };
}
function serie(years, rate, mensuel) {
  const pv = patrimoineTotal(), out = [{ annee: 0, valeur: pv }];
  for (let y = 1; y <= years; y++) out.push({ annee: y, valeur: fvCompound(rate, y, mensuel * 12, pv) });
  return out;
}

function renderAnalyses() {
  setTitle("Analyses"); setBottomBar("");
  if (!state) { $("#screen").innerHTML = '<div class="card"><p class="muted">Importe d\'abord tes données.</p></div>'; return; }
  const body = anaTab === "budget" ? tabBudget() : anaTab === "evolution" ? tabEvolution() : anaTab === "portefeuille" ? tabPortefeuille() : anaTab === "explorer" ? renderExplorerTab() : tabPatrimoine();
  $("#screen").innerHTML = `<div class="ana-eye">${settings.hideAmounts ? "Montants masqués" : ""}${eyeBtn()}</div><div class="tab-groups">${ANA_GROUPS.map(([g, tabs]) => `<div class="tab-group ${tabs.some(([k]) => k === anaTab) ? "active" : ""}">
      <div class="tg-label">${g}</div><div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${k === anaTab ? "on" : ""}" data-anatab="${k}">${l}</button>`).join("")}</div></div>`).join("")}</div>${body}`;
}

/* ---------- onglet Patrimoine : « où en serai-je dans X ans ? » ---------- */
function tabPatrimoine() {
  const ep = epargneLissee(), rate = tauxPondere(), infl = Number(state.params.inflation) || 0;
  const band = { median: serie(projYears, rate, ep.v), pessimiste: serie(projYears, 0.03, ep.v), optimiste: serie(projYears, 0.10, ep.v) };
  const at = (s) => s[s.length - 1].valeur;
  const now = patrimoineTotal(), mensuel = ep.v;
  const vActu = at(band.median), v3 = at(band.pessimiste), v10 = at(band.optimiste);
  const cashShare = totalActifs() - totalReserve() > 0 ? cashDisponible() / (totalActifs() - totalReserve()) : 0; // la réserve factures n'est pas « de l'argent qui dort »
  const scen = (cls, titre, sous, v) => `<div class="scen ${cls}"><span class="dot"></span>
      <div class="scen-txt"><div class="scen-t">${titre}</div><div class="r-sub">${sous}</div></div>
      <div class="scen-v">${money(v)}</div></div>`;
  return `
    <div class="card">
      <div class="c-title">Où en seras-tu dans…</div>
      <div class="seg" style="margin-top:8px;">${[5, 10, 20, 30].map((y) => `<button class="seg-btn ${y === projYears ? "on" : ""}" data-proj="${y}">${y} ans</button>`).join("")}</div>
      ${lineChart([{ pts: band.optimiste, cls: "opt" }, { pts: band.pessimiste, cls: "pes" }, { pts: band.median, cls: "med" }], projYears)}
      ${scen("med", "Si tu continues comme aujourd'hui", `ton argent rapporte ≈ ${fmtPct(rate)} par an`, vActu)}
      ${scen("pes", "Si ton argent rapportait 3 % par an", "placement prudent", v3)}
      ${scen("opt", "Si ton argent rapportait 10 % par an", "très favorable, rarement durable", v10)}
    </div>
    ${ep.v < 0 ? `<div class="card insight neg-b"><strong>Attention.</strong> En moyenne sur ${ep.n} mois, tes dépenses dépassent tes revenus de ${money(-ep.v)} par mois : à ce rythme, ton patrimoine diminue. La projection le montre telle quelle.</div>` : ""}
    ${rate < 0.03 ? `<div class="card insight"><strong>À retenir.</strong> ${Math.round(cashShare * 100)} % de tes actifs dorment sur des comptes à ${fmtPct(state.params.rendements.cash)}.
      Sur ${projYears} ans, simplement obtenir 3 % au lieu de ${fmtPct(rate)} représenterait <strong>≈ ${money(v3 - vActu)}</strong> de plus.</div>` : ""}
    <div class="card">
      <div class="c-title">En clair, comment c'est calculé</div>
      <ol class="steps-list">
        <li>On part de ce que tu as aujourd'hui : <strong>${money(now)}</strong>.</li>
        <li>Chaque mois, tu ajoutes ton épargne moyenne : <strong>${money(mensuel)}</strong> (soit ${money(mensuel * 12)} par an)${ep.n ? `, calculée sur tes ${ep.n} dernières clôtures (${esc(monthLabel(ep.from))} → ${esc(monthLabel(ep.to))}) pour lisser les mois exceptionnels` : ", tirée de ton budget actuel (aucune clôture encore)"}.</li>
        <li>Chaque année, tout ce montant rapporte un pourcentage, et ce gain rapporte à son tour l'année suivante : c'est l'« effet boule de neige ».</li>
        <li>Seul le pourcentage change entre les trois lignes : c'est lui qui fait toute la différence sur le long terme.</li>
      </ol>
      <p class="muted small">Montants en francs futurs. Avec ${fmtPct(infl)} d'inflation par an, ${money(vActu)} dans ${projYears} ans vaudront ≈ ${money(vActu / Math.pow(1 + infl, projYears))} d'aujourd'hui.
      Hypothèses : épargne constante, pas d'impôts. Une projection n'est pas une prévision.</p>
    </div>`;
}

/* ---------- onglet Évolution : variation d'un mois à l'autre ---------- */
function tabEvolution() {
  const keys = historiqueMonthsSorted().slice(-13);
  if (keys.length < 2) return '<div class="card"><p class="muted">Il faut au moins deux clôtures.</p></div>';
  const deltas = keys.slice(1).map((k, i) => ({ k, v: historyTotal(state.historique[k]) - historyTotal(state.historique[keys[i]]) }));
  const W = 340, H = 160, mid = 70, slot = W / deltas.length, bw = Math.min(20, slot * 0.6);
  const m = Math.max(...deltas.map((d) => Math.abs(d.v)), 1);
  const bars = deltas.map((d, i) => {
    const h = Math.max(1, Math.abs(d.v) / m * (mid - 16)), x = slot * i + (slot - bw) / 2;
    const [mon, yr] = monthLabel(d.k).split(" ");
    const newYear = i === 0 || d.k.slice(0, 4) !== deltas[i - 1].k.slice(0, 4);
    return `<g class="hbar" tabindex="0"><rect class="${d.v >= 0 ? "up" : "down"}" x="${x}" y="${d.v >= 0 ? mid - h : mid}" width="${bw}" height="${h}" rx="2"></rect>
      <text class="mon" x="${x + bw / 2}" y="${H - 22}" text-anchor="middle">${esc(mon)}</text>
      ${newYear ? `<text class="yr" x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">20${esc(yr)}</text>` : ""}
      <text class="val" x="${Math.min(Math.max(x + bw / 2, 30), W - 30)}" y="11" text-anchor="middle">${esc(signed(d.v))}</text>
      <title>${esc(monthLabel(d.k))} : ${esc(signed(d.v))}</title></g>`;
  }).join("");
  const tot = deltas.reduce((s, d) => s + d.v, 0), pos = deltas.filter((d) => d.v >= 0).length;
  return `<div class="card chart-card">
      <div class="c-title" style="margin:2px 4px 6px;">Gain ou perte chaque mois</div>
      <svg class="hchart vchart" viewBox="0 0 ${W} ${H}" width="100%"><line x1="0" x2="${W}" y1="${mid}" y2="${mid}" class="axis"></line>${bars}</svg>
      <p class="muted small">${esc(monthLabel(deltas[0].k))} → ${esc(monthLabel(deltas[deltas.length - 1].k))} : <strong class="${tot >= 0 ? "pos" : "neg"}">${signed(tot)}</strong> au total · ${pos} mois en hausse sur ${deltas.length}. Touche une barre pour le montant.</p>
    </div>
    <div class="card"><p class="muted small">Chaque barre = patrimoine net de fin de mois moins celui du mois précédent : ton épargne du mois plus (ou moins) l'évolution des marchés et de tes autres actifs. Les 12 dernières clôtures sont affichées, l'année figure sous le premier mois de chaque année.</p></div>`;
}

/* ---------- onglet Budget : répartition des dépenses par poste ---------- */
let budMonth = ""; // "" = budget actuel, sinon "AAAA-MM" d'une clôture qui a gardé le détail
// Données de répartition d'un mois : month = "AAAA-MM" (clôture avec détail) ou "" (budget actuel).
function budgetData(month) {
  const h = month && state.historique[month] && state.historique[month].budget;
  const src = h ? h : { fixes: (state.budget.fixes || []).map((x) => [x.nom, Number(x.montant) || 0, x.reserve ? 1 : 0]), variables: (state.budget.variables || []).map((x) => [x.nom, Number(x.montant) || 0]), projets: (state.budget.projets || []).map((x) => [x.nom, Number(x.montant) || 0]) };
  const rev = h ? Number(state.historique[month].revenus) || 0 : budgetRevenusTotal();
  // Investi : achats − ventes saisis à la clôture du mois choisi (budget actuel = dernière clôture).
  const hk = h ? month : lastHistoryMonth(), invObj = hk && state.historique[hk] && state.historique[hk].investi;
  const inv = invObj ? Number(invObj.total) || 0 : 0;
  const rows = [].concat(src.fixes.map(([n, v, r]) => ({ n, v, k: "fix", r })), src.variables.map(([n, v]) => ({ n, v, k: "var" })), (src.projets || []).map(([n, v]) => ({ n, v, k: "proj" })))
    .filter((r) => r.v > 0).sort((a, b) => b.v - a.v);
  const tot = (k) => rows.filter((r) => r.k === k).reduce((s, r) => s + r.v, 0);
  const dep = rows.reduce((s, r) => s + r.v, 0), ep = rev - dep - Math.max(0, inv);
  const pct = (v) => rev > 0 ? Math.round(v / rev * 100) + " %" : "";
  return { h, rev, hk, invObj, inv, rows, tot, ep, pct };
}
// Barre de synthèse + légende (Analyses et Finances).
function budSumHtml(d, foot) {
  const { tot, inv, ep, pct } = d;
  return `<div class="card bud-sum">
      <div class="bud-stack">${[["fix", tot("fix")], ["var", tot("var")], ["proj", tot("proj")], ["inv", Math.max(0, inv)], ["ep", Math.max(0, ep)]].filter(([, v]) => v > 0)
        .map(([k, v]) => `<span class="bs-${k}" style="flex:${v}"></span>`).join("")}</div>
      <div class="bud-legend">
        <span><i class="bs-fix"></i>Fixes <strong>${money(tot("fix"))}</strong> ${pct(tot("fix"))}</span>
        <span><i class="bs-var"></i>Variables <strong>${money(tot("var"))}</strong> ${pct(tot("var"))}</span>
        ${tot("proj") ? `<span><i class="bs-proj"></i>Projets <strong>${money(tot("proj"))}</strong> ${pct(tot("proj"))}</span>` : ""}
        ${inv > 0 ? `<span><i class="bs-inv"></i>Investi <strong>${money(inv)}</strong> ${pct(inv)}</span>` : ""}
        <span><i class="bs-ep"></i>${ep >= 0 ? (inv > 0 ? "Épargne en cash" : "Épargne") : "Pris sur tes réserves"} <strong class="${ep >= 0 ? "pos" : "neg"}">${money(ep)}</strong> ${pct(Math.abs(ep))}</span>
      </div>
      ${foot || ""}
    </div>`;
}
// Finances : la répartition du dernier mois clôturé, avec un lien vers le détail.
function budgetCompactHtml() {
  const last = historiqueMonthsSorted().filter((k) => state.historique[k].budget).pop() || "";
  const d = budgetData(last);
  if (!d.rows.length) return "";
  return `<div class="section-title">Où va mon argent <span class="legend">${last ? esc(monthLabel(last)) : "budget actuel"}</span></div>
    ${budSumHtml(d, `<p class="muted small">Revenus ${money(d.rev)} · taux d'épargne ${d.rev > 0 ? Math.round((d.rev - d.tot("fix") - d.tot("var") - d.tot("proj")) / d.rev * 100) : 0} % <button class="link-btn" data-gobud="1">Détail par poste →</button></p>`)}`;
}
function tabBudget() {
  const withDetail = historiqueMonthsSorted().filter((k) => state.historique[k].budget).slice(-6).reverse();
  const d = budgetData(budMonth), { h, rev, hk, invObj, rows, pct } = d, max = rows.length ? rows[0].v : 1;
  const chips = `<div class="chips"><button class="chip ${!budMonth ? "on" : ""}" data-budm="">Budget actuel</button>${withDetail.map((k) => `<button class="chip ${k === budMonth ? "on" : ""}" data-budm="${k}">${esc(monthLabel(k))}</button>`).join("")}</div>`;
  if (!rows.length) return chips + `<div class="card"><p class="muted">Aucune dépense saisie. Elles se remplissent lors de la clôture du mois (charges fixes et dépenses variables).</p></div>`;
  return `${chips}
    ${budSumHtml(d, `<p class="muted small">Revenus ${h ? "de " + esc(monthLabel(budMonth)) : "du budget"} : ${money(rev)} / mois.${invObj && invObj.detail && invObj.detail.length ? `<br>Investi${h ? "" : " (clôture de " + esc(monthLabel(hk)) + ")"} : ${invObj.detail.map(([n, v]) => esc(n) + " " + money(v)).join(" · ")}` : ""}</p>`)}
    <div class="section-title">Par poste</div>
    <div class="card bud-bars">${rows.map((r) => `<div class="bb-row"><div class="bb-head"><span>${esc(r.n)}${r.r ? ' <span class="tag">réservé</span>' : ""}</span><span><strong>${money(r.v)}</strong> <span class="r-sub">${pct(r.v)}</span></span></div>
      <div class="bb-track"><span class="bs-${r.k}" style="width:${Math.max(2, r.v / max * 100)}%"></span></div></div>`).join("")}</div>
    <p class="muted small">${h ? "Détail enregistré lors de la clôture." : "Budget actuel (montants de ta dernière clôture, mis à jour à chaque clôture)."} Le détail par mois est gardé pour les clôtures faites à partir de cette version.</p>`;
}

/* ---------- onglet Portefeuille (prochaine version) ---------- */
function tabPortefeuille() { return renderPortefeuilleTab(); }

$("#screen").addEventListener("click", (e) => {
  if (current !== "analyses") return;
  const t = e.target.closest("[data-proj],[data-anatab],[data-budm]"); if (!t) return;
  if (t.dataset.budm !== undefined) budMonth = t.dataset.budm;
  else if (t.dataset.anatab) anaTab = t.dataset.anatab; else projYears = Number(t.dataset.proj);
  renderAnalyses();
});

// Finances → « Détail par poste » : ouvre Analyses sur l'onglet budget, au mois affiché.
document.addEventListener("click", (e) => {
  if (!e.target.closest("[data-gobud]")) return;
  anaTab = "budget"; budMonth = historiqueMonthsSorted().filter((k) => state.historique[k].budget).pop() || ""; go("analyses");
});
