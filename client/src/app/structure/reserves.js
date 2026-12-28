import { texte, texteHtml, iconeHtml } from '@logibtp/socle/dictionnaire';
import { echapper, formatJour, ouvrirDialogue, activerDates, confirmer } from '@logibtp/socle/ui';
import { aujourdhui } from '@logibtp/socle';
import { api } from '../api.js';
import { champIndividuPoste, POSTE } from '../annuaire/choix.js';
import { ETAT_RESERVE, TYPE_FICHE, urlDocument, urlFiche } from '../codes.js';

// Réception et réserves d'un marché, vues aussi de son chantier (campagne B1226B, M55 et M56) : réserves du bureau (texte,
// délai, responsable, tâche du CRM créée par le serveur) et réserves signées sur le terrain, dans une seule liste.

const cle = 'structure_btp.reserves';

/** Réserve ouverte dont le délai est dépassé. */
export const enRetard = (r, jour = aujourdhui()) => r.etat === ETAT_RESERVE.OUVERTE && Boolean(r.echeance) && r.echeance < jour;

/** Tableau des réserves ; avecMarche : colonne du marché (fiche du chantier). */
export function htmlReserves(reserves, { avecMarche = false, jour = aujourdhui(), receptions = [] } = {}) {
  // Marché reçu « avec réserves » sans détail : ne pas dire qu'il n'y en a aucune (B1227B).
  if (!reserves.length) return `<p class="aide">${texteHtml(`${cle}.${receptions.some((m) => m.reserves && !m.levees_le) ? 'aucune_detaillee' : 'aucune'}`)}</p>`;
  const etat = (r) => (r.etat === ETAT_RESERVE.LEVEE
    ? `${iconeHtml('execution_btp_reserve_levee')} ${texteHtml(`${cle}.levee`, { date: formatJour(r.levee_le), par: r.levee_par ?? '' })}${r.commentaire ? `<br><small class="aide">${echapper(r.commentaire)}</small>` : ''}`
    : `${iconeHtml('execution_btp_reserve_ouverte')} ${enRetard(r, jour) ? `<span class="erreur">${texteHtml(`${cle}.en_retard`)}</span>` : texteHtml(`${cle}.ouverte`)}`);
  return `<div class="tableau-defilant"><table class="tableau-compact"><thead><tr><th>${texteHtml(`${cle}.reserve`)}</th>${avecMarche ? `<th>${texteHtml(`${cle}.marche`)}</th>` : ''}<th>${texteHtml(`${cle}.recue`)}</th>
    <th>${texteHtml(`${cle}.delai`)}</th><th>${texteHtml(`${cle}.responsable`)}</th><th>${texteHtml(`${cle}.etat`)}</th><th></th></tr></thead><tbody>
    ${reserves.map((r) => `<tr><td>${echapper(r.libelle)}${r.ent_id ? `<br><small class="aide"><a href="${urlDocument(r.ent_id)}">${texteHtml(`${cle}.terrain`, { ordre: r.ordre ?? `#${r.ent_id}` })}</a></small>` : ''}</td>
      ${avecMarche ? `<td>${r.marche ? `<a href="${urlFiche(TYPE_FICHE.MARCHE, r.marche_id)}">${echapper(r.marche)}</a>` : ''}</td>` : ''}
      <td>${formatJour(r.recue_le)}</td><td>${formatJour(r.echeance)}</td><td>${echapper(r.responsable ?? '')}</td><td>${etat(r)}</td>
      <td>${r.etat === ETAT_RESERVE.OUVERTE ? `<button type="button" data-lever="${r.id}">${texteHtml(`${cle}.lever`)}</button>${r.ent_id ? '' : ` <button type="button" class="bouton-icone" data-supprimer="${r.id}" title="${texteHtml(`${cle}.supprimer`)}" aria-label="${texteHtml(`${cle}.supprimer`)}">${iconeHtml('supprimer')}</button>`}` : ''}</td></tr>`).join('')}
    </tbody></table></div>`;
}

/** Réceptions des marchés d'un chantier. */
export function htmlReceptions(receptions) {
  if (!receptions.length) return `<p class="aide">${texteHtml(`${cle}.sans_marche`)}</p>`;
  const etat = (m) => (!m.reception ? texteHtml(`${cle}.non_recu`)
    : `${texteHtml(`${cle}.recu`, { date: formatJour(m.reception) })} · ${!m.reserves ? texteHtml(`${cle}.sans_reserve`) : m.levees_le ? texteHtml(`${cle}.levees`, { date: formatJour(m.levees_le) }) : texteHtml(`${cle}.avec_reserves`)}`);
  return `<ul class="liste-simple">${receptions.map((m) => `<li><a href="${urlFiche(TYPE_FICHE.MARCHE, m.id)}">${echapper(m.code)}</a> ${echapper(m.libelle ?? '')} : ${etat(m)}</li>`).join('')}</ul>`;
}

/** Fenêtre d'ajout : { libelle, echeance, responsable_id }, ou null. Refus du serveur : rouverte avec la saisie. */
function demanderReserve(saisie = {}) {
  const responsable = champIndividuPoste({ poste: POSTE.CONDUCTEUR, valeur: saisie.responsable_id ?? null, libelle: saisie.responsable ?? '', titre: texte(`${cle}.responsable_aide`) });
  return ouvrirDialogue({
    titre: texte(`${cle}.ajouter_titre`), focus: '[data-libelle]',
    html: `<div class="grille-champs"><label class="large">${texteHtml(`${cle}.reserve`)} <textarea data-libelle rows="3"></textarea></label>
      <label>${texteHtml(`${cle}.delai`)} <input type="date" data-avenir data-echeance value="${echapper(saisie.echeance ?? '')}"></label>
      <label>${texteHtml(`${cle}.responsable`)} <span data-responsable></span></label></div><p class="aide">${texteHtml(`${cle}.tache_aide`)}</p>`,
    boutons: [{ libelle: texte('commun.annuler'), valeur: null }, {
      libelle: texte(`${cle}.ajouter`), principal: true,
      valeur: (d) => ({
        libelle: d.querySelector('[data-libelle]').value.trim(), echeance: d.querySelector('[data-echeance]').value || null,
        responsable_id: responsable.valeurIndividu, responsable: responsable.querySelector('input').value,
      }),
    }],
    construire: (d) => {
      const libelle = d.querySelector('[data-libelle]');
      const ajouter = d.querySelector('.principal');
      libelle.value = saisie.libelle ?? '';
      const maj = () => { ajouter.disabled = !libelle.value.trim(); };
      libelle.addEventListener('input', maj);
      maj();
      d.querySelector('[data-responsable]').replaceWith(responsable);
      activerDates(d);
    },
  });
}

/** Fenêtre de levée : { le, commentaire }, ou null. */
function demanderLevee(reserve) {
  return ouvrirDialogue({
    titre: texte(`${cle}.lever_titre`), message: reserve.libelle,
    html: `<div class="grille-champs"><label>${texteHtml(`${cle}.levee_le`)} <input type="date" data-le value="${aujourdhui()}"></label>
      <label class="large">${texteHtml(`${cle}.commentaire`)} <input data-commentaire></label></div>`,
    boutons: [{ libelle: texte('commun.annuler'), valeur: null }, {
      libelle: texte(`${cle}.lever`), principal: true,
      valeur: (d) => ({ le: d.querySelector('[data-le]').value || null, commentaire: d.querySelector('[data-commentaire]').value.trim() || null }),
    }],
    construire: (d) => activerDates(d),
  });
}

/** Boutons « Lever » et « Supprimer » de la liste ; surChange : l'appelant relit ce qu'il montre. */
function brancher(zone, reserves, { message, surChange }) {
  const reserve = (id) => reserves.find((r) => r.id === Number(id));
  const agir = async (action, dit) => {
    try { await action(); message(texte(dit), 'succes'); await surChange(); } catch (e) { message(e.message, 'erreur'); }
  };
  zone.querySelectorAll('[data-lever]').forEach((b) => b.addEventListener('click', async () => {
    const r = reserve(b.dataset.lever);
    const levee = await demanderLevee(r);
    if (levee) await agir(() => api.leverReserve(r.marche_id, r.id, levee), `${cle}.levee_faite`);
  }));
  zone.querySelectorAll('[data-supprimer]').forEach((b) => b.addEventListener('click', async () => {
    const r = reserve(b.dataset.supprimer);
    if (await confirmer(texte(`${cle}.supprimer_confirmer`, { reserve: r.libelle }))) await agir(() => api.supprimerReserve(r.marche_id, r.id), `${cle}.supprimee`);
  }));
}

/** Réserves d'un marché, dans son onglet Retenue ; l'ajout attend la date de réception. */
export async function rendreReserves(zone, { marche, receptionne, message, surChange }) {
  const { reserves } = await api.reservesMarche(marche);
  zone.innerHTML = `<h4>${texteHtml(`${cle}.titre`)}</h4>${htmlReserves(reserves)}
    <p class="ligne"><button type="button" data-ajouter ${receptionne ? '' : 'disabled'}>${iconeHtml('ajouter')} ${texteHtml(`${cle}.ajouter`)}</button>${receptionne ? '' : ` <small class="aide">${texteHtml(`${cle}.reception_dabord`)}</small>`}</p>`;
  brancher(zone, reserves, { message, surChange });
  let saisie = {};
  zone.querySelector('[data-ajouter]').addEventListener('click', async () => {
    const r = await demanderReserve(saisie);
    if (!r) return;
    saisie = r;
    try {
      await api.ajouterReserve(marche, { libelle: r.libelle, echeance: r.echeance, responsable_id: r.responsable_id });
      message(texte(`${cle}.ajoutee`), 'succes');
      await surChange();
    } catch (e) { message(e.message, 'erreur'); }
  });
}

/** Onglet « Réception » du chantier : réceptions de ses marchés, puis leurs réserves. */
export async function rendreReceptionChantier(zone, { chantier, message }) {
  const { receptions, reserves } = await api.reservesChantier(chantier);
  zone.innerHTML = `<h3>${texteHtml(`${cle}.receptions`)}</h3>${htmlReceptions(receptions)}<h3>${texteHtml(`${cle}.titre`)}</h3>${htmlReserves(reserves, { avecMarche: true, receptions })}
    <p class="aide">${texteHtml(`${cle}.chantier_aide`)}</p>`;
  brancher(zone, reserves, { message, surChange: () => rendreReceptionChantier(zone, { chantier, message }) });
}
