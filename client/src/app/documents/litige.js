import { texte, texteHtml, iconeHtml } from '@logibtp/socle/dictionnaire';
import { echapper, formatDate, formatNombre, lireNombre, ouvrirDialogue, confirmer } from '@logibtp/socle/ui';
import { ACTION_DROIT } from '@logibtp/socle';
import { STATUTS_HORS_VIGUEUR } from '@logibtp/document';
import { api } from '../api.js';
import { SUJET_FENETRE, TYPES_LITIGE } from '../codes.js';

// Facture fournisseur ou de sous-traitance contestée (T1231a, M8) : bandeau de la pièce, actions « Contester » (motif
// obligatoire, montant facultatif) et « Lever le litige ». Le serveur refuse le paiement tant que le litige est posé.

const t = (cle, params) => texte(`document_btp.litige.${cle}`, params);

/** Actions permises : facture reçue enregistrée, droit MODIFIER (contrôlé aussi par le serveur). */
export function actionsLitige({ definition, document, statut }) {
  const ouverte = TYPES_LITIGE.includes(definition.type?.tyd_code) && document.ent_id > 0 && (definition.droits ?? []).includes(ACTION_DROIT.MODIFIER);
  const enLitige = Boolean(document.ent_litige_le);
  return { contester: ouverte && (enLitige || !STATUTS_HORS_VIGUEUR.includes(statut)), lever: ouverte && enLitige };
}

/** Bandeau « en litige » ; vide sans litige. */
export function bandeauLitigeHtml(d) {
  if (!d.ent_litige_le) return '';
  const montant = d.ent_litige_montant === null || d.ent_litige_montant === undefined ? '' : ` ${texteHtml('document_btp.litige.montant_conteste', { montant: formatNombre(d.ent_litige_montant, 2) })}`;
  return `<span class="mention-litige">${iconeHtml('avertissement')} <strong>${texteHtml('document_btp.litige.titre')}</strong>
    ${echapper(t('depuis', { date: formatDate(d.ent_litige_le), par: d.ent_litige_par ?? '', motif: d.ent_litige_motif ?? '' }))}${montant}</span>`;
}

/** Bandeau et entrées du menu de la page document. */
export function rendreLitige(page, statut) {
  const { definition, saisie } = page.editeur;
  const actions = actionsLitige({ definition, document: saisie.document, statut });
  page.$('[data-action="litige"]').hidden = !actions.contester;
  page.$('[data-action="lever-litige"]').hidden = !actions.lever;
  const zone = page.$('.document-litige');
  zone.innerHTML = bandeauLitigeHtml(saisie.document);
  zone.hidden = !saisie.document.ent_litige_le;
}

async function appliquer(page, demande, succes) {
  const d = page.editeur.saisie.document;
  // Champs tenus par le serveur : reportés sur la pièce affichée sans la marquer modifiée.
  Object.assign(d, await api.litigeDocument(d.ent_id, demande));
  page.tracabiliteCle = null;
  page.app.publier(SUJET_FENETRE.ENREGISTRE, { ids: [d.ent_id] });
  page.app.message(t(succes), 'succes');
  rendreLitige(page, page.editeur.definition.statuts?.find((s) => s.std_id === d.ent_std_id)?.std_code);
  if (page.disposition?.p.onglet === 'suivi') page.afficherTracabilite();
}

/** Fenêtre « Contester la facture » (aussi pour corriger le motif ou le montant d'un litige posé). */
export async function contester(page) {
  const d = page.editeur.saisie.document;
  const r = await ouvrirDialogue({
    titre: t('contester'),
    html: `<p class="aide">${texteHtml('document_btp.litige.aide')}</p><div class="formulaire">
      <label class="large">${texteHtml('document_btp.litige.motif')} <textarea data-motif rows="3" maxlength="500">${echapper(d.ent_litige_motif ?? '')}</textarea></label>
      <label>${texteHtml('document_btp.litige.montant')} <input data-montant size="12" inputmode="decimal" value="${echapper(formatNombre(d.ent_litige_montant, 2))}"></label></div>`,
    boutons: [{ libelle: texte('commun.annuler'), valeur: null }, {
      libelle: t('valider'), principal: true,
      valeur: (f) => ({ conteste: true, motif: f.querySelector('[data-motif]').value.trim(), montant: lireNombre(f.querySelector('[data-montant]').value) ?? null }),
    }],
  });
  if (!r) return;
  if (!r.motif) { page.app.message(t('motif_obligatoire'), 'avertissement'); return; }
  await appliquer(page, r, 'pose');
}

export async function leverLitige(page) {
  if (!await confirmer(t('lever_confirmer'), { ok: t('lever') })) return;
  await appliquer(page, { conteste: false }, 'leve');
}
