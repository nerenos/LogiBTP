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
