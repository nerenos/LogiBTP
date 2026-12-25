import { texte } from '@logibtp/socle/dictionnaire';
import { SENS_MARCHE, TYPE_FICHE } from '../codes.js';
import { choisirRattachement } from './selection.js';

/** Marchés de vente qui ont une commande validée : seuls à pouvoir donner une situation ou une facture d'avancement. */
export const marchesFacturables = (refs) => (refs.marches ?? [])
  .filter((m) => (m.sens ?? SENS_MARCHE.VENTE) === SENS_MARCHE.VENTE && (refs.marche_documents ?? []).some((d) => d.mar_id === m.id));

/**
 * Document créé depuis le marché choisi, toutes ses commandes reprises (campagne T1223d, Q20 : une situation ne se crée
 * plus vide) ; résout l'entête créée, ou null si le choix est abandonné. marche : marché déjà connu.
 */
export async function creerDepuisMarche(app, { code, libelle, titre = null, marche = null }) {
  const { structure } = await app.services();
  let id = marche;
  if (!id) {
    const refs = await structure.referentiels();
    const choix = await choisirRattachement({
      type: TYPE_FICHE.MARCHE, titre: titre ?? texte('pages_btp.liste.creation.marche_a_facturer', { type: libelle }), liste: marchesFacturables(refs), refs, obligatoire: true,
    });
    id = choix?.id ?? null;
  }
  return id ? (await structure.documentMarche(id, code)).document : null;
}
