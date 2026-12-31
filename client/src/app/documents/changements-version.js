import { texte, texteHtml } from '@logibtp/socle/dictionnaire';
import { D } from '@logibtp/socle';
import { echapper, formatDate, formatLibre, formatNombre } from '@logibtp/socle/ui';

// Détail d'une entrée de l'historique (GET /documents/{id}/historique/{hisId}/detail) : champs d'entête changés et lignes
// ajoutées, retirées ou modifiées. Le serveur compare et masque les montants : un champ annoncé changé dont les deux
// valeurs manquent est un montant masqué.

const DATES = new Set(['ent_date', 'ent_date_externe', 'ent_date_validite', 'ent_date_besoin', 'ent_date_livraison', 'ent_arc_date',
  'ent_arc_livraison', 'ent_litige_le']);
const MONTANTS = new Set(['ent_total_ht', 'ent_total_tva', 'ent_total_ttc', 'ent_net_a_payer', 'ent_litige_montant']);

const t = (cle, params) => texte(`documents_btp.tracabilite.changements.${cle}`, params);
const absent = (v) => v === null || v === undefined || v === '';

/** Valeur d'un champ d'entête, lisible. */
export function valeurEntete(champ, v) {
  if (absent(v)) return t('vide');
  if (DATES.has(champ)) return formatDate(v);
  if (MONTANTS.has(champ)) return formatNombre(v, 2);
  return String(v);
}

/** Remise en % d'un coefficient (0,9 = 10 %). */
const remise = (coef) => (absent(coef) ? t('vide') : `${formatLibre(D(1).minus(coef).times(100).toString(), 2)} %`);

const COLONNES = [
  ['designation', (v) => (absent(v) ? t('vide') : String(v))],
  ['code', (v) => (absent(v) ? t('vide') : String(v))],
  ['quantite', (v) => (absent(v) ? t('vide') : formatLibre(v))],
  ['unite', (v) => (absent(v) ? t('vide') : String(v))],
  ['prix', (v) => (absent(v) ? t('vide') : formatNombre(v, 2))],
  ['coef_remise', remise],
  ['montant_ht', (v) => (absent(v) ? t('vide') : formatNombre(v, 2))],
];

const nomLigne = (l) => [l.numero, l.designation ?? l.code].filter(Boolean).join(' ');

/** Description d'une ligne ajoutée, retirée ou modifiée. */
export function texteLigne({ avant, apres }) {
  const l = apres ?? avant;
  if (!avant || !apres) {
    const detail = COLONNES.filter(([cle]) => !['designation', 'code'].includes(cle) && !absent(l[cle]) && !(cle === 'coef_remise' && D(l[cle]).eq(1)))
      .map(([cle, lire]) => `${t(`colonnes.${cle}`)} ${lire(l[cle])}`).join(', ');
    return t(apres ? 'ajoutee' : 'retiree', { ligne: nomLigne(l), detail });
  }
  const ecarts = COLONNES.filter(([cle]) => String(avant[cle] ?? '') !== String(apres[cle] ?? ''))
    .map(([cle, lire]) => `${t(`colonnes.${cle}`)} ${lire(avant[cle])} → ${lire(apres[cle])}`);
  // Aucun écart visible sur une ligne annoncée modifiée : seuls des montants masqués ont changé.
  return t('modifiee', { ligne: nomLigne(apres), detail: ecarts.length ? ecarts.join(', ') : t('montants_masques') });
}

const MONTANTS_LIGNE = ['prix', 'coef_remise', 'montant_ht'];

/**
 * Détail sans ses montants, pour qui ne voit pas les montants de vente : retours clients et ordres ne sont masqués qu'à
 * l'écran (documents/montants-vente.js). Les champs et les lignes changés restent annoncés.
 */
export function sansMontants(detail) {
  const entete = (o = {}) => Object.fromEntries(Object.entries(o).map(([cle, v]) => [cle, MONTANTS.has(cle) ? null : v]));
  const ligne = (l) => l && { ...l, ...Object.fromEntries(MONTANTS_LIGNE.map((cle) => [cle, null])) };
  return { ...detail, avant: entete(detail.avant), apres: entete(detail.apres), lignes: (detail.lignes ?? []).map((l) => ({ avant: ligne(l.avant), apres: ligne(l.apres) })) };
}

/** Détail d'une version, en HTML. */
export function changementsHtml(detail) {
  if (!detail?.disponible) return `<p class="aide">${texteHtml('documents_btp.tracabilite.changements.indisponible')}</p>`;
  const champs = detail.champs.map((champ) => {
    const avant = detail.avant[champ];
    const apres = detail.apres[champ];
    const ecart = absent(avant) && absent(apres) ? t('montants_masques') : `${valeurEntete(champ, avant)} → ${valeurEntete(champ, apres)}`;
    return `<li data-champ="${echapper(champ)}"><strong>${texteHtml(`documents_btp.tracabilite.changements.champs.${champ}`)}</strong> : ${echapper(ecart)}</li>`;
  });
  const lignes = detail.lignes.map((l) => `<li data-ligne>${echapper(texteLigne(l))}</li>`);
  if (detail.autres_lignes) lignes.push(`<li class="aide">${texteHtml('documents_btp.tracabilite.changements.autres', { nombre: detail.autres_lignes })}</li>`);
  if (!champs.length && !lignes.length) return `<p class="aide">${texteHtml('documents_btp.tracabilite.changements.aucun')}</p>`;
  return `<ul>${champs.join('')}${lignes.join('')}</ul>`;
}

/**
 * Boutons « détail » du tableau d'historique : la ligne se déplie sous la version, lue à la première ouverture.
 * `lire(hisId)` rend le détail.
 */
export function brancherDetails(zone, lire) {
  zone.querySelectorAll('[data-detail]').forEach((b) => b.addEventListener('click', async () => {
    const ligne = b.closest('tr');
    let detail = ligne.nextElementSibling?.matches('[data-detail-de]') ? ligne.nextElementSibling : null;
    if (detail) {
      detail.hidden = !detail.hidden;
      b.setAttribute('aria-expanded', String(!detail.hidden));
      return;
    }
    detail = document.createElement('tr');
    detail.dataset.detailDe = b.dataset.detail;
    detail.innerHTML = `<td class="trac-changements" colspan="${ligne.children.length}"><p class="aide">${texteHtml('documents_btp.tracabilite.chargement')}</p></td>`;
    ligne.after(detail);
    b.setAttribute('aria-expanded', 'true');
    try { detail.firstElementChild.innerHTML = changementsHtml(await lire(Number(b.dataset.detail))); }
    catch (e) { detail.firstElementChild.innerHTML = `<p class="erreur">${echapper(e.message)}</p>`; }
  }));
}
