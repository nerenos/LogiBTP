// Provenance d'une ligne de vente (campagne T1223d, Q10 : S11-2), calculée et jamais saisie : regroupement de la nature,
// et gestion en stock de l'article pour les fournitures (même partage que la transformation d'un ordre : DAP ou DAC).

export const PROVENANCE = Object.freeze({
  ACHAT: 'ACHAT', STOCK: 'STOCK', SOUS_TRAITANCE: 'SOUS_TRAITANCE', LOCATION: 'LOCATION', ATELIER: 'ATELIER',
});

const PAR_REGROUPEMENT = Object.freeze({ SOUS_TRAITANCE: PROVENANCE.SOUS_TRAITANCE, ENGIN: PROVENANCE.LOCATION, FABRICATION: PROVENANCE.ATELIER });

/**
 * Provenance d'une ligne, ou null (main-d'œuvre, ouvrage, sans nature). `articlesStock` : identifiants des articles gérés
 * en stock ; null (module Stock absent du compte) : achat et stock ne se distinguent pas, rien n'est affirmé.
 */
export function provenanceLigne(regroupement, element, articlesStock) {
  if (regroupement !== 'MATERIAUX') return PAR_REGROUPEMENT[regroupement] ?? null;
  if (!articlesStock) return null;
  return element !== null && articlesStock.has(Number(element)) ? PROVENANCE.STOCK : PROVENANCE.ACHAT;
}
