import { texte, texteHtml } from '@logibtp/socle/dictionnaire';
import { echapper, creerCombo } from '@logibtp/socle/ui';
import { ERREUR_ANNUAIRE } from '../src/codes.js';
import { dialogue } from './coordonnees.js';
import { CIVILITES } from './selection.js';

// Contact créé à la volée pour un tiers (entête d'un document, intervenants) : même modèle que le tiers provisoire —
// saisie courte, individus de même nom proposés avant la création (déjà contact du tiers, ou à rattacher), puis
// rattachement au tiers avec son e-mail et son téléphone.

const ligneIndividu = (i) => `<b>${echapper(i.nom_complet)}</b> <small class="aide">${echapper([i.personnes, i.email, i.telephone].filter(Boolean).join(' · '))}</small>`
  + (i.rattache ? ` <span class="annuaire-provisoire">${texteHtml('annuaire.contact_rapide.deja_contact')}</span>` : '');

/**
 * Nouveau contact du tiers perId (libellé : tiers) : civilité, prénom, nom, fonction, e-mail, téléphone. Résout avec
 * le rattachement choisi ou créé ({ rat_id, ind_id, individu, fonction, coordonnees… }), ou null.
 */
export async function creerContactRapide({ annuaire, perId, tiers = '', nom = '' }) {
  const d = dialogue(texte('annuaire.contact_rapide.titre', { tiers }), `<form class="annuaire-provisoire-saisie annuaire-contact-saisie">
      <label>${texteHtml('annuaire.contact_rapide.civilite')} <span data-civilite></span></label>
      <label>${texteHtml('annuaire.selection.prenom')} <input data-n="prenom" autocomplete="off"></label>
      <label>${texteHtml('annuaire.selection.nom')} <input data-n="nom" value="${echapper(nom)}" autocomplete="off"></label>
      <label>${texteHtml('annuaire.contact_rapide.fonction')} <input data-n="fonction" placeholder="${texteHtml('annuaire.provisoire.facultatif')}"></label>
      <label>${texteHtml('annuaire.contact_rapide.email')} <input data-n="email" type="email" placeholder="${texteHtml('annuaire.provisoire.facultatif')}"></label>
      <label>${texteHtml('annuaire.contact_rapide.telephone')} <input data-n="telephone" type="tel" placeholder="${texteHtml('annuaire.provisoire.facultatif')}"></label>
      <button type="submit" class="principal">${texteHtml('annuaire.provisoire.verifier')}</button></form>
    <div class="annuaire-doublons"></div>
    <p class="aide">${texteHtml('annuaire.contact_rapide.aide')}</p>`);
  const civilite = creerCombo({ options: CIVILITES.map((c) => ({ valeur: c, libelle: c })), titre: texte('annuaire.contact_rapide.civilite') });
  d.corps.querySelector('[data-civilite]').replaceWith(civilite);
  d.corps.querySelector('[data-n="nom"]').focus();
  const zone = d.corps.querySelector('.annuaire-doublons');
  const valeur = (n) => d.corps.querySelector(`[data-n="${n}"]`).value.trim() || null;
  const message = (contenu, niveau = 'erreur') => { d.message.textContent = contenu; d.message.className = `fiche-dialogue-message ${niveau}`; };
  const saisie = () => ({ fonction: valeur('fonction'), email: valeur('email'), telephone: valeur('telephone') });
  const creer = async (options) => {
    try {
      d.fermer(await annuaire.creerContact(perId, { ...saisie(), ...options }));
    } catch (e) {
      if (e.code === ERREUR_ANNUAIRE.DOUBLON_CONTACT) proposer(e.details?.individus ?? []);
      else message(e.details?.[0]?.message ?? e.message);
    }
  };
  const nouveau = (confirme) => creer({ civilite: civilite.valeurCombo || null, prenom: valeur('prenom'), nom: valeur('nom'), confirme });
  // Individus de même nom : choisir l'un d'eux (rattaché au tiers s'il ne l'est pas) ou créer quand même.
  const proposer = (individus) => {
    zone.innerHTML = `<p>${texteHtml('annuaire.contact_rapide.doublons')}</p><table class="coord-table selectionnable"><tbody>${individus.map((i, n) => `<tr>
        <td>${ligneIndividu(i)}</td><td><button type="button" data-prendre="${n}">${texteHtml(i.rattache ? 'annuaire.provisoire.choisir' : 'annuaire.contact_rapide.rattacher')}</button></td></tr>`).join('')}</tbody></table>
      <p><button type="button" data-forcer>${texteHtml('annuaire.contact_rapide.forcer')}</button></p>`;
    zone.querySelectorAll('[data-prendre]').forEach((b) => b.addEventListener('click', () => creer({ ind_id: individus[Number(b.dataset.prendre)].id })));
    zone.querySelector('[data-forcer]').addEventListener('click', () => nouveau(true));
  };
  // Entrée dans un champ : envoi du formulaire (vérification puis création).
  d.corps.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); nouveau(false); });
  const r = await d.resultat;
  return r && typeof r === 'object' ? r : null;
}
