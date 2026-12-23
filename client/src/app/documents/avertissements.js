import { texte, texteHtml, pluriel } from '@logibtp/socle/dictionnaire';
import { api } from '../api.js';
import { confirmer, echapper, formatNombre } from '@logibtp/socle/ui';
import { estFamilleAchat } from '@logibtp/document';
import { TYPE_DOCUMENT } from '../codes.js';
import { margeHtml } from './marge-affichee.js';

/**
 * Avertissements de gestion avant une action (CONCEPTION-REGLES-DOCUMENTS.md, lot 6) : VALIDER (total nul, référence
 * externe en double, quantité dépassée, remise, marge, encours, prix d'achat) ou TRANSFORMER (validité dépassée,
 * document rejeté). Rien à signaler, ou contrôle indisponible : on poursuit ; sinon l'utilisateur choisit.
 * marge : marge nette rappelée au-dessus des avertissements (margeAffichee) ; la fenêtre s'ouvre alors toujours.
 * resume : lignes de texte rappelées en tête (pièce d'achat : tiers, montant HT, effet de la validation, T1223a lot 11) ;
 * la fenêtre s'ouvre alors toujours.
 */
export async function confirmerAvertissements(entId, action, verbe, { marge = null, precision = 2, resume = null } = {}) {
  let liste = [];
  const toujours = Boolean(marge || resume?.length);
  try {
    liste = await api.avertissements(entId, action);
  } catch {
    if (!toujours) return true;
  }
  const rappel = (resume?.length ? `<ul class="dialogue-message">${resume.map((t) => `<li>${echapper(t)}</li>`).join('')}</ul>` : '')
    + (marge ? `<p class="dialogue-message">${texteHtml('document_btp.panneaux.marge_nette')} : <strong>${margeHtml(marge, precision)}</strong></p>` : '');
  if (!liste?.length) return toujours ? await confirmer('', { titre: texte('documents_btp.avertissements.confirmation', { verbe }), html: rappel, ok: verbe }) : true;
  // Un élément par point (I5), titre « n points à vérifier ».
  return await confirmer('', {
    titre: pluriel('documents_btp.avertissements.points', liste.length, { nombre: liste.length }),
    html: `${rappel}<ul class="liste-avertissements">${liste.map((m) => `<li>${echapper(m.message)}</li>`).join('')}</ul>
      <p class="dialogue-message">${texteHtml('documents_btp.avertissements.question', { verbe })}</p>`,
    ok: verbe,
  });
}

/**
 * Rappel de la validation d'une pièce d'achat ou de sous-traitance (T1223a, lot 11, Q24) : fournisseur, montant HT et
 * effet de la validation (commande : transmise au fournisseur) ; sans la marge. Autre famille : null.
 */
export function resumeValidationAchat({ famille, code, tiers, totalHt, precision = 2 }) {
  if (!estFamilleAchat(famille)) return null;
  const effet = EFFETS_VALIDATION_ACHAT.includes(code) ? `effet_${code}` : 'effet';
  return [
    texte('documents_btp.avertissements.achat.tiers', { tiers: tiers || texte('documents_btp.avertissements.achat.sans_tiers') }),
    texte('documents_btp.avertissements.achat.montant', { montant: formatNombre(totalHt ?? 0, precision) }),
    texte(`documents_btp.avertissements.achat.${effet}`),
  ];
}

/** Types d'achat dont la validation a un effet propre décrit (sinon l'effet générique). */
const EFFETS_VALIDATION_ACHAT = Object.freeze([TYPE_DOCUMENT.A_COMMANDE, TYPE_DOCUMENT.T_COMMANDE, TYPE_DOCUMENT.A_RECEPTION, TYPE_DOCUMENT.A_FACTURE]);
