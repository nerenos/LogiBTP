import { Dz, aujourdhui } from '@logibtp/socle';
import { texteHtml } from '@logibtp/socle/dictionnaire';
import { echapper, formatDate, formatNombre } from '@logibtp/socle/ui';
import { MODULE_FACULTATIF, urlDocument } from '../codes.js';
import { aRepartir, retenueNonExigible } from '../documents/exigibilite.js';
import { api } from '../api.js';

// Onglet « Solde » de la fiche tiers (campagne T1223d, S10-4) : reste à régler par pièce et au total, part échue,
// retenues de garantie non exigibles, prochaine relance. Lu dans les échéances ouvertes du module Règlements ; un avoir
// se déduit (échéances négatives).

/** Part échue d'une échéance ouverte : son reste exigible (part cautionnée d'une retenue comprise) quand sa date est passée. */
function echu(e, jour) {
  const x = aRepartir(e);
  const date = x?.date ?? e.date_piece;
  return x && date && String(date).slice(0, 10) < jour ? Dz(x.reste) : Dz(0);
}

/**
 * Solde des échéances ouvertes d'un sens (E : le tiers nous doit, D : nous lui devons) : { du, echu, non_exigible,
 * pieces [{ id, piece, type, date, du, echu, non_exigible }] }, pièces par échéance la plus ancienne, sans date en dernier.
 */
export function soldeTiers(echeances, sens, jour) {
  const pieces = new Map();
  for (const e of echeances.filter((x) => x.sens === sens)) {
    if (!pieces.has(e.piece_id)) pieces.set(e.piece_id, []);
    pieces.get(e.piece_id).push(e);
  }
  const bilan = (l) => ({
    du: l.reduce((t, e) => t.plus(Dz(e.reste)), Dz(0)).toString(),
    echu: l.reduce((t, e) => t.plus(echu(e, jour)), Dz(0)).toString(),
    non_exigible: retenueNonExigible(l),
  });
  const lignes = [...pieces.values()].map((l) => ({
    id: l[0].piece_id, piece: l[0].piece, type: l[0].type, date: l.map((e) => e.date).filter(Boolean).sort()[0] ?? null, ...bilan(l),
  }));
  lignes.sort((a, b) => (a.date ?? '9999-12-31').localeCompare(b.date ?? '9999-12-31') || a.id - b.id);
  return { ...bilan([...pieces.values()].flat()), pieces: lignes };
}

/**
 * Solde net d'un sens (B1226B-N13) : dû des échéances ouvertes moins les règlements du même sens pas encore pointés
 * (avance, encaissement à répartir) ; négatif : trop réglé.
 */
export function soldeNet(solde, reglements, sens) {
  const nonPointe = (reglements ?? []).filter((r) => r.sens === sens).reduce((t, r) => t.plus(Dz(r.non_pointe)), Dz(0));
  return { ...solde, non_pointe: nonPointe.toString(), net: Dz(solde.du).minus(nonPointe).toString() };
}

/**
 * Somme à rattacher (B1227A) : règlements d'un sens non pointés alors que des échéances restent dues, en chaîne ; null :
 * rien à signaler (tout est pointé, ou plus rien n'est dû : avance).
 */
export function sommeARattacher(echeances, reglements, sens) {
  const du = echeances.some((e) => e.sens === sens && !e.reglee && Dz(e.reste).gt(0));
  const somme = Dz(soldeNet({ du: 0 }, reglements, sens).non_pointe);
  return du && somme.gt(0) ? somme.toString() : null;
}

const f = (v) => formatNombre(v ?? 0, 2);

function htmlSolde(s, sens, tiers) {
  return `<section><div class="entete-page"><h3>${texteHtml(`fiches_btp.annuaire.solde.sens.${sens}`)}</h3>
    <a href="/reglements?sens=${sens}&tiers=${Number(tiers)}" data-lien>${texteHtml('fiches_btp.annuaire.solde.reglements')}</a></div>
    <p class="ligne">${['du', 'echu', 'non_exigible'].map((c) => `<span class="info${c === 'echu' && Dz(s.echu).gt(0) ? ' alerte' : ''}"><small>${texteHtml(`fiches_btp.annuaire.solde.${c}`)} :</small> ${f(s[c])}</span>`).join('')}
      ${Dz(s.non_pointe).isZero() ? '' : `<span class="info"><small>${texteHtml(`fiches_btp.annuaire.solde.non_pointe.${sens}`)} :</small> ${f(s.non_pointe)}</span>
        <span class="info"><small>${texteHtml('fiches_btp.annuaire.solde.net')} :</small> ${f(s.net)}</span>`}</p>
    ${s.pieces.length ? `<table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('reglements_btp.colonnes.piece')}</th><th>${texteHtml('reglements_btp.colonnes.type')}</th><th>${texteHtml('reglements_btp.colonnes.echeance')}</th>
      ${['du', 'echu', 'non_exigible'].map((c) => `<th class="nombre">${texteHtml(`fiches_btp.annuaire.solde.${c}`)}</th>`).join('')}</tr></thead><tbody>
      ${s.pieces.map((p) => `<tr><td><a href="${urlDocument(p.id)}" data-lien>${echapper(p.piece ?? `#${p.id}`)}</a></td><td>${echapper(p.type)}</td><td>${formatDate(p.date)}</td>
        <td class="nombre">${f(p.du)}</td><td class="nombre">${f(p.echu)}</td><td class="nombre">${f(p.non_exigible)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><th colspan="3">${texteHtml('commun.total')}</th><th class="nombre">${f(s.du)}</th><th class="nombre">${f(s.echu)}</th><th class="nombre">${f(s.non_exigible)}</th></tr></tfoot></table>`
    : `<p class="aide">${texteHtml('fiches_btp.annuaire.solde.aucun')}</p>`}</section>`;
}

/** Phrase de la prochaine relance ({ dues, date } de /relances/prochaine). */
function htmlRelance(r) {
  const cle = r.dues ? 'relance_due' : r.date ? 'relance_le' : 'relance_aucune';
  return `<p class="aide">${texteHtml(`fiches_btp.annuaire.solde.${cle}`, { nombre: r.dues, date: r.date ? formatDate(r.date) : '' })}</p>`;
}

/** Affiche le solde du tiers ; relances : module Relances actif et accessible ; ouvrir(url, e) ouvre un lien. */
export async function rendreSolde(corps, { tiers, client = true, relances = false, ouvrir }) {
  corps.innerHTML = `<p class="aide">${texteHtml('reglements_btp.document.chargement')}</p>`;
  const [echeances, reglements, prochaine] = await Promise.all([
    api.echeancesReglement({ tiers, ouvertes: true }),
    api.reglements({ tiers }),
    relances ? api.relances.prochaine({ tiers }).catch(() => null) : null,
  ]);
  const soldes = ['E', 'D'].map((sens) => ({ sens, s: soldeNet(soldeTiers(echeances, sens, aujourdhui()), reglements, sens) }));
  const visibles = soldes.filter(({ s }) => s.pieces.length || !Dz(s.non_pointe).isZero());
  corps.innerHTML = `<div class="page-parametres">${(visibles.length ? visibles : [soldes[client ? 0 : 1]])
    .map(({ sens, s }) => htmlSolde(s, sens, tiers) + (sens === 'E' && prochaine ? htmlRelance(prochaine) : '')).join('')}</div>`;
  corps.querySelectorAll('[data-lien]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); ouvrir(a.getAttribute('href'), e); }));
}

/** Onglet proposé : tiers enregistré, module Règlements actif et accessible. */
export const soldeVisible = (fiche) => fiche.id !== null && fiche.moduleActif(MODULE_FACULTATIF.REGLEMENT) && fiche.acces(MODULE_FACULTATIF.REGLEMENT);
