// Dépôt de travail du poste (campagne T1223d, D13) : le dernier dépôt choisi dans l'approvisionnement ou l'état de stock
// est repris à l'ouverture suivante. Préférence d'affichage : localStorage, jamais en base.

const CLE = 'logibtp.stockDepot';

/** Dépôt à ouvrir parmi `lieux` : le dernier choisi s'il existe encore, sinon le premier dépôt ; null sans dépôt. */
export function depotOuvert(lieux) {
  let garde = null;
  try { garde = Number(localStorage.getItem(CLE)) || null; } catch { /* stockage indisponible */ }
  const depots = lieux.filter((l) => l.depot);
  return (depots.find((l) => l.id === garde) ?? depots[0])?.id ?? null;
}

/** Garde le dépôt choisi ; un chantier n'est pas un dépôt de travail. */
export function garderDepot(lieux, id) {
  if (!lieux.find((l) => l.id === id)?.depot) return;
  try { localStorage.setItem(CLE, String(id)); } catch { /* stockage indisponible */ }
}
