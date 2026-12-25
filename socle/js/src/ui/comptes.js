// Nom des auteurs (campagne T1223d, Q12) : les tables gardent le code du compte (`cree_par`, `auteur`…), l'interface montre
// le nom. L'application fournit les noms une fois connectée ; un code inconnu (service, import, compte supprimé) reste tel quel.

let noms = new Map();

/** Noms des comptes : [{ code, nom }] ; remplace les précédents. */
export function declarerComptes(comptes) {
  noms = new Map(comptes.filter((c) => c.nom).map((c) => [c.code.toLowerCase(), c.nom]));
}

/** Nom du compte, sinon son code ; chaîne vide sans code. */
export const nomCompte = (code) => (code ? noms.get(String(code).toLowerCase()) ?? String(code) : '');
