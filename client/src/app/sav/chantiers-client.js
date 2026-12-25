import { estFerme } from '../structure/selection.js';

/**
 * Chantiers proposés pour un équipement (T1223d, S14-2) : ceux du client choisi, sinon tous ; le chantier déjà retenu
 * reste proposé. Les chantiers clos et les chantiers techniques (sans client) ne le sont pas.
 */
export function chantiersDuClient(chantiers, client, retenu = null) {
  const ouverts = chantiers.filter((c) => c.id === retenu || (c.tiers_id && !estFerme(c.statut)));
  const siens = client ? ouverts.filter((c) => c.id === retenu || c.tiers_id === client) : ouverts;
  return [...siens].sort((a, b) => a.code.localeCompare(b.code));
}

/** Client d'un chantier ({ id, nom }), repris sur l'équipement ou l'intervention quand aucun n'est choisi (T1225a, N3). */
export function clientDuChantier(chantiers, id) {
  const c = chantiers.find((x) => x.id === Number(id));
  return c?.tiers_id ? { id: c.tiers_id, nom: c.tiers_nom ?? String(c.tiers_id) } : null;
}
