// Réponse de l'enregistrement d'un document (PUT /api/documents/{id}) appliquée au contenu de l'éditeur : entête du
// serveur et identifiants définitifs des lignes, métrés, variables et ventilations (identifiants provisoires négatifs
// du client remplacés). Commun à l'enregistrement direct et à l'envoi d'une saisie faite hors ligne.

import { TL } from '@logibtp/document';

/** Champs d'identité de l'entête repris du serveur quand la saisie a continué depuis l'envoi. */
const IDENTITE = ['ent_id', 'ent_numero', 'ent_version', 'ent_groupe_id', 'ent_indice', 'ent_std_id', 'ent_modifie_le', 'ent_modifie_par', 'ent_version_calcul'];

/** Correspondance d'un identifiant (inconnu : inchangé). */
export const correspondre = (table, id) => (id === null || id === undefined ? id : table?.[id] ?? id);

/**
 * Applique la réponse au brouillon `d` (Immer) ; `identiteSeule` : l'entête saisi depuis l'envoi est gardé, seuls ses
 * champs d'identité (numéro, version…) sont repris. Renvoie la fonction de correspondance des lignes, avec celle des
 * métrés (`metre`).
 */
export function appliquerReponse(d, rep, { identiteSeule = false } = {}) {
  const serveur = rep.document.document;
  if (identiteSeule) for (const k of IDENTITE) d.document[k] = serveur[k];
  else d.document = serveur;
  const cl = rep.correspondance_lignes ?? {};
  const { metres: cm = {}, variables: cv = {}, ventilations: cf = {} } = rep.correspondances ?? {};
  const map = correspondre;
  for (const l of d.lignes) {
    l.lig_id = map(cl, l.lig_id);
    l.lig_parent_id = map(cl, l.lig_parent_id);
    l.lig_st_depuis_id = map(cl, l.lig_st_depuis_id);
    l.lig_variante_de_id = map(cl, l.lig_variante_de_id);
    l.lig_pied_base_id = map(cl, l.lig_pied_base_id);
    l.lig_mtr_id = map(cm, l.lig_mtr_id);
    l.lig_ent_id = d.document.ent_id;
  }
  for (const m of d.metres) { m.mtr_id = map(cm, m.mtr_id); m.mtr_lig_id = map(cl, m.mtr_lig_id); }
  for (const v of d.variables) { v.var_id = map(cv, v.var_id); v.var_lig_id = map(cl, v.var_lig_id); v.var_mtr_id = map(cm, v.var_mtr_id); }
  for (const k of d.ventilations ?? []) {
    k.vfr_id = map(cf, k.vfr_id);
    k.vfr_source_lig_id = map(cl, k.vfr_source_lig_id);
    k.vfr_lig_id = map(cl, k.vfr_lig_id);
    k.vfr_ent_id = d.document.ent_id;
  }
  if (!identiteSeule) reprendreLignesSysteme(d, rep.document.lignes ?? []);
  return Object.assign((id) => map(cl, id), { metre: (id) => map(cm, id) });
}

/** Ligne posée par le serveur au pied d'une pièce de marché : retenue, poste, acompte, révision (PostesMarche.Marqueur). */
const estSysteme = (l) => Boolean(l.lig_proprietes?.poste_marche);

/** Champs d'une ligne système décidés par le serveur. */
const CHAMPS_SYSTEME = ['lig_tyl_id', 'lig_libelle_html', 'lig_pied_mode', 'lig_pied_base', 'lig_pied_sens', 'lig_pied_valeur', 'lig_pied_retenue'];

/**
 * Lignes système que le serveur vient d'ajouter, de mettre à jour ou de retirer (retenue, acompte déduit selon
 * l'avancement enregistré), avec la ligne de TVA qu'il pose devant elles : la grille et le net à payer sont alors ceux de
 * la pièce enregistrée. Les autres lignes ne sont pas touchées, hors leur ordre.
 */
function reprendreLignesSysteme(d, serveur) {
  if (!serveur.some(estSysteme) && !d.lignes.some(estSysteme)) return;
  const parId = new Map(serveur.map((l) => [l.lig_id, l]));
  d.lignes = d.lignes.filter((l) => !estSysteme(l) || parId.has(l.lig_id));
  for (const l of d.lignes) {
    const s = parId.get(l.lig_id);
    if (!s) continue;
    l.lig_ordre = s.lig_ordre;
    if (estSysteme(s)) for (const k of CHAMPS_SYSTEME) l[k] = s[k];
  }
  const presentes = new Set(d.lignes.map((l) => l.lig_id));
  const aTva = d.lignes.some((l) => l.lig_tyl_id === TL.TVA);
  d.lignes.push(...serveur.filter((l) => !presentes.has(l.lig_id) && (estSysteme(l) || (l.lig_tyl_id === TL.TVA && !aTva))));
}
