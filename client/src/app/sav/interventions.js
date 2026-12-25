import { texteHtml, iconeHtml } from '@logibtp/socle/dictionnaire';
import { echapper, formatDate } from '@logibtp/socle/ui';
import { TYPE_DOCUMENT, urlDocument } from '../codes.js';
import { api } from '../api.js';

// Module SAV : interventions (demandes et comptes rendus du terrain), dans la fiche d'un équipement et dans l'onglet « SAV »
// de la fiche client (campagne T1223d, Q8).

/** Tableau des interventions ({ ent_id, numero, objet, le, constat, travaux, terminee } ; terminee null : demandée). */
export function tableauInterventions(interventions) {
  if (!interventions.length) return `<p class="aide">${texteHtml('sav_btp.equipement.aucune_intervention')}</p>`;
  return `<table class="tableau-compact"><thead><tr>${['int_date', 'int_ordre', 'int_constat', 'int_travaux', 'int_suite'].map((c) => `<th>${texteHtml(`sav_btp.equipement.${c}`)}</th>`).join('')}</tr></thead><tbody>
    ${interventions.map((i) => `<tr><td>${formatDate(i.le)}</td><td><a href="${urlDocument(i.ent_id)}" data-url>${echapper(i.numero ?? `#${i.ent_id}`)}</a> ${echapper(i.objet ?? '')}</td><td>${echapper(i.constat ?? '')}</td><td>${echapper(i.travaux ?? '')}</td>
      <td>${texteHtml(i.terminee === null ? 'sav_btp.equipement.int_demandee' : i.terminee ? 'sav_btp.equipement.int_terminee' : 'sav_btp.equipement.int_a_reprendre')}</td></tr>`).join('')}
  </tbody></table>`;
}

const tableauEquipements = (l) => (l.length ? `<table class="tableau-compact"><thead><tr>${['numero', 'article', 'chantier', 'pose', 'fin_calculee'].map((c) => `<th>${texteHtml(`sav_btp.equipement.${c}`)}</th>`).join('')}<th></th></tr></thead><tbody>
  ${l.map((e) => `<tr><td><a href="/sav/equipement/${e.id}" data-url>${echapper(e.numero)}</a></td><td>${echapper(e.libelle || e.description?.article_libelle || '')}</td><td>${echapper(e.description?.lieu_libelle ?? '')}</td>
    <td>${formatDate(e.pose)}</td><td>${formatDate(e.garantie?.fin)}</td><td>${texteHtml(`sav_btp.etats.${e.etat}`)}</td></tr>`).join('')}</tbody></table>`
  : `<p class="aide">${texteHtml('sav_btp.client.aucun_equipement')}</p>`);

/** Onglet « SAV » d'un client : ses interventions, ses équipements installés, création d'une intervention (`creer`). */
export async function rendreSavClient(corps, { tiers, creer, ouvrir }) {
  const [interventions, equipements] = await Promise.all([api.sav.interventionsTiers(tiers), api.sav.equipements({ tiers })]);
  corps.innerHTML = `<section><div class="entete-page"><h3>${texteHtml('sav_btp.equipement.interventions')}</h3>
      ${creer ? `<a href="/document/nouveau?type=${TYPE_DOCUMENT.E_SAV}" data-url title="${texteHtml('navigation_btp.menus.execution.ordres_sav.creation')}">${iconeHtml('ajouter')} ${texteHtml('navigation_btp.menus.execution.ordres_sav.creation')}</a>` : ''}</div>
      ${tableauInterventions(interventions)}</section>
    <section><h3>${texteHtml('navigation_btp.menus.sav.sav_equipements.libelle')}</h3>${tableauEquipements(equipements)}</section>`;
  corps.querySelectorAll('[data-url]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); ouvrir(a.getAttribute('href'), e); }));
}
