// Facturation électronique, onglet « À émettre » (T1223d, S16-6) : factures validées qui ne sont pas encore parties
// (à émettre, envoi différé, échec de l'émission, refus de la plateforme), avec les anomalies trouvées par le contrôle du
// serveur (Btp/FacturesAEmettreFe.cs) et le motif du dernier échec. « Émettre » envoie une pièce sans anomalie bloquante ;
// les autres s'ouvrent pour être complétées. GET /api/facture-electronique/emission/a-emettre.

import { texte, texteHtml, iconeHtml, pluriel } from '@logibtp/socle/dictionnaire';
import { echapper, formatNombre, formatDate } from '@logibtp/socle/ui';
import { NIVEAU_COMPLETUDE } from '@logibtp/facture-electronique';
import { motifErreur } from '@logibtp/facture-electronique/ui';
import { PASTILLE_EMISSION_FE, urlDocument } from '../codes.js';
import { libelleEcartFe } from '../documents/completude-fe.js';

const T = 'facture_electronique_btp.a_emettre';

/** Anomalies d'une pièce : [{ bloquant, libelle }], bloquantes d'abord. */
export function anomaliesFe(piece) {
  const un = (emission) => (e) => {
    const bloquant = e.niveau === NIVEAU_COMPLETUDE.BLOQUANT;
    const libelle = libelleEcartFe(e, emission);
    return { bloquant, libelle: e.ligne ? texte(`${T}.anomalie_ligne`, { libelle, ligne: e.ligne }) : libelle };
  };
  return [...(piece.completude ?? []).map(un(false)), ...(piece.emission ?? []).map(un(true))].sort((a, b) => Number(b.bloquant) - Number(a.bloquant));
}

/** Pièce prête à partir : émettable et sans anomalie bloquante. */
export const pretePourEmission = (piece) => Boolean(piece.emettable) && !anomaliesFe(piece).some((a) => a.bloquant);

function anomaliesHtml(piece) {
  const anomalies = anomaliesFe(piece);
  const lignes = anomalies.map((a) => `<li class="${a.bloquant ? 'bloquant' : 'avertissement'}">${iconeHtml(a.bloquant ? 'erreur' : 'fe_avertissement')} ${echapper(a.libelle)}</li>`);
  if (!anomalies.some((a) => a.bloquant) && piece.erreur) lignes.unshift(`<li class="bloquant">${iconeHtml('erreur')} ${echapper(motifErreur(piece.erreur))}</li>`);
  return lignes.length ? `<ul class="liste-anomalies-fe">${lignes.join('')}</ul>` : `${iconeHtml('fe_verifier')} ${texteHtml(`${T}.aucune_anomalie`)}`;
}

/** Tableau des factures à émettre (vide : message). */
export function aEmettreFeHtml(pieces, { peutModifier = false } = {}) {
  if (!pieces?.length) return `<p class="aide" data-a-emettre-vide>${texteHtml(`${T}.aucune`)}</p>`;
  const lignes = pieces.map((p) => `<tr data-piece="${p.id}">
      <td><a href="${echapper(urlDocument(p.id))}" data-ouvrir-piece="${p.id}">${echapper(p.numero ?? texte('facture_electronique_btp.element_document', { id: p.id }))}</a></td>
      <td>${echapper(formatDate(p.date))}</td><td>${echapper(p.tiers ?? '')}</td><td class="nombre">${formatNombre(p.ttc, 2)}</td>
      <td><span class="pastille" data-etat="${echapper(p.pastille)}">${texteHtml(`document_btp.page.envoi_fe.pastilles.${p.pastille}`)}</span></td>
      <td>${anomaliesHtml(p)}</td>
      <td class="cellule-boutons">${peutModifier && pretePourEmission(p)
        ? `<button type="button" data-emettre="${p.id}" title="${texteHtml(`${T}.emettre_aide`)}">${iconeHtml('facture_electronique_btp_envoyer_encaissee')} ${texteHtml('document_btp.page.envoi_fe.emettre')}</button>` : ''}</td></tr>`).join('');
  const entete = (c) => `<th>${texteHtml(`${T}.colonnes.${c}`)}</th>`;
  return `<table class="tableau-compact" data-a-emettre><thead><tr>${['piece', 'date', 'tiers', 'ttc', 'etat', 'anomalies'].map(entete).join('')}<th></th></tr></thead><tbody>${lignes}</tbody></table>`;
}

/** Onglet « À émettre ». options : { api: { lire, emettre }, peutModifier, confirmer, message, erreur, ouvrirPiece }. */
export class ListeAEmettreFe {
  constructor(zone, options) {
    this.zone = zone;
    this.options = options;
    this.pieces = [];
  }

  async charger() {
    try {
      this.pieces = (await this.options.api.lire()) ?? [];
    } catch (x) {
      this.options.erreur(x);
      this.pieces = [];
    }
    this.afficher();
  }

  afficher() {
    const pretes = this.pieces.filter(pretePourEmission).length;
    const resume = this.pieces.length
      ? `<p data-resume>${echapper(texte(`${T}.resume`, { pretes: pluriel(`${T}.pretes`, pretes), a_completer: pluriel(`${T}.a_completer`, this.pieces.length - pretes) }))}</p>` : '';
    this.zone.innerHTML = `<p class="aide">${texteHtml(`${T}.aide`)}</p>${resume}${aEmettreFeHtml(this.pieces, { peutModifier: this.options.peutModifier })}`;
    this.zone.querySelectorAll('[data-ouvrir-piece]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      this.options.ouvrirPiece(Number(a.dataset.ouvrirPiece), e.ctrlKey || e.metaKey);
    }));
    this.zone.querySelectorAll('[data-emettre]').forEach((b) => b.addEventListener('click', () => this.emettre(Number(b.dataset.emettre))));
  }

  async emettre(id) {
    const piece = this.pieces.find((p) => p.id === id);
    if (!piece || !await this.options.confirmer(texte(`${T}.confirmer`, { numero: piece.numero ?? id }))) return;
    try {
      const etat = await this.options.api.emettre(id);
      const enErreur = etat?.pastille === PASTILLE_EMISSION_FE.ERREUR;
      this.options.message(texte(`${T}.${enErreur ? 'non_partie' : 'partie'}`, { numero: piece.numero ?? id }), enErreur ? 'avertissement' : 'succes');
    } catch (x) {
      this.options.erreur(x);
    }
    await this.charger();
  }
}
