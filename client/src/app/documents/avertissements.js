import { texte, texteHtml, pluriel } from '@logibtp/socle/dictionnaire';
import { api } from '../api.js';
import { confirmer, echapper } from '@logibtp/socle/ui';
import { margeHtml } from './marge-affichee.js';

/**
 * Avertissements de gestion avant une action (CONCEPTION-REGLES-DOCUMENTS.md, lot 6) : VALIDER (total nul, référence
 * externe en double, quantité dépassée, remise, marge, encours, prix d'achat) ou TRANSFORMER (validité dépassée,
 * document rejeté). Rien à signaler, ou contrôle indisponible : on poursuit ; sinon l'utilisateur choisit.
 * marge : marge nette rappelée au-dessus des avertissements (margeAffichee) ; la fenêtre s'ouvre alors toujours.
 */
export async function confirmerAvertissements(entId, action, verbe, { marge = null, precision = 2 } = {}) {
  let liste = [];
  try {
    liste = await api.avertissements(entId, action);
  } catch {
    if (!marge) return true;
  }
  const rappel = marge ? `<p class="dialogue-message">${texteHtml('document_btp.panneaux.marge_nette')} : <strong>${margeHtml(marge, precision)}</strong></p>` : '';
  if (!liste?.length) return marge ? await confirmer('', { titre: texte('documents_btp.avertissements.confirmation', { verbe }), html: rappel, ok: verbe }) : true;
  // Un élément par point (I5), titre « n points à vérifier ».
  return await confirmer('', {
    titre: pluriel('documents_btp.avertissements.points', liste.length, { nombre: liste.length }),
    html: `${rappel}<ul class="liste-avertissements">${liste.map((m) => `<li>${echapper(m.message)}</li>`).join('')}</ul>
      <p class="dialogue-message">${texteHtml('documents_btp.avertissements.question', { verbe })}</p>`,
    ok: verbe,
  });
}
