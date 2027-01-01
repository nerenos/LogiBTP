import { texte, texteHtml, icone, iconeHtml } from '@logibtp/socle/dictionnaire';
import { TYPE_FICHE, TYPE_DOCUMENT, TYPES_ARC, NATURE_FE, urlDocument } from './codes.js';
import { echapper, formatNombre, formatLibre, lireNombre, creerCombo, ListeDeroulante, activerDates, confirmer, formatJour } from '@logibtp/socle/ui';
import { rendreExecution, sectionRepartition } from './execution/execution.js';
import { rendreEntretienOrdre } from './ressources/entretiens-ui.js';
import { sectionLots } from './stock/lots-ligne.js';
import { PanneauxDocument, opt, renduDiffere } from '@logibtp/document/ui';
import { estFamilleAchat, FAMILLE_DOCUMENT } from '@logibtp/document';
import { ventilerFactureRecue, MESSAGES_VENTILATION } from '@logibtp/sous-traitance';
import { D, S, arrondir } from '@logibtp/socle';
import { TL, estChiffree, estTranche, natureObligatoire, controlesValidation } from '../calcul/index.js';
import { naturePiece } from '../calcul/emission-fe.js';
import { pvRecalcule } from './documents/aides-lignes.js';
import { TYPES_ACOMPTE_PREVU, SAISIE_ACOMPTE, acomptePrevuSaisi, acompteAReprendre, montantAcomptePrevu } from './documents/acompte-prevu.js';
import { margeAffichee, margeHtml } from './documents/marge-affichee.js';
import { sectionVariablesTranche, lierVariablesTranche } from './variables-tranche.js';
import { TableIntervenants } from './structure/intervenants.js';
import { intervenantPropre, changerNiveau } from './structure/structure.js';
import { champRattachement } from './structure/selection.js';
import { libelleCompte } from './comptes.js';
import {
  ORIGINES_ADRESSE, memeAdresse, adresseIdentiqueAuClient, payeurIdentiqueAuClient, lignesAdresse, saisirAdresse, choisirAdresse,
} from './structure/adresses.js';
import { api } from './api.js';
import { champIndividuPoste, POSTE } from './annuaire/choix.js';
import {
  bilanTranche, partsLigne, dansPortee, cleLigne, ecrireCle, figerVentilation, repartirReste, remplacerCles,
} from './frais-annexes.js';

/**
 * Lieux de stock de l'entête par type de pièce (module Stock, § 4) : colonne → libellé ; une réception ou un retour
 * fournisseur porte le dépôt en destination, une livraison ou un retour client en origine.
 */
export const LIEUX_STOCK = lieuxStock({
  A_RECEPTION: ['ent_stk_destination_id'], A_FACTURE: ['ent_stk_destination_id'], A_RETOUR: ['ent_stk_destination_id'],
  V_RECEPTION: ['ent_stk_origine_id'], V_FACTURE: ['ent_stk_origine_id'], V_RETOUR: ['ent_stk_origine_id'],
  S_ENTREE: ['ent_stk_destination_id'], S_SORTIE: ['ent_stk_origine_id'], S_TRANSFERT: ['ent_stk_origine_id', 'ent_stk_destination_id'],
  // Lot 3 : sans mouvement, prévisions de la projection du disponible (date de besoin, livraison prévue).
  S_RESERVATION: ['ent_stk_origine_id'], A_COMMANDE: ['ent_stk_destination_id'],
});

/** Lieux par type : { type: { colonne: libellé lu dans le dictionnaire (document_btp.stock_lieux.<type>.<colonne>) } }. */
function lieuxStock(spec) {
  return Object.freeze(Object.fromEntries(Object.entries(spec).map(([type, colonnes]) => [type, Object.freeze(Object.defineProperties({},
    Object.fromEntries(colonnes.map((c) => [c, { get: () => texte(`document_btp.stock_lieux.${type}.${c}`), enumerable: true }]))))])));
}

/** Date prévue des pièces sans mouvement (module Stock, lot 3) : colonne et libellé ; les autres portent la date du mouvement. */
const DATE_PREVUE_STOCK = { S_RESERVATION: 'ent_date_besoin', A_COMMANDE: 'ent_date_livraison' };
/** Fonctions d'un tiers commercial (client, fournisseur, sous-traitant) : une pièce d'achat ne garde que le sien. */
const TIERS_COMMERCIAUX = ['CLIENT', 'FOURNISSEUR', 'SOUS_TRAITANT'];
/** Offres reçues d'un fournisseur ou d'un sous-traitant : livraison promise dans l'entête (B1226B-M21). */
const TYPES_OFFRE = [TYPE_DOCUMENT.A_DEVIS, TYPE_DOCUMENT.T_AO];
/** Types qui reçoivent un accusé de réception de commande (↔ Structure.TypesArc). */

/** Repli : individus actifs rattachés à la seule société de base (annuaire) ; une lecture en échec est rejetée. */
async function individusSociete(annuaire) {
  const societe = await annuaire.societeBase();
  if (!societe) return [];
  // Toutes les pages de rattachements (200 au plus par page).
  const lignes = [];
  for (let page = 1; page <= 50; page++) {
    const r = await annuaire.pageRattachements(TYPE_FICHE.PERSONNE, societe.id, { page, taille: 200 });
    lignes.push(...r.lignes);
    if (!r.lignes.length || lignes.length >= (r.total ?? 0)) break;
  }
  const vus = new Set();
  return lignes.filter((x) => x.actif !== false && !vus.has(x.ind_id) && vus.add(x.ind_id))
    .map((x) => ({ valeur: x.ind_id, libelle: x.individu, detail: x.fonction ?? '' }));
}

/**
 * Individus actifs de notre structure, agences comprises, [{ valeur (ind_id), libelle, detail }] triés par libellé : lus
 * par le serveur (`GET /api/structure/individus`) ; en repli, rattachements de notre société dans l'annuaire. Rejette
 * si les deux lectures échouent (à préférer pour une liste gardée en cache).
 */
export async function lireIndividusStructure(annuaire) {
  let liste;
  try { liste = await api.individusStructure(); } catch { liste = await individusSociete(annuaire); }
  // Le serveur trie par code de caractère (« É » après « Z ») : tri repris selon le français.
  return [...liste].sort((a, b) => String(a.libelle).localeCompare(String(b.libelle), 'fr'));
}

/** Comme `lireIndividusStructure`, liste vide si les lectures échouent. */
export async function individusStructure(annuaire) {
  return lireIndividusStructure(annuaire).catch(() => []);
}


/**
 * Champ libre à liste de choix (ListeDeroulante) du détail : une valeur choisie dans la liste est écrite par programme et
 * n'émet pas « change », que le détail écoute ; en quittant le champ, « change » est émis si la valeur a changé.
 */
function suivreChoix(champ) {
  let avant = champ.value;
  champ.addEventListener('focus', () => { avant = champ.value; });
  champ.addEventListener('change', () => { avant = champ.value; });
  champ.addEventListener('blur', () => { if (champ.value !== avant) champ.dispatchEvent(new Event('change')); });
}

/**
 * Panneaux du devis BTP : mode de calcul des ouvrages et variables du document ($$) dans l'entête,
 * quantité issue du métré, perte et blocages de prix dans le détail, déboursé et marge, coefficient de frais annexes.
 */
export class PanneauxBtp extends PanneauxDocument {
  /** options.bibliotheques : bibliothèques proposées pour l'appel des éléments (bibliothèque du document). */
  constructor(editeur, { bibliotheques = [], structure = null, rattacher = null, annuaire = null, intervenants = null, actualiserPrix = null, versBibliotheque = null, execution = null, stock = null, choisirTexte = null, arc = null, emissionFe = null, stylesDefaut = null } = {}) {
    super(editeur);
    // Administrateur : styles du document enregistrables comme styles par défaut (GET / PUT /styles-lignes).
    this.stylesDefaut = stylesDefaut;
    // Facturation électronique active (lot 21) : référentiel d'émission { types (BT-3 par code de type), natures (nat_id → B / S) } ;
    // onglet Options des types émis : nature de la pièce calculée (emission-fe.js ↔ EmissionFeBtp.cs) ou imposée.
    this.emissionFe = emissionFe;
    // Accusé de réception des commandes (lot 9, A24e) : { enregistrer(entId, arc), deposer(fichier) } posé par la page en ligne.
    this.arc = arc;
    // Module Stock actif : { lieux() } (dépôts et chantiers qui tiennent un stock) ; bloc Stock de l'entête des pièces qui mouvementent.
    this.stock = stock;
    // Module Exécution (ordres, famille E) : { app, individus() } posé par la page ; panneau de l'entête, répartition du détail.
    this.execution = execution;
    this.choisirTexteBibliotheque = choisirTexte;
    this.bibliotheques = bibliotheques;
    // Structure des affaires : référentiels (projets, affaires, chantiers, marchés) et rattachement (page : document
    // modifiable → saisie ; validé → classement direct par l'API).
    this.structure = structure;
    this.rattacher = rattacher;
    // Annuaire du document : annuaire du cœur (recherche des tiers, contacts) ; intervenants(type, id) de la structure.
    this.annuaire = annuaire;
    this.intervenantsStructure = intervenants;
    this.actualiserPrix = actualiserPrix;
    this.versBibliotheque = versBibliotheque;
  }

  fournisseurStylesDefaut() { return this.stylesDefaut; }

  /** Tiers saisi dans l'annuaire du document (première ligne : client ou fournisseur). */
  champTiers(d) { return this.annuaire ? '' : super.champTiers(d); }

  // ------------------------------------------------------------------ coordonnées figées (client, payeur)

  /** Colonne de l'entête d'un rôle : CLIENT (client ou fournisseur du document) ou PAYEUR. */
  static colonneContact(role) { return role === 'PAYEUR' ? 'ent_contact_payeur' : 'ent_contact_client'; }

  /**
   * Personne et contact d'un rôle d'après l'annuaire du document (ContactsDocument.Source côté serveur) : le tiers du
   * document pour CLIENT ; l'intervenant PAYEUR seulement pour PAYEUR (sans lui, le payeur est le client : bloc vide).
   */
  sourceContact(role) {
    const liste = this.intervenantsDocument();
    const tiers = liste.find((x) => x.fonction === this.fonctionTiers() && x.per_id);
    const x = role === 'PAYEUR' ? liste.find((y) => y.fonction === 'PAYEUR' && y.per_id) : tiers;
    return x ? { per_id: Number(x.per_id), ind_id: x.ind_id ? Number(x.ind_id) : null } : null;
  }

  /** Coordonnées non modifiables : consultation, ou document validé. */
  coordonneesFigees() { return !!this.editeur.magasin.lectureSeule || !!this.editeur.fige; }

  /**
   * Recharge les coordonnées d'un rôle depuis l'annuaire (instantané enregistré dans l'entête). Faux si la réponse est
   * dépassée (tiers ou contact changé, document figé, ou `encore()` faux pendant la lecture) : rien n'est écrit.
   */
  async rechargerContact(role, { silencieux = false, encore = () => true } = {}) {
    const source = this.sourceContact(role);
    if (!source) { if (!silencieux) this.editeur.surMessage?.(texte(role === 'PAYEUR' ? 'document_btp.panneaux.payeur_a_choisir' : 'document_btp.panneaux.tiers_a_choisir')); return true; }
    let c = await api.contactDocument(source.per_id, source.ind_id);
    const actuelle = this.sourceContact(role);
    if (this.coordonneesFigees() || !encore() || actuelle?.per_id !== source.per_id || actuelle.ind_id !== source.ind_id) {
      // Remplissage d'office à refaire si ce tiers revient.
      this.contactsRemplis?.delete(`${role}:${source.per_id}:${source.ind_id}`);
      return false;
    }
    // Payeur identique au client : le bloc reste vide (lot F).
    const identique = role === 'PAYEUR' && payeurIdentiqueAuClient(c, this.editeur.saisie.document.ent_contact_client);
    if (identique) c = null;
    if ((this.editeur.saisie.document[PanneauxBtp.colonneContact(role)] ?? null) === null && c === null) {
      if (!silencieux) this.editeur.surMessage?.(texte('document_btp.panneaux.payeur_identique'));
      return true;
    }
    this.editeur.magasin.modifier((b) => { b.document[PanneauxBtp.colonneContact(role)] = c; }, texte('document_btp.etapes.coordonnees'));
    if (!silencieux) this.editeur.surMessage?.(identique ? texte('document_btp.panneaux.payeur_identique') : texte('document_btp.panneaux.coordonnees_rechargees'));
    return true;
  }

  /**
   * Tiers du document changé (`ancien` : per_id précédent) : les coordonnées figées de l'ancien tiers sont remplacées
   * d'office par celles du nouveau ; celles d'une autre personne, après confirmation. Bloc vide : rempli par
   * rendreContact. Annuaire injoignable : bloc inchangé, message qui renvoie au bouton ⟳.
   */
  async suivreTiers(ancien) {
    const contact = this.editeur.saisie.document.ent_contact_client;
    const source = this.sourceContact('CLIENT');
    if (this.coordonneesFigees() || !contact || !source || source.per_id === ancien) return;
    if (Number(contact.per_id) === source.per_id) { this.suivi = null; return; }
    // Chargement précédent encore en cours : le bloc montre toujours les coordonnées qu'il devait remplacer.
    const suivi = { origine: Number(contact.per_id) };
    const dOffice = suivi.origine === ancien || suivi.origine === this.suivi?.origine;
    this.suivi = suivi;
    const encore = () => this.suivi === suivi && !this.coordonneesFigees() && this.sourceContact('CLIENT')?.per_id === source.per_id;
    try {
      if (!dOffice) {
        const nouveau = this.intervenantsDocument().find((x) => x.fonction === this.fonctionTiers())?.tiers;
        const accord = await confirmer(texte('document_btp.panneaux.coordonnees_remplacer', {
          actuel: contact.raison_sociale ?? '', tiers: nouveau ?? texte('structure_btp.intervenants.tiers', { id: source.per_id }),
        }));
        if (!accord) return;
      }
      // Contact de l'intervenant changé pendant la lecture : relue pour ce contact.
      while (encore() && !(await this.rechargerContact('CLIENT', { encore })));
    } catch {
      if (encore()) this.editeur.surMessage?.(texte('document_btp.panneaux.coordonnees_non_chargees', { icone: icone('document_btp_recharger') }));
    } finally {
      if (this.suivi === suivi) this.suivi = null;
    }
  }

  /**
   * Bloc de coordonnées figées : raison sociale, contact, adresse, courriel, téléphone, SIRET, TVA, date du relevé ;
   * bouton ⟳ (document modifiable). Vide et tiers connu : rempli d'office depuis l'annuaire (document modifiable).
   */
  rendreContact(bloc, role) {
    const d = this.editeur.saisie.document;
    const c = d[PanneauxBtp.colonneContact(role)] ?? null;
    // Document validé : coordonnées figées (complétées par le serveur à la validation), ni rechargement ni remplissage.
    const lecture = !!this.editeur.magasin.lectureSeule || this.editeur.fige;
    const titre = texte(`document_btp.panneaux.roles.${role === 'PAYEUR' ? 'payeur' : estFamilleAchat(this.editeur.definition.type?.tyd_famille) ? 'fournisseur' : 'client'}`);
    const a = c?.adresse ?? {};
    const lignes = c ? [
      `<strong>${echapper(c.raison_sociale ?? '')}</strong>${c.code ? ` <small>${echapper(c.code)}</small>` : ''}`,
      c.contact?.nom ? `${echapper(c.contact.nom)}${c.contact.fonction ? ` — ${echapper(c.contact.fonction)}` : ''}` : '',
      ...[a.ligne1, a.ligne2, a.ligne3].filter(Boolean).map(echapper),
      [a.code_postal, a.ville].filter(Boolean).map(echapper).join(' ') + (a.pays && a.pays !== 'FR' ? ` (${echapper(a.pays)})` : ''),
      [c.email ? `${icone('courriel')} ${echapper(c.email)}` : '', c.telephone ? `${icone('telephone')} ${echapper(c.telephone)}` : ''].filter(Boolean).join(' · '),
      [c.siret ? texteHtml('document_btp.panneaux.siret', { valeur: c.siret }) : '', c.tva_intra ? texteHtml('document_btp.panneaux.tva_intra', { valeur: c.tva_intra }) : ''].filter(Boolean).join(' · '),
      c.releve_le ? `<small class="aide">${texteHtml('document_btp.panneaux.releve_le', { date: formatJour(c.releve_le) })}</small>` : '',
    ].filter((x) => x && x.trim()) : [`<span class="aide">${texteHtml(role === 'PAYEUR' ? 'document_btp.panneaux.identique_client' : 'document_btp.panneaux.non_renseignees')}</span>`];
    bloc.className = 'contact-document';
    bloc.innerHTML = `<div class="contact-titre"><b>${echapper(titre)}</b>${lecture ? '' : ` <button type="button" class="bouton-icone" data-recharger title="${texteHtml('document_btp.panneaux.recharger')}">${icone('document_btp_recharger')}</button>`}</div>
      <div>${lignes.join('<br>')}</div>`;
    bloc.querySelector('[data-recharger]')?.addEventListener('click', () => this.rechargerContact(role).catch((e) => this.editeur.surMessage?.(e.message)));
    // Vide : instantané pris d'office (une fois par rôle et par tiers).
    const source = this.sourceContact(role);
    const cle = `${role}:${source?.per_id}:${source?.ind_id}`;
    this.contactsRemplis ??= new Set();
    if (!c && !lecture && source && !this.contactsRemplis.has(cle)) {
      this.contactsRemplis.add(cle);
      this.rechargerContact(role, { silencieux: true }).catch(() => {});
    }
  }

  // ------------------------------------------------------------------ adresse des travaux / de livraison (lot F)

  /** Adresse d'un chantier (cache par chantier) ; null si introuvable. */
  async adresseChantier(chaId) {
    this.adressesChantier ??= new Map();
    if (!this.adressesChantier.has(chaId)) this.adressesChantier.set(chaId, api.adressesLivraison({ chantier: chaId }).then((r) => r.chantier ?? null).catch(() => null));
    return this.adressesChantier.get(chaId);
  }

  /** Écrit l'adresse (null : vide) ; ventes : vide si identique au client. */
  definirAdresse(x, libelle = texte('document_btp.etapes.adresse_travaux')) {
    const vente = !estFamilleAchat(this.editeur.definition.type?.tyd_famille);
    const valeur = vente && adresseIdentiqueAuClient(x, this.editeur.saisie.document.ent_contact_client) ? null : x;
    if (x && !valeur) this.editeur.surMessage?.(texte('document_btp.panneaux.adresse_identique'));
    this.editeur.magasin.modifier((b) => { b.document.ent_adresse_livraison = valeur; }, libelle);
  }

  /**
   * Bloc de l'adresse des travaux (ventes) ou de livraison (achats) : reprise du document parent (entête copié), sinon du
   * chantier (vide à l'affectation du chantier) ; achats : chantier, dépôt de l'entreprise, retrait au comptoir du
   * fournisseur ou saisie libre ; avertissement si elle diffère de l'adresse du chantier. Obligatoire pour valider une
   * commande fournisseur.
   */
  rendreAdresse(bloc) {
    const ed = this.editeur;
    const d = ed.saisie.document;
    const achat = estFamilleAchat(ed.definition.type?.tyd_famille);
    const x = d.ent_adresse_livraison ?? null;
    const lecture = !!ed.magasin.lectureSeule || ed.fige;
    const chaId = d.ent_chantier_id ? Number(d.ent_chantier_id) : null;
    const chantier = chaId ? this.adressesChantierLues?.get(chaId) : undefined;
    const obligatoire = ed.definition.type?.tyd_code === TYPE_DOCUMENT.A_COMMANDE;
    const vide = achat ? `<span class="${obligatoire ? 'erreur' : 'aide'}">${texteHtml(obligatoire ? 'document_btp.panneaux.adresse_obligatoire' : 'document_btp.panneaux.non_renseignee')}</span>` : `<span class="aide">${texteHtml('document_btp.panneaux.identique_client')}</span>`;
    const ecart = x && chantier && !memeAdresse(x.adresse, chantier.adresse) ? `<span class="alerte">${iconeHtml('avertissement')} ${texteHtml('document_btp.panneaux.adresse_differente')}</span>` : '';
    const bouton = (action, nom, cle) => `<button type="button" class="bouton-icone" data-adresse-action="${action}" title="${texteHtml(`document_btp.panneaux.adresse_actions.${cle}`)}">${iconeHtml(nom)}</button>`;
    bloc.className = 'contact-document adresse-document';
    bloc.innerHTML = `<div class="contact-titre"><b>${texteHtml(achat ? 'document_btp.panneaux.livraison' : 'document_btp.panneaux.adresse_travaux')}</b>${x?.origine && !x.mention ? ` <small>${echapper(ORIGINES_ADRESSE[x.origine] ?? '')}</small>` : ''}
        ${lecture ? '' : `${chaId ? bouton('chantier', 'document_btp_recharger', 'chantier') : ''}${achat ? `${bouton('depot', 'document_btp_depot', 'depot')}${bouton('comptoir', 'document_btp_comptoir', 'comptoir')}` : ''}
          ${bouton('saisir', 'document_modifier', 'saisir')}${x ? bouton('vider', 'retirer', 'vider') : ''}`}</div>
      <div>${x ? lignesAdresse(x).join('<br>') : vide}</div>${ecart}`;
    const actions = {
      chantier: async () => { const c = await this.adresseChantier(chaId); if (c) this.definirAdresse(c); else ed.surMessage?.(texte('document_btp.panneaux.chantier_sans_adresse')); },
      depot: async () => {
        const r = await api.adressesLivraison();
        const c = await choisirAdresse(r.depots ?? [], { titre: texte('document_btp.panneaux.adresse_actions.depot') });
        if (c) this.definirAdresse(c, texte('document_btp.etapes.adresse_livraison'));
      },
      comptoir: async () => {
        if (!d.ent_tiers_id) { ed.surMessage?.(texte('document_btp.panneaux.fournisseur_a_choisir')); return; }
        const r = await api.adressesLivraison({ fournisseur: d.ent_tiers_id });
        const c = await choisirAdresse(r.comptoirs ?? [], { titre: texte('document_btp.panneaux.retrait_comptoir') });
        if (c) this.definirAdresse(c, texte('document_btp.etapes.adresse_livraison'));
      },
      saisir: async () => {
        const c = await saisirAdresse(x, { titre: texte(achat ? 'document_btp.etapes.adresse_livraison' : 'document_btp.etapes.adresse_travaux') });
        if (c !== undefined) this.definirAdresse(c);
      },
      vider: () => this.definirAdresse(null),
    };
    bloc.querySelectorAll('[data-adresse-action]').forEach((b) => b.addEventListener('click', () => {
      b.blur();
      actions[b.dataset.adresseAction]().catch((e) => ed.surMessage?.(e.message));
    }));
    if (!chaId) return;
    // Adresse du chantier : avertissement d'écart ; bloc vide à l'affectation du chantier : reprise d'office (une fois).
    this.adressesChantierLues ??= new Map();
    if (chantier === undefined) {
      this.adresseChantier(chaId).then((c) => { this.adressesChantierLues.set(chaId, c); if (bloc.isConnected) this.rendreAdresse(bloc); });
      return;
    }
    this.adressesRemplies ??= new Set();
    if (!x && chantier && !lecture && !this.adressesRemplies.has(chaId)) {
      this.adressesRemplies.add(chaId);
      if (achat || !adresseIdentiqueAuClient(chantier, d.ent_contact_client)) this.definirAdresse(chantier);
    }
  }

  /** Fonction du tiers du document : fournisseur pour un achat, client sinon. */
  fonctionTiers() { return estFamilleAchat(this.editeur.definition.type?.tyd_famille) ? 'FOURNISSEUR' : 'CLIENT'; }

  /** Relations de l'annuaire proposées pour le tiers du document : sous-traitants pour la sous-traitance (famille T). */
  relationsTiers() { return this.editeur.definition.type?.tyd_famille === FAMILLE_DOCUMENT.SOUS_TRAITANCE ? ['SOUS_TRAITANT'] : null; }

  /** Intervenants du document, le tiers du document (ent_tiers_id) en première ligne. */
  intervenantsDocument(d = this.editeur.saisie.document) {
    const liste = [...(d.ent_intervenants ?? [])];
    const fixe = this.fonctionTiers();
    const i = liste.findIndex((x) => x.fonction === fixe);
    const tiers = i >= 0 ? liste.splice(i, 1)[0] : d.ent_tiers_id ? { fonction: fixe, per_id: d.ent_tiers_id, principal: true } : null;
    return tiers ? [tiers, ...liste] : liste;
  }

  /**
   * Enregistre la liste dans la saisie ; le tiers de la première ligne devient le tiers du document et ses coordonnées
   * suivent (promesse rendue : suivreTiers).
   */
  modifierIntervenants(liste, libelle = texte('document_btp.etapes.annuaire')) {
    const fixe = this.fonctionTiers();
    // Champ vidé puis nouveau tiers : l'ancien reste celui du document (ent_tiers_id).
    const ancien = this.sourceContact('CLIENT')?.per_id ?? (Number(this.editeur.saisie.document.ent_tiers_id) || null);
    this.editeur.magasin.modifier((b) => {
      b.document.ent_intervenants = liste.map(intervenantPropre);
      const tiers = liste.find((x) => x.fonction === fixe);
      if (tiers?.per_id) b.document.ent_tiers_id = Number(tiers.per_id);
    }, libelle);
    return this.suivreTiers(ancien);
  }

  /**
   * Reprise des intervenants du marché, du chantier puis du projet (fonctions proposées dans les documents), sans
   * doublon (même fonction, même tiers et même contact) ni seconde occurrence d'une fonction unique. Retourne le
   * nombre d'intervenants ajoutés.
   */
  async reprendreIntervenants() {
    const d = this.editeur.saisie.document;
    if (!this.intervenantsStructure || this.editeur.magasin.lectureSeule) return 0;
    const sources = [['marche', d.ent_marche_id], ['chantier', d.ent_chantier_id], ['projet', d.ent_projet_id]].filter(([, id]) => id);
    const fonctions = this.structure?.fonctions ?? [];
    const liste = this.intervenantsDocument();
    let ajoutes = 0;
    const achat = this.fonctionTiers() !== 'CLIENT';
    // Ordre de sous-traitance : le sous-traitant de son marché, jamais les autres du chantier (B1226B-M32).
    const marche = (this.structure?.marches ?? []).find((m) => m.id === Number(d.ent_marche_id));
    const ordreSt = this.editeur.definition.type?.tyd_code === TYPE_DOCUMENT.E_OST;
    const tiersSt = marche?.sens === 'ST' ? Number(marche.tiers_id) || null : null;
    if (ordreSt && tiersSt && !liste.some((y) => Number(y.per_id) === tiersSt)) { liste.push({ fonction: 'SOUS_TRAITANT', per_id: tiersSt, principal: true }); ajoutes++; }
    // Paiement direct : marché public seulement (B1226B-M37 ; en marché privé, délégation choisie sur le marché).
    const vente = marche?.sens === 'ST' ? (this.structure?.marches ?? []).find((m) => m.id === Number(marche.marche_vente_id)) : marche;
    const prive = Boolean(vente) && vente.nature !== 'U';
    // Pièce de vente sans client : celui du chantier (T1225a, N3) ; celui du projet : appliquerProjet.
    const client = this.fonctionTiers() === 'CLIENT' && !liste.some((y) => y.fonction === 'CLIENT')
      ? (this.structure?.chantiers ?? []).find((c) => c.id === Number(d.ent_chantier_id))?.tiers_id : null;
    if (client) { liste.unshift({ fonction: 'CLIENT', per_id: client, principal: true }); ajoutes++; }
    for (const [type, id] of sources) {
      for (const x of await this.intervenantsStructure(type, id).catch(() => [])) {
        const f = fonctions.find((y) => y.code === x.fonction);
        if (!f || f.portee === 'S') continue;
        // Pièce d'achat ou de sous-traitance : ni le client ni les autres fournisseurs ou sous-traitants du chantier, le
        // tiers de la pièce seul (B1226A-M32 ; cause du courriel de commande adressé au client, M20).
        if (achat && TIERS_COMMERCIAUX.includes(x.fonction) && Number(x.per_id) !== Number(d.ent_tiers_id)) continue;
        if (ordreSt && ['FOURNISSEUR', 'SOUS_TRAITANT'].includes(x.fonction) && Number(x.per_id) !== tiersSt) continue;
        if (liste.some((y) => y.fonction === x.fonction && (f.unique || (y.per_id === x.per_id && y.ind_id === x.ind_id)))) continue;
        liste.push(prive ? { ...x, paiement_direct: false } : { ...x });
        ajoutes++;
      }
    }
    if (ajoutes) this.modifierIntervenants(liste, texte('document_btp.etapes.reprise_intervenants'));
    return ajoutes;
  }

  /**
   * Projet rattaché à une pièce de vente (T1231a, M9) : client du projet sur une pièce sans client, puis adresse du projet
   * comme adresse des travaux. Rien de saisi n'est remplacé ; avec un chantier, son adresse reste celle reprise.
   */
  appliquerProjet() {
    const ed = this.editeur;
    if (ed.definition.type?.tyd_famille !== FAMILLE_DOCUMENT.VENTE || ed.magasin.lectureSeule) return;
    const projet = (this.structure?.projets ?? []).find((x) => x.id === Number(ed.saisie.document.ent_projet_id));
    if (!projet) return;
    const liste = this.intervenantsDocument();
    // Tiers figé d'une pièce issue d'une transformation.
    if (projet.tiers_id && !liste.some((x) => x.fonction === 'CLIENT' && (x.per_id || x.ind_id)) && !ed.saisie.lignes.some((l) => l.lig_origine_id)) {
      this.modifierIntervenants([{ fonction: 'CLIENT', per_id: projet.tiers_id, principal: true }, ...liste.filter((x) => x.fonction !== 'CLIENT')]);
    }
    const d = ed.saisie.document;
    if (d.ent_adresse_livraison || d.ent_chantier_id || !(projet.adresse || projet.code_postal || projet.ville)) return;
    this.definirAdresse({
      origine: 'LIBRE', libelle: [projet.code, projet.libelle].filter(Boolean).join(' – '),
      adresse: { ligne1: projet.adresse ?? null, code_postal: projet.code_postal ?? null, ville: projet.ville ?? null, pays: 'FR' },
    });
  }

  champsEntete(d) {
    // Document d'avancement : numéro de situation (attribué à la validation, modifiable : reprise d'un autre logiciel).
    const rang = d.ent_avt_presentation ? [`<label title="${texteHtml('document_btp.panneaux.rang_aide')}">${texteHtml('document_btp.panneaux.rang')}
      <input data-champ="ent_rang_avancement" data-entier inputmode="numeric" size="4" value="${d.ent_rang_avancement ?? ''}"></label>`] : [];
    // Facture d'avancement d'un marché à prix révisables : mois des travaux de la période (vide : mois de la pièce).
    if (d.ent_avt_presentation === 'P' && d.ent_marche_id) {
      rang.push(`<label title="${texteHtml('document_btp.panneaux.mois_revision_aide')}">${texteHtml('document_btp.panneaux.mois_revision')}
      <input type="month" data-mois-revision value="${echapper(String(d.ent_mois_revision ?? '').slice(0, 7))}"></label>`);
    }
    // Devis et commande client : acompte prévu, repris sur la commande puis proposé sur le marché (B1226B, Q5).
    const acompte = TYPES_ACOMPTE_PREVU.includes(this.editeur.definition.type?.tyd_code) ? [`<label title="${texteHtml('document_btp.panneaux.acompte_aide')}">${texteHtml('document_btp.panneaux.acompte')}
      <span class="ligne"><input data-acompte-valeur inputmode="decimal" size="7" value="${echapper(formatLibre(d.ent_acompte_valeur))}"> <span data-acompte-saisie></span></span>
      <small class="aide" data-acompte-montant role="status"></small></label>`] : [];
    return [...rang, ...acompte, ...(this.annuaire ? [`<label title="${texteHtml('document_btp.panneaux.redacteur_aide')}">${texteHtml('document_btp.panneaux.redacteur')}
      <input data-redacteur autocomplete="off" value="${echapper(this.libelleRedacteur(d.ent_redacteur_id))}"></label>`] : [])];
  }

  /**
   * Acompte de la condition de règlement repris sur un devis (B1228A, M9) : à la création, puis quand le client ou la
   * condition change. Un devis rouvert n'est pas modifié, et un acompte saisi à la main reste.
   */
  proposerAcompte() {
    const ed = this.editeur;
    const d = ed.saisie?.document;
    if (!d || ed.fige || ed.magasin.lectureSeule || ed.montantsMasques || ed.definition.type?.tyd_code !== TYPE_DOCUMENT.V_DEVIS) return;
    const tiers = Number(d.ent_tiers_id) || null;
    if (this.acompteVu && this.acompteVu.document !== (d.ent_id ?? null)) this.acompteVu = undefined;
    // Règlement du client pas encore lu : la page rappelle dès qu'il l'est.
    if (tiers && !ed.reglementTiers() && !(d.ent_id && this.acompteVu === undefined)) return;
    const { condition } = this.reglementEffectif();
    const vu = this.acompteVu;
    this.acompteVu = { cle: `${tiers}|${condition?.code ?? ''}`, condition, document: d.ent_id ?? null };
    if (vu ? vu.cle === this.acompteVu.cle : d.ent_id) return;
    const repris = acompteAReprendre(d, condition, vu?.condition ?? null);
    if (repris) ed.magasin.modifier((b) => { Object.assign(b.document, repris); }, texte('document_btp.panneaux.acompte'));
  }

  /** Acompte prévu : % ou montant HT, avec le montant qu'il représente ; une valeur hors bornes est signalée et annulée. */
  lierAcomptePrevu(zone, champ) {
    const m = this.editeur.magasin;
    const d = this.editeur.saisie.document;
    const combo = creerCombo({
      options: [{ valeur: SAISIE_ACOMPTE.POURCENTAGE, libelle: texte('document_btp.panneaux.acompte_pourcentage') }, { valeur: SAISIE_ACOMPTE.MONTANT, libelle: texte('document_btp.panneaux.acompte_montant') }],
      valeur: d.ent_acompte_saisie ?? SAISIE_ACOMPTE.POURCENTAGE, vide: false, titre: texte('document_btp.panneaux.acompte_unite'),
    });
    combo.readOnly = champ.readOnly = !!m.lectureSeule;
    zone.querySelector('[data-acompte-saisie]').replaceWith(combo);
    const montant = montantAcomptePrevu({ ...d, ent_total_ht: this.editeur.resultat?.document?.ent_total_ht ?? d.ent_total_ht });
    zone.querySelector('[data-acompte-montant]').textContent = montant === null ? '' : texte('document_btp.panneaux.acompte_soit', { montant: formatNombre(montant, 2) });
    const enregistrer = () => {
      const lu = champ.value.trim() === '' ? '' : lireNombre(champ.value);
      const saisi = lu === null || lu === undefined ? null : acomptePrevuSaisi(combo.valeurCombo, lu);
      if (!saisi) {
        zone.querySelector('[data-acompte-montant]').textContent = texte('document_btp.panneaux.acompte_invalide');
        champ.classList.add('invalide');
        return;
      }
      champ.classList.remove('invalide');
      const actuel = this.editeur.saisie.document;
      if (saisi.ent_acompte_valeur === (actuel.ent_acompte_valeur ?? null) && saisi.ent_acompte_saisie === (actuel.ent_acompte_saisie ?? null)) return;
      m.modifier((b) => { Object.assign(b.document, saisi); }, texte('document_btp.panneaux.acompte'));
    };
    champ.addEventListener('change', enregistrer);
    combo.addEventListener('change', enregistrer);
  }

  /** Onglet Options (D8) : calcul des ouvrages et bibliothèque du document. */
  champsOptions(d) {
    const defaut = this.bibliotheques.find((b) => b.defaut);
    return [`<label>${texteHtml('document_btp.panneaux.calcul_ouvrages')}
      <select data-champ="ent_mode_calcul_ouvrage">${['V', 'D', 'B'].map((m) => opt(m, texte(`document_btp.panneaux.modes_calcul.${m}`), d.ent_mode_calcul_ouvrage)).join('')}</select></label>`,
    `<label title="${texteHtml('document_btp.panneaux.bibliotheque_aide')}">${texteHtml('document_btp.panneaux.bibliotheque')}
      <select data-champ="ent_bib_id" data-entier>${opt('', defaut ? texte('document_btp.panneaux.bibliotheque_defaut_code', { code: defaut.code }) : texte('document_btp.panneaux.bibliotheque_defaut'), d.ent_bib_id ?? '')}${this.bibliotheques.filter((b) => b.actif || b.id === d.ent_bib_id)
        .map((b) => opt(String(b.id), `${b.code} – ${b.libelle}`, d.ent_bib_id === null || d.ent_bib_id === undefined ? '' : String(d.ent_bib_id))).join('')}</select></label>`,
    ...this.champNatureFe(d)];
  }

  /** Nature de la pièce émise en facture électronique (cadre BT-23) : calculée sur les lignes vendues, ou imposée (ent_fe_nature). */
  champNatureFe(d) {
    const code = this.editeur.definition.type?.tyd_code;
    if (!this.emissionFe?.types?.[code]) return [];
    const calculee = naturePiece(this.editeur.saisie.lignes ?? [], { naturesFe: this.emissionFe.natures ?? {} });
    const libelle = (n) => texte(`document_btp.panneaux.natures_fe.${n}`);
    return [`<label title="${texteHtml('document_btp.panneaux.nature_fe_aide')}">${texteHtml('document_btp.panneaux.nature_fe')}
      <select data-champ="ent_fe_nature">${opt('', texte('document_btp.panneaux.nature_fe_calculee', { nature: libelle(calculee) }), d.ent_fe_nature ?? '')}${Object.values(NATURE_FE)
        .map((n) => opt(n, libelle(n), d.ent_fe_nature ?? '')).join('')}</select></label>`,
    // Lot 24 (Q23) : pièce validée sans être émise (bouton « Émettre » de la pièce ensuite).
    `<label class="coche" title="${texteHtml('document_btp.panneaux.fe_differe_aide')}"><input type="checkbox" data-champ="ent_fe_differe"${d.ent_fe_differe ? ' checked' : ''}>
      ${texteHtml('document_btp.panneaux.fe_differe')}</label>`];
  }

  /** Individus de notre structure, proposés comme rédacteurs : [{ valeur, libelle, detail }]. */
  async redacteurs() {
    this.listeRedacteurs ??= individusStructure(this.annuaire);
    return this.listeRedacteurs;
  }

  libelleRedacteur(id) {
    if (id === null || id === undefined) return '';
    return this.redacteursCharges?.find((r) => r.valeur === Number(id))?.libelle ?? `#${id}`;
  }

  /** Rédacteur : combo saisissable du socle (la saisie filtre, le texte reconnu désigne l'individu). */
  async lierRedacteur(zone) {
    const place = zone.querySelector('[data-redacteur]');
    if (!place) return;
    const m = this.editeur.magasin;
    this.redacteursCharges = await this.redacteurs();
    if (!place.isConnected) return; // entête redessiné pendant le chargement
    const id = this.editeur.saisie.document.ent_redacteur_id ?? null;
    const champ = champIndividuPoste({
      poste: POSTE.REDACTEUR, valeur: id, libelle: id === null ? '' : this.libelleRedacteur(id), titre: place.title, lectureSeule: !!m.lectureSeule,
      surChoix: (nouveau) => {
        if (nouveau !== (this.editeur.saisie.document.ent_redacteur_id ?? null)) m.modifier((b) => { b.document.ent_redacteur_id = nouveau; }, texte('document_btp.panneaux.redacteur'));
      },
    });
    champ.dataset.redacteur = '';
    const actif = document.activeElement === place;
    place.replaceWith(champ);
    if (actif) champ.focus();
  }

  variablesDocument() {
    return this.editeur.saisie.variables.filter((v) => v.var_lig_id === null && v.var_mtr_id === null);
  }

  /**
   * Rattachement à la structure des affaires : pour chaque niveau, libellé, zone de saisie du code (double-clic ou F4 :
   * liste de choix) et, dessous, le libellé de l'élément en lien vers sa fiche (composant champRattachement).
   */
  sectionRattachement() {
    return this.structure ? `<fieldset class="rattachement-document"><legend>${texteHtml('document_btp.panneaux.rattachement')}</legend><div class="rattachement-niveaux" data-rattachements></div></fieldset>` : '';
  }

  /** Rattachement modifié sur un niveau : les parents suivent (completerRattachement), un enfant incohérent est retiré. */
  changerRattachement(cle, id) {
    this.rattacher?.(changerNiveau(this.editeur.saisie.document, cle, id, this.structure));
  }

  sectionsEntete() {
    // Variables du document ($$) : dans le métré de la ligne de section (F4) ; sans section, rappel seulement.
    const section = this.editeur.saisie.lignes.some((l) => l.lig_tyl_id === TL.SECTION);
    const nbVars = this.variablesDocument().length;
    return `${this.sectionRattachement(this.editeur.saisie.document)}
      ${this.annuaire ? `<fieldset class="annuaire-document"><legend>${texteHtml('document_btp.etapes.annuaire')}</legend><div data-intervenants></div></fieldset>` : ''}
      ${this.annuaire ? `<fieldset class="contacts-document"><legend>${texteHtml('document_btp.etapes.coordonnees')}</legend>
        <p class="aide">${texteHtml('document_btp.panneaux.coordonnees_aide', { icone: icone('document_btp_recharger') })}</p>
        <div class="contacts-blocs"><div data-contact="CLIENT"></div>${estFamilleAchat(this.editeur.definition.type?.tyd_famille) ? '' : '<div data-contact="PAYEUR"></div>'}<div data-adresse></div></div></fieldset>` : ''}
      ${!section && nbVars ? `<p class="aide">${texteHtml('document_btp.panneaux.variables_sans_section', { nombre: nbVars })}</p>` : ''}
      ${this.estOrdre() ? `<fieldset class="execution-document"><legend>${texteHtml('document_btp.panneaux.sections.execution')}</legend><div data-execution></div></fieldset>` : ''}
      ${this.estOrdre() && this.editeur.definition.type?.tyd_code === TYPE_DOCUMENT.E_ENT ? `<fieldset class="entretien-document"><legend>${texteHtml('document_btp.panneaux.sections.entretien')}</legend><div data-entretien></div></fieldset>` : ''}
      ${this.editeur.definition.type?.tyd_code === TYPE_DOCUMENT.T_FACTURE_AVT ? `<fieldset class="facture-st"><legend>${texteHtml('document_btp.panneaux.sections.facture_st')}</legend><div data-facture-st></div></fieldset>` : ''}
      ${TYPES_OFFRE.includes(this.editeur.definition.type?.tyd_code) ? `<fieldset class="offre-document"><legend>${texteHtml('document_btp.panneaux.offre')}</legend><div data-offre></div></fieldset>` : ''}
      ${this.stock && LIEUX_STOCK[this.editeur.definition.type?.tyd_code] ? `<fieldset class="stock-document"><legend>${texteHtml('document_btp.panneaux.sections.stock')}</legend><div data-stock></div></fieldset>` : ''}
      ${this.arc && TYPES_ARC.includes(this.editeur.definition.type?.tyd_code) ? `<fieldset class="arc-document"><legend>${texteHtml('document_btp.panneaux.sections.arc')}</legend><div data-arc></div></fieldset>` : ''}`;
  }

  /**
   * Stock (module Stock, § 4, S9 à S12) : date-heure du mouvement (la validation par défaut, à la minute) et lieux
   * d'origine et / ou de destination selon le type ; un lieu qui ne tient pas de stock (chantier client) consomme
   * l'entrée, une pièce sans dépôt ne mouvemente pas.
   */
  rendreStock(bloc) {
    const ed = this.editeur;
    const m = ed.magasin;
    const d = ed.saisie.document;
    const lecture = Boolean(m.lectureSeule || ed.fige);
    const champs = LIEUX_STOCK[ed.definition.type.tyd_code];
    const local = d.ent_date_mouvement ? new Date(d.ent_date_mouvement) : null;
    const valeurLocale = local ? new Date(local.getTime() - local.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
    const prevue = DATE_PREVUE_STOCK[ed.definition.type.tyd_code];
    const libellePrevue = prevue ? texte(`document_btp.stock_date_prevue.${ed.definition.type.tyd_code}`) : '';
    bloc.innerHTML = `<p class="ligne">${prevue
      ? `<label>${echapper(libellePrevue)} <input type="date" data-stk-prevue value="${echapper(d[prevue] ?? '')}" ${lecture ? 'disabled' : ''}></label>
        <small class="aide">${d[prevue] ? '' : texteHtml('document_btp.panneaux.stock_prevue_vide')} ${texteHtml('document_btp.panneaux.stock_prevue_aide')}</small>`
      : `<label>${texteHtml('document_btp.panneaux.stock_date')} <input type="datetime-local" data-stk-date value="${valeurLocale}" ${lecture ? 'disabled' : ''}></label>
        <small class="aide">${local ? '' : texteHtml('document_btp.panneaux.stock_date_vide')}</small>`}</p>
      <p class="ligne">${Object.entries(champs).map(([cle, titre]) => `<label>${echapper(titre)} <span data-stk-lieu="${cle}"></span></label>`).join(' ')}</p>
      <p class="aide">${texteHtml('document_btp.panneaux.stock_aide')}</p>`;
    bloc.querySelector('[data-stk-prevue]')?.addEventListener('change', (e) => {
      const v = e.target.value;
      m.modifier((b) => { b.document[prevue] = v || null; }, libellePrevue);
    });
    bloc.querySelector('[data-stk-date]')?.addEventListener('change', (e) => {
      const v = e.target.value;
      m.modifier((b) => { b.document.ent_date_mouvement = v ? new Date(v).toISOString() : null; }, texte('document_btp.panneaux.stock_date'));
    });
    const lieux = this.lieuxStock ?? [];
    const depots = new Set(lieux.filter((l) => l.depot).map((l) => l.id));
    const tenus = new Set(lieux.map((l) => l.id));
    const chantiers = [...(this.structure?.chantiers ?? [])].sort((a, b) => (depots.has(b.id) - depots.has(a.id)) || (tenus.has(b.id) - tenus.has(a.id)));
    const options = chantiers.map((c) => ({ valeur: c.id, libelle: `${depots.has(c.id) ? `${icone('document_btp_lieu_depot')} ` : tenus.has(c.id) ? `${icone('document_btp_lieu_stock')} ` : ''}${c.code} – ${c.libelle ?? ''}` }));
    bloc.querySelectorAll('[data-stk-lieu]').forEach((span) => {
      const cle = span.dataset.stkLieu;
      const c = creerCombo({ options, valeur: d[cle] ?? '', titre: texte('document_btp.panneaux.stock_lieux_aide', { depot: icone('document_btp_lieu_depot'), stock: icone('document_btp_lieu_stock') }) });
      c.readOnly = lecture;
      c.addEventListener('change', () => m.modifier((b) => { b.document[cle] = c.valeurCombo === '' ? null : Number(c.valeurCombo); }, texte('document_btp.etapes.lieu_stock')));
      span.append(c);
    });
    if (!this.lieuxStock) {
      const redessiner = () => { if (bloc.isConnected && !renduDiffere(bloc, redessiner)) this.rendreStock(bloc); };
      this.stock.lieux().then((l) => { this.lieuxStock = l; redessiner(); }).catch(() => { this.lieuxStock = []; });
    }
  }

  /** Offre du fournisseur : livraison promise, lue par le comparatif et reprise par la commande. */
  rendreOffre(bloc) {
    const ed = this.editeur;
    const lecture = Boolean(ed.magasin.lectureSeule || ed.fige);
    const libelle = texte('document_btp.panneaux.offre_livraison');
    bloc.innerHTML = `<p class="ligne"><label>${echapper(libelle)} <input type="date" data-livraison-offre value="${echapper(ed.saisie.document.ent_date_livraison ?? '')}" ${lecture ? 'disabled' : ''}></label>
      <small class="aide">${texteHtml('document_btp.panneaux.offre_aide')}</small></p>`;
    bloc.querySelector('[data-livraison-offre]').addEventListener('change', (e) => {
      const v = e.target.value;
      ed.magasin.modifier((b) => { b.document.ent_date_livraison = v || null; }, libelle);
    });
  }

  /**
   * Accusé de réception de la commande (lot 9, A24e) : numéro, date et livraison confirmée, enregistrés à part du document
   * (même validé : PUT /api/structure/documents/{id}/arc) ; la livraison confirmée remplace la livraison prévue pour les
   * lignes sans date propre. 📎 range le fichier de l'ARC dans la GED du document (catégorie « arc »).
   */
  rendreArc(bloc) {
    const d = this.editeur.saisie.document;
    if (!d.ent_id || d.ent_id < 0) { bloc.innerHTML = `<p class="aide">${texteHtml('document_btp.panneaux.arc_enregistrer_avant')}</p>`; return; }
    bloc.innerHTML = `<p class="ligne"><label>${texteHtml('document_btp.panneaux.arc_numero')} <input data-arc="ent_arc_numero" size="14" maxlength="50" value="${echapper(d.ent_arc_numero ?? '')}"></label>
        <label>${texteHtml('document_btp.panneaux.arc_date')} <input type="date" data-arc="ent_arc_date" value="${echapper(d.ent_arc_date ?? '')}"></label>
        <label>${texteHtml('document_btp.panneaux.arc_livraison')} <input type="date" data-arc="ent_arc_livraison" value="${echapper(d.ent_arc_livraison ?? '')}"></label>
        <button type="button" data-arc-enregistrer title="${texteHtml('document_btp.panneaux.arc_enregistrer')}">${iconeHtml('enregistrer')}</button>
        <label class="bouton-fichier" title="${texteHtml('document_btp.panneaux.arc_fichier')}">${icone('document_btp_piece')}<input type="file" data-arc-fichier hidden></label></p>
      <p class="aide">${texteHtml('document_btp.panneaux.arc_aide')}</p>`;
    this.rendreLivraisonsLignes(bloc, d);
    const valeur = (cle) => bloc.querySelector(`[data-arc="${cle}"]`).value.trim() || null;
    bloc.querySelector('[data-arc-enregistrer]').addEventListener('click', async () => {
      try {
        const r = await this.arc.enregistrer(d.ent_id, { ent_arc_numero: valeur('ent_arc_numero'), ent_arc_date: valeur('ent_arc_date'), ent_arc_livraison: valeur('ent_arc_livraison') });
        Object.assign(d, r);
        this.editeur.surMessage?.(texte('document_btp.panneaux.arc_enregistre'), 'succes');
        this.editeur.grille?.rendre();
      } catch (e) { this.editeur.surMessage?.(e.message, 'erreur'); }
    });
    bloc.querySelector('[data-arc-fichier]').addEventListener('change', async (e) => {
      const fichier = e.target.files?.[0];
      e.target.value = '';
      if (!fichier) return;
      try {
        await this.arc.deposer(fichier, valeur('ent_arc_numero'));
        this.editeur.surMessage?.(texte('document_btp.panneaux.arc_range', { nom: fichier.name }), 'succes');
      } catch (x) { this.editeur.surMessage?.(x.message, 'erreur'); }
    });
  }

  /**
   * Commande validée : date de livraison propre de chaque ligne de prix, enregistrée à part (PUT .../lignes/{id}/livraison),
   * reprise par les prévisions d'approvisionnement du Stock.
   */
  rendreLivraisonsLignes(bloc, d) {
    if (!d.ent_verrouille || !this.arc.livraisonLigne) return;
    const lignes = this.editeur.saisie.lignes.filter((l) => l.lig_id > 0 && this.editeur.regles.estLigneDePrix(this.editeur.saisie.lignes, l));
    if (lignes.length === 0) return;
    const rangees = lignes.map((l) => `<p class="ligne"><span>${echapper(String(l.lig_numerotation ?? ''))} ${echapper(String(l.lig_libelle_brut ?? '').split('\n')[0])}</span>
        <input type="date" data-arc-ligne="${l.lig_id}" value="${echapper(l.lig_date_livraison ?? '')}" title="${texteHtml('document_btp.panneaux.arc_ligne_livraison', { ligne: echapper(String(l.lig_numerotation ?? l.lig_id)) })}"></p>`).join('');
    bloc.insertAdjacentHTML('beforeend', `<p class="aide">${texteHtml('document_btp.panneaux.arc_lignes_titre')}</p>${rangees}`);
    activerDates(bloc);
    bloc.querySelectorAll('[data-arc-ligne]').forEach((champ) => champ.addEventListener('change', async () => {
      const ligne = lignes.find((l) => String(l.lig_id) === champ.dataset.arcLigne);
      try {
        const r = await this.arc.livraisonLigne(d.ent_id, ligne.lig_id, champ.value.trim() || null);
        ligne.lig_date_livraison = r.lig_date_livraison;
        this.editeur.surMessage?.(texte('document_btp.panneaux.arc_ligne_enregistre'), 'succes');
        this.editeur.grille?.rendre();
      } catch (e) { this.editeur.surMessage?.(e.message, 'erreur'); }
    }));
  }

  /**
   * Facture de sous-traitance (Sous-traitance, lot 3, § 5.4) : saisie à l'avancement (situation établie pour le
   * sous-traitant) ou facture reçue (son numéro et sa date : référence externe et date fournisseur ; ses montants) ;
   * « Ventiler au prorata » répartit le HT reçu sur les lignes au prorata de leur reste (ventilerFactureRecue ↔
   * ReglesVentilation.cs) ; l'écart restant est refusé à la validation au-delà de la règle ECART_FACTURE_RECUE.
   */
  rendreFactureSt(bloc) {
    const ed = this.editeur;
    const m = ed.magasin;
    const d = ed.saisie.document;
    const lecture = Boolean(m.lectureSeule || ed.fige);
    const recue = d.ent_st_saisie === 'RECUE';
    // Écarts seuls redessinés à la saisie d'un montant reçu : les champs restent en place (saisie au clavier).
    const ecarts = () => {
      const d = ed.saisie.document;
      const total = ed.resultat?.document?.ent_total_ht ?? null;
      const ecart = recue && d.ent_st_recu_ht !== null && d.ent_st_recu_ht !== undefined && total !== null ? D(d.ent_st_recu_ht).minus(D(total)) : null;
      // TVA et TTC reçus comparés à la pièce (B1226B-N9) : TVA facturée alors que la pièce est en autoliquidation.
      const res = ed.resultat?.document;
      const saisi = (v) => v !== null && v !== undefined && v !== '';
      const ecartsTaxes = !recue || !res ? '' : [['tva', d.ent_st_recu_tva, res.ent_total_tva], ['ttc', d.ent_st_recu_ttc, res.ent_total_ttc]]
        .filter(([, v, attendu]) => saisi(v) && !D(v).equals(D(attendu ?? 0)))
        .map(([cle, v, attendu]) => `<p class="avertissement">${texteHtml(`document_btp.panneaux.${cle === 'tva' && D(attendu ?? 0).isZero() ? 'st_ecart_autoliquidation' : `st_ecart_${cle}`}`, { recu: formatNombre(v, 2), attendu: formatNombre(attendu ?? 0, 2) })}</p>`).join('');
      return `${ecart !== null ? `<p class="${ecart.isZero() ? 'aide' : 'avertissement'}">${ecart.isZero() ? texteHtml('document_btp.panneaux.st_ventile_egal', { total: formatNombre(Number(total), 2) })
        : texteHtml('document_btp.panneaux.st_ventile_ecart', { total: formatNombre(Number(total), 2), ecart: formatNombre(Number(ecart), 2) })}</p>` : ''}${ecartsTaxes}`;
    };
    bloc.innerHTML = `<p class="ligne"><label><input type="radio" name="st-saisie" value="AVANCEMENT" ${recue ? '' : 'checked'} ${lecture ? 'disabled' : ''}> ${texteHtml('document_btp.panneaux.st_avancement')}
        <small class="aide">${texteHtml('document_btp.panneaux.st_avancement_aide')}</small></label>
      <label><input type="radio" name="st-saisie" value="RECUE" ${recue ? 'checked' : ''} ${lecture ? 'disabled' : ''}> ${texteHtml('document_btp.panneaux.st_recue')}</label></p>
      ${recue ? `<p class="aide">${texteHtml('document_btp.panneaux.st_recue_aide')}</p>
      <p class="ligne"><label>${texteHtml('document_btp.panneaux.st_ht')} <input data-st="ent_st_recu_ht" size="12" value="${echapper(d.ent_st_recu_ht ?? '')}" ${lecture ? 'disabled' : ''}></label>
        <label>${texteHtml('document_btp.panneaux.st_tva')} <input data-st="ent_st_recu_tva" size="10" value="${echapper(d.ent_st_recu_tva ?? '')}" ${lecture ? 'disabled' : ''}></label>
        <label>${texteHtml('document_btp.panneaux.st_ttc')} <input data-st="ent_st_recu_ttc" size="12" value="${echapper(d.ent_st_recu_ttc ?? '')}" ${lecture ? 'disabled' : ''}></label>
        ${lecture ? '' : `<button type="button" data-ventiler title="${texteHtml('document_btp.panneaux.st_ventiler_aide')}">${icone('document_btp_ventiler')} ${texteHtml('document_btp.panneaux.st_ventiler')}</button>`}</p>
      <div data-st-ecarts>${ecarts()}</div>` : ''}`;
    bloc.querySelectorAll('input[name="st-saisie"]').forEach((r) => r.addEventListener('change', () => {
      m.modifier((b) => { b.document.ent_st_saisie = r.value; }, texte('document_btp.etapes.saisie_facture'));
      this.rendreFactureSt(bloc);
      bloc.querySelector('input[name="st-saisie"]:checked')?.focus();
    }));
    bloc.querySelectorAll('[data-st]').forEach((i) => i.addEventListener('change', () => {
      const v = i.value.trim().replace(/\s/g, '').replace(',', '.');
      m.modifier((b) => { b.document[i.dataset.st] = v === '' ? null : S(D(v)); }, texte('document_btp.etapes.facture_recue'));
      i.value = ed.saisie.document[i.dataset.st] ?? '';
      bloc.querySelector('[data-st-ecarts]').innerHTML = ecarts();
    }));
    bloc.querySelector('[data-ventiler]')?.addEventListener('click', () => {
      const lignes = ed.saisie.lignes.filter((l) => l.lig_avt_montant_marche !== null && l.lig_avt_montant_marche !== undefined && !l._virtuelle);
      const r = ventilerFactureRecue({
        lignes: lignes.map((l) => ({ id: l.lig_id, marche: l.lig_avt_montant_marche, precedent: l.lig_avt_montant_precedent ?? 0 })),
        periode: ed.saisie.document.ent_st_recu_ht, precision: ed.saisie.document.ent_precision_montant ?? 2,
      });
      for (const e of r.erreurs) this.editeur.surMessage?.(MESSAGES_VENTILATION[e] ?? e, e === 'VENT_DEPASSEMENT' ? 'avertissement' : 'erreur');
      if (!r.lignes.length) return;
      const cumuls = new Map(r.lignes.map((x) => [x.id, x.cumul]));
      m.modifier((b) => {
        for (const l of b.lignes) if (cumuls.has(l.lig_id)) { l.lig_avt_mode = 'M'; l.lig_avt_valeur = cumuls.get(l.lig_id); }
      }, texte('document_btp.etapes.ventilation_facture'));
    });
  }

  /** Textes de l'édition : éléments TEXTE de la bibliothèque (lot 7, A18d). */
  peutChoisirTexte() { return Boolean(this.choisirTexteBibliotheque); }

  async choisirTexte() { return (await this.choisirTexteBibliotheque?.())?.libelle_html ?? null; }

  /** Ordre du module Exécution (famille E) avec le module actif. */
  estOrdre() { return Boolean(this.execution) && this.editeur.definition.type?.tyd_famille === FAMILLE_DOCUMENT.EXECUTION; }

  cleIntervenants() { return JSON.stringify(this.intervenantsDocument().map(intervenantPropre)); }

  cleCoordonnees() {
    const d = this.editeur.saisie.document;
    return JSON.stringify([d.ent_adresse_facturation, d.ent_contact_client, d.ent_contact_payeur, d.ent_adresse_livraison, d.ent_chantier_id, d.ent_tiers_id, this.cleIntervenants()]);
  }

  /** Coordonnées du document : lecture seule à l'écran, elles suivent le document même quand l'entête attend (T1231a). */
  suivreCoordonnees(zone) {
    const cle = this.cleCoordonnees();
    if (cle === this.coordonneesVues) return;
    const blocs = [...zone.querySelectorAll('[data-contact], [data-adresse]')];
    if (blocs.some((b) => b.contains(document.activeElement))) return;
    this.coordonneesVues = cle;
    blocs.forEach((b) => (b.dataset.contact ? this.rendreContact(b, b.dataset.contact) : this.rendreAdresse(b)));
  }

  /**
   * Entête en attente (saisie en cours) : le tableau des intervenants suit quand même une liste changée ailleurs (reprise
   * du chantier), sinon sa saisie suivante renverrait l'ancienne liste.
   */
  rendreEntete(zone) {
    super.rendreEntete(zone);
    if (this.annuaire) this.suivreCoordonnees(zone);
    if (!this.table?.el.isConnected || this.changementTable) return;
    const cle = this.cleIntervenants();
    if (cle === this.listeVue) return;
    this.listeVue = cle;
    this.table.rendre(this.intervenantsDocument());
  }

  lierEntete(zone) {
    const m = this.editeur.magasin;
    const exe = zone.querySelector('[data-execution]');
    if (exe) {
      rendreExecution(exe, { app: this.execution.app, entId: this.editeur.saisie.document.ent_id, typeCode: this.editeur.definition.type.tyd_code, individus: this.execution.individus })
        .catch((e) => this.execution.app.erreur(e));
    }
    const ent = zone.querySelector('[data-entretien]');
    if (ent) rendreEntretienOrdre(ent, { app: this.execution.app, entId: this.editeur.saisie.document.ent_id }).catch((e) => this.execution.app.erreur(e));
    const fst = zone.querySelector('[data-facture-st]');
    if (fst) this.rendreFactureSt(fst);
    const stk = zone.querySelector('[data-stock]');
    if (stk) this.rendreStock(stk);
    const arc = zone.querySelector('[data-arc]');
    if (arc) this.rendreArc(arc);
    const offre = zone.querySelector('[data-offre]');
    if (offre) this.rendreOffre(offre);
    this.lierRedacteur(zone).catch(() => {});
    const moisRevision = zone.querySelector('[data-mois-revision]');
    if (moisRevision) {
      moisRevision.readOnly = !!m.lectureSeule;
      moisRevision.addEventListener('change', () => {
        const v = /^\d{4}-\d{2}$/.test(moisRevision.value) ? `${moisRevision.value}-01` : null;
        if (v !== (this.editeur.saisie.document.ent_mois_revision ?? null)) m.modifier((b) => { b.document.ent_mois_revision = v; }, texte('document_btp.panneaux.mois_revision'));
      });
    }
    const acompte = zone.querySelector('[data-acompte-valeur]');
    if (acompte) this.lierAcomptePrevu(zone, acompte);
    this.coordonneesVues = this.cleCoordonnees();
    zone.querySelectorAll('[data-contact]').forEach((bloc) => this.rendreContact(bloc, bloc.dataset.contact));
    zone.querySelectorAll('[data-adresse]').forEach((bloc) => this.rendreAdresse(bloc));
    const conteneur = zone.querySelector('[data-intervenants]');
    if (conteneur) {
      const d = this.editeur.saisie.document;
      const lecture = !!m.lectureSeule;
      this.listeVue = this.cleIntervenants();
      this.table = new TableIntervenants({
        annuaire: this.annuaire, fonctions: this.structure?.fonctions ?? [], portee: 'D', lecture, fixe: this.fonctionTiers(), relationsFixe: this.relationsTiers(),
        tiersFige: this.editeur.saisie.lignes.some((l) => l.lig_origine_id),
        surChange: (liste) => {
          // Changement venu du tableau : il le montre déjà (dont une ligne ajoutée encore vide).
          this.changementTable = true;
          try { return this.modifierIntervenants(liste); } finally { this.changementTable = false; this.listeVue = this.cleIntervenants(); }
        },
        actions: !lecture && (d.ent_marche_id || d.ent_chantier_id || d.ent_projet_id) ? [{
          libelle: `${icone('document_aller')} ${texte('document_btp.panneaux.reprendre_intervenants')}`, titre: texte('document_btp.panneaux.reprendre_intervenants_aide'),
          action: () => this.reprendreIntervenants().then((n) => this.editeur.surMessage?.(n ? texte('document_btp.panneaux.intervenants_repris', { nombre: n }) : texte('document_btp.panneaux.aucun_intervenant'))),
        }] : [],
      });
      conteneur.append(this.table.rendre(this.intervenantsDocument(d)));
    }
    const ratt = zone.querySelector('[data-rattachements]');
    if (ratt) {
      const d = this.editeur.saisie.document;
      const niveau = (type, cle, titre, filtre = null) => champRattachement({
        type, titre, refs: this.structure, valeur: d[cle], filtre, choisir: (id) => this.changerRattachement(cle, id),
      });
      ratt.append(
        niveau('projet', 'ent_projet_id', texte('document_btp.panneaux.niveaux.projet')),
        niveau('affaire', 'ent_affaire_id', texte('document_btp.panneaux.niveaux.affaire')),
        niveau('chantier', 'ent_chantier_id', texte('document_btp.panneaux.niveaux.chantier'), d.ent_affaire_id ? { libelle: texte('document_btp.panneaux.niveaux.chantiers_affaire'), test: (x) => x.aff_id === d.ent_affaire_id } : null),
        niveau('marche', 'ent_marche_id', texte('document_btp.panneaux.niveaux.marche'), d.ent_chantier_id ? { libelle: texte('document_btp.panneaux.niveaux.marches_chantier'), test: (x) => x.cha_id === d.ent_chantier_id } : null),
      );
    }
  }

  aideLigneAbsente(calculee) {
    return calculee?.lig_is_ecart_arrondi
      ? `<p class="aide">${texteHtml('document_btp.panneaux.ligne_ecart')}</p>`
      : super.aideLigneAbsente(calculee);
  }

  champsDetail(l, f) {
    const champs = super.champsDetail(l, f);
    if (estChiffree(l)) {
      // Après la quantité relative / absolue et avant les décimales.
      const i = champs.findIndex((c) => c.includes('data-champ="lig_precision_qte"'));
      champs.splice(i, 0,
        f.sel('lig_qte_source', texteHtml('document_btp.panneaux.detail.qte_source'), [['S', texte('document_btp.panneaux.detail.qte_saisie')], ['M', texte('document_btp.panneaux.detail.qte_metre')]]),
        f.txt('lig_coef_perte', texteHtml('document_btp.panneaux.detail.coef_perte'), true));
      const j = champs.findIndex((c) => c.includes('data-champ="lig_code"'));
      // Mode de calcul propre à l'ouvrage (T1223d) : sans effet en bordereau ni sous un PV fixe, qui suivent le document.
      const doc = this.editeur.saisie.document;
      const modes = l.lig_tyl_id !== TL.OUVRAGE ? [] : [f.sel('lig_mode_calcul_ouvrage', texteHtml('document_btp.panneaux.detail.mode_ouvrage'), [
        ['', texte('document_btp.panneaux.detail.mode_document', { mode: texte(`document_btp.panneaux.modes_calcul.${doc.ent_mode_calcul_ouvrage ?? 'V'}`) })],
        ...['V', 'D'].map((m) => [m, texte(`document_btp.panneaux.modes_calcul.${m}`)])])];
      const blocages = [...modes, f.coche('lig_pv_fixe', texteHtml('document_btp.panneaux.detail.pv_fixe'))];
      if (this.regles.estLigneDePrix(this.editeur.saisie.lignes, l)) {
        blocages.push(f.coche('lig_pv_affiche_fixe', texteHtml('document_btp.panneaux.detail.pv_affiche_fixe')), f.txt('lig_pv_affiche', texteHtml('document_btp.panneaux.detail.pv_affiche'), true));
      }
      champs.splice(j, 0, ...blocages);
      // Nature (obligatoire pour valider) : avant le code article.
      const natures = (this.editeur.natures ?? []).filter((n) => n.actif !== false || n.id === l.lig_nat_id);
      const u = champs.findIndex((c) => c.includes('data-champ="lig_code"'));
      champs.splice(u < 0 ? 0 : u, 0, `<label>${texteHtml('document_btp.panneaux.detail.unite')}
        <input data-champ="lig_unt_code" data-unites maxlength="10" autocomplete="off" value="${echapper(l.lig_unt_code ?? '')}"></label>`);
      const k = champs.findIndex((c) => c.includes('data-champ="lig_code"'));
      champs.splice(k < 0 ? 0 : k, 0, f.sel('lig_nat_id', texteHtml('document_btp.panneaux.detail.nature', { obligatoire: natureObligatoire(l) ? ' *' : '' }), [['', '—'], ...natures.map((n) => [n.id, `${n.code} – ${n.libelle}`])], true),
        this.champCompte(l));
    }
    return champs;
  }

  /** Compte comptable : saisie libre (plan de comptes proposé), code et libellé dessous ; compte hérité souligné. */
  champCompte(l) {
    const c = this.editeur.compteLigne(l);
    const lib = c ? echapper(libelleCompte(c.code, this.editeur.comptes)) : '';
    const info = !c ? texteHtml('document_btp.panneaux.detail.aucun_compte') : c.herite ? `<u class="compte-herite">${lib}</u> <em>${texteHtml('document_btp.panneaux.detail.compte_herite', { detail: c.detail })}</em>` : lib;
    return `<label class="large" title="${texteHtml('document_btp.panneaux.detail.compte_aide')}">${texteHtml('document_btp.panneaux.detail.compte')}
      <input data-champ="lig_cpt_code" data-comptes maxlength="20" autocomplete="off" value="${echapper(l.lig_cpt_code ?? '')}" placeholder="${c?.herite ? echapper(c.code) : ''}">
      <small class="compte-libelle">${info}</small></label>`;
  }

  /** Unités proposées sur le champ Unité du détail : celles de l'article en tête, comme dans la grille (E10). */
  lierUnites(zone, l) {
    const champ = zone.querySelector('[data-unites]');
    if (!champ) return;
    let liste = null;
    suivreChoix(champ);
    champ.addEventListener('focus', () => { if (!liste && !champ.readOnly && !champ.disabled) liste = new ListeDeroulante(champ, this.editeur.suggestionsUnites(l)); });
    champ.addEventListener('keydown', (e) => { if (liste?.clavier(e)) e.preventDefault(); });
    champ.addEventListener('blur', () => { liste?.detruire(); liste = null; });
  }

  /** Liste du plan de comptes sur le champ du compte (saisie libre : un code absent du plan reste accepté). */
  lierCompte(zone) {
    const champ = zone.querySelector('[data-comptes]');
    if (!champ) return;
    const options = (this.editeur.comptes ?? []).filter((c) => c.actif !== false).map((c) => ({ valeur: c.code, libelle: c.libelle }));
    let liste = null;
    suivreChoix(champ);
    champ.addEventListener('focus', () => { if (!liste && !champ.readOnly) liste = new ListeDeroulante(champ, options); });
    champ.addEventListener('keydown', (e) => { if (liste?.clavier(e)) e.preventDefault(); });
    champ.addEventListener('blur', () => { liste?.detruire(); liste = null; });
  }

  calculDetail(c) {
    if (!estChiffree(c)) return super.calculDetail(c);
    const saisie = this.editeur.saisie.lignes.find((x) => x.lig_id === c.lig_id);
    // Sans prix d'achat saisi : revient, déboursé et marge ne sont pas montrés (T1231a, M20).
    const sansPa = this.editeur.paNonSaisi?.(c);
    const lignes = [
      ...(pvRecalcule(saisie, c, this.editeur.fige) ? [[texte('document_btp.panneaux.calcul.pv'), texteHtml('document_btp.panneaux.calcul.pv_recalcule')]] : []),
      [texte('document_btp.panneaux.calcul.qte_vendue'), formatLibre(c.lig_qte_vendue)], [texte('document_btp.panneaux.calcul.qte_totale'), formatLibre(c.lig_qte_totale)],
      [texte('document_btp.panneaux.calcul.pr'), formatNombre(c.lig_pr, 4)], [texte('document_btp.panneaux.calcul.pv_affiche'), formatNombre(c.lig_pv_affiche, c.lig_precision_pv ?? 2)],
      [texte('document_btp.panneaux.calcul.coef_fa'), formatLibre(c.lig_coef_fa)],
      ...(this.regles.estLigneDePrix(this.editeur.saisie.lignes, c) ? [[texte('document_btp.panneaux.calcul.coef_prorata'), formatLibre(c.lig_coef_prorata ?? 1)]] : []), [texte('document_btp.panneaux.calcul.debourse'), formatNombre(c.lig_montant_pa, 2)],
      [texte('document_btp.panneaux.calcul.revient'), formatNombre(c.lig_montant_pr, 2)], [texte('document_btp.panneaux.calcul.marge'), formatNombre(arrondir(D(c.lig_montant_ht ?? 0).minus(c.lig_montant_pr ?? 0), 2).plus(0), 2)],
    ];
    if (!sansPa) return lignes;
    const inventees = ['pr', 'debourse', 'revient', 'marge'].map((k) => texte(`document_btp.panneaux.calcul.${k}`));
    return [...lignes.filter(([t]) => !inventees.includes(t)), [texte('document_btp.panneaux.calcul.pr'), texteHtml('document_btp.editeur.pa_non_saisi')]];
  }

  /** Coefficient de frais annexes ; marge nette pour qui peut valider (entête et barre sous la grille). */
  lignesTotaux(d) {
    const marge = margeAffichee(this.editeur);
    return [
      ...(Number(d.ent_coef_fa) !== 1 ? [[texte('document_btp.panneaux.coef_fa_total'), formatLibre(d.ent_coef_fa)]] : []),
      ...(marge ? [[texte('document_btp.panneaux.marge_nette'), margeHtml(marge, d.ent_precision_montant ?? 2)]] : []),
    ];
  }

  /**
   * Détail de la ligne : actions de la bibliothèque (prix, envoi) sur la sélection ou la ligne ; pour une tranche
   * (titre, section), ses paramètres ($largeur, $hauteur…) sous le formulaire ; pour la section, les variables du
   * document ($$) dans son métré (F4).
   */
  rendreDetail(zone, ligId) {
    // Même ligne et saisie en cours : rien ; autre ligne : la classe mère valide la saisie puis suit la ligne (B1226A-M3).
    if (zone.contains(document.activeElement) && String(zone.dataset.ligId ?? '') === String(ligId ?? '')) return;
    super.rendreDetail(zone, ligId);
    const l = this.editeur.saisie.lignes.find((x) => x.lig_id === ligId);
    if (!l) return;
    this.lierCompte(zone);
    this.lierUnites(zone, l);
    const lecture = !!this.editeur.magasin.lectureSeule;
    const ids = () => {
      const sel = this.editeur.grille.selection ?? [];
      return sel.includes(ligId) ? sel : [ligId];
    };
    const actions = [
      this.actualiserPrix && !lecture && !this.editeur.estAvancement ? `<button type="button" data-action-ligne="prix" title="${texteHtml('document_btp.panneaux.actions.prix_aide')}">${iconeHtml('document_btp_recharger')} ${texteHtml('document_btp.panneaux.actions.prix')}</button>` : '',
      this.versBibliotheque && !lecture ? `<button type="button" data-action-ligne="envoi" title="${texteHtml('document_btp.panneaux.actions.envoi_aide')}">${icone('document_btp_envoi')} ${texteHtml('document_btp.panneaux.actions.envoi')}</button>` : '',
      l.lig_tyl_id === TL.SECTION ? `<button type="button" data-action-ligne="variables" title="${texteHtml('document_btp.panneaux.actions.variables_aide')}">${texteHtml('document_btp.panneaux.actions.variables')}</button>` : '',
    ].filter(Boolean);
    if (actions.length) {
      const h3 = zone.querySelector('h3');
      (h3 ?? zone.firstChild)?.insertAdjacentHTML?.('afterend', `<div class="actions-ligne">${actions.join('')}</div>`);
      zone.querySelector('[data-action-ligne="prix"]')?.addEventListener('click', () => this.actualiserPrix(ids()));
      zone.querySelector('[data-action-ligne="envoi"]')?.addEventListener('click', () => this.versBibliotheque(ids()));
      zone.querySelector('[data-action-ligne="variables"]')?.addEventListener('click', () => this.editeur.creerMetre(ligId));
    }
    this.sectionDernierPrix(zone, l, lecture);
    if (!this.editeur.montantsMasques) this.sectionFrais(zone, l);
    this.sectionRepartition(zone, l);
    // Lots et numéros de série (module Stock) : lots de l'article lus une fois par ouverture de la page.
    if (this.stock) {
      this.lotsArticles ??= new Map();
      const lots = (ele) => {
        if (!this.lotsArticles.has(ele)) this.lotsArticles.set(ele, api.stock.lotsArticle(ele));
        return this.lotsArticles.get(ele);
      };
      sectionLots(zone, l, { editeur: this.editeur, lots, lecture: lecture || !!this.editeur.saisie.document.ent_verrouille });
    }
    if (!estTranche(l)) return;
    zone.insertAdjacentHTML('beforeend', sectionVariablesTranche(this.editeur, ligId, { modifiable: !this.editeur.magasin.lectureSeule }));
    lierVariablesTranche(zone, this.editeur);
  }

  /** Ligne d'achat : dernier prix négocié avec le fournisseur et délai, « Reprendre » s'il est dans la même unité (Q11). */
  sectionDernierPrix(zone, l, lecture) {
    this.ligneDernierPrix = l.lig_id;
    this.editeur.dernierPrix(l).then((d) => {
      // Une autre ligne a pu être choisie pendant la lecture.
      if (this.ligneDernierPrix !== l.lig_id || !d || (!d.prix && !Number.isInteger(d.delai)) || !zone.isConnected || zone.querySelector('.dernier-prix')) return;
      const reprendre = d.prix && !lecture && d.prix.unite === l.lig_unt_code && !D(d.prix.prix).equals(D(l.lig_pa ?? 0));
      zone.querySelector('h3')?.insertAdjacentHTML('afterend', `<p class="dernier-prix aide">${d.prix ? `<a href="${urlDocument(d.prix.ent_id)}">${echapper(this.editeur.libelleDernierPrix(d.prix))}</a>` : ''}
        ${Number.isInteger(d.delai) ? texteHtml('document_btp.editeur.dernier_prix.delai', { jours: d.delai }) : ''}
        ${reprendre ? `<button type="button" data-reprendre-prix>${texteHtml('document_btp.editeur.dernier_prix.reprendre')}</button>` : ''}</p>`);
      zone.querySelector('[data-reprendre-prix]')?.addEventListener('click', () => this.editeur.reprendreDernierPrix(l.lig_id, d.prix));
    });
  }

  /**
   * Ordre suivant (famille E hors ordre d'exécution) : bloc « Exécution » de la ligne (ordre parent, déjà réparti, reste ;
   * E17), lu une fois par version enregistrée du document.
   */
  sectionRepartition(zone, l) {
    const d = this.editeur.saisie.document;
    if (!this.estOrdre() || this.editeur.definition.type.tyd_code === TYPE_DOCUMENT.E_OE || !d.ent_id) return;
    const cle = `${d.ent_id}:${d.ent_version}`;
    if (this.repartition?.cle !== cle) this.repartition = { cle, promesse: api.execution.repartition(d.ent_id).catch(() => []) };
    this.repartition.promesse.then((liste) => {
      const info = liste.find((x) => x.lig_id === l.lig_id);
      if (info && zone.isConnected && !zone.querySelector('.execution-repartition')) zone.insertAdjacentHTML('beforeend', sectionRepartition(info));
    });
  }

  /**
   * Frais annexes dans le détail : sur une tranche F, bilan (prévu, ventilé, écart) et actions (répartir le reste,
   * figer) ; sur une ligne de prix, part reçue de chaque tranche de frais de sa portée et clé de ligne (% de la
   * tranche ou montant par unité ; vide : pas de clé).
   */
  sectionFrais(zone, l) {
    const ed = this.editeur;
    if (ed.definition.regles && ed.definition.regles.FRAIS_ANNEXES === false) return;
    const r = ed.resultat;
    const pm = ed.saisie.document.ent_precision_montant ?? 2;
    const lecture = !!ed.magasin.lectureSeule;
    const m = ed.magasin;
    const bilan = bilanTranche(r, l.lig_id);
    const libelle = (id) => r.lignes.find((x) => x.lig_id === id)?.lig_libelle_brut || texte('document_btp.panneaux.frais.defaut');
    if (bilan) {
      const pct = Number(bilan.prevu) ? ` (${formatLibre(Math.round(Number(bilan.ventile) / Number(bilan.prevu) * 1000) / 10, 1)} %)` : '';
      zone.insertAdjacentHTML('beforeend', `<section class="detail-frais"><h4>${texteHtml('document_btp.panneaux.frais.ventilation')}</h4>
        <dl class="calcul">
          <dt>${texteHtml('document_btp.panneaux.frais.prevu')}</dt><dd>${formatNombre(bilan.prevu, pm)}</dd>
          <dt>${texteHtml(bilan.cles ? 'document_btp.panneaux.frais.ventile_cles' : 'document_btp.panneaux.frais.ventile_prorata')}</dt><dd>${formatNombre(bilan.ventile, pm)}${pct}</dd>
          <dt>${texteHtml('document_btp.panneaux.frais.ventile_reel')}</dt><dd title="${texteHtml('document_btp.panneaux.frais.ventile_reel_aide')}">${formatNombre(bilan.ventile_reel, pm)}</dd>
          <dt>${texteHtml('document_btp.panneaux.frais.ecart')}</dt><dd class="${Number(bilan.ecart) ? 'manquant' : ''}">${formatNombre(bilan.ecart, pm)}</dd>
          <dt>${texteHtml('document_btp.panneaux.frais.portee')}</dt><dd>${echapper(bilan.portee_id ? libelle(bilan.portee_id) : '—')}</dd>
        </dl>
        ${lecture ? '' : `<div class="actions-ligne">
          <button type="button" data-frais="reste" title="${texteHtml('document_btp.panneaux.frais.reste_aide')}">${texteHtml('document_btp.panneaux.frais.reste')}</button>
          <button type="button" data-frais="figer" title="${texteHtml('document_btp.panneaux.frais.figer_aide')}">${texteHtml('document_btp.panneaux.frais.figer')}</button>
          ${bilan.cles ? `<button type="button" data-frais="prorata" title="${texteHtml('document_btp.panneaux.frais.prorata_aide')}">${texteHtml('document_btp.panneaux.frais.prorata')}</button>` : ''}
        </div>`}</section>`);
      const action = (quoi) => {
        // Identifiants temporaires négatifs consécutifs (prochainId du magasin ne change qu'après modification).
        let n = m.prochainId() + 1;
        const prochainId = () => --n;
        const cles = quoi === 'prorata' ? [] : quoi === 'figer' ? figerVentilation(r, { source: l.lig_id, prochainId }) : repartirReste(ed.entree(ed.saisie), r, l.lig_id, prochainId);
        if (!cles) { ed.surMessage?.(texte('document_btp.panneaux.frais.aucune_ligne')); return; }
        m.modifier((d) => remplacerCles(d, l.lig_id, cles), texte(`document_btp.etapes.frais_${quoi}`));
      };
      zone.querySelectorAll('[data-frais]').forEach((b) => b.addEventListener('click', () => action(b.dataset.frais)));
      return;
    }
    if (!this.regles.estLigneDePrix(ed.saisie.lignes, l) || l.lig_type_prix === 'F') return;
    const unites = (r.frais_annexes ?? []).filter((b) => dansPortee(ed.saisie.lignes, b, l.lig_id));
    if (!unites.length) return;
    const parts = partsLigne(r, l.lig_id);
    zone.insertAdjacentHTML('beforeend', `<section class="detail-frais"><h4>${texteHtml('document_btp.panneaux.frais.recus')}</h4>
      <table class="table-frais"><thead><tr><th>${texteHtml('document_btp.panneaux.frais.tranche')}</th><th>${texteHtml('document_btp.panneaux.frais.part')}</th><th>${texteHtml('document_btp.panneaux.frais.cle')}</th><th></th></tr></thead><tbody>
      ${unites.map((b) => {
        const k = cleLigne(ed.saisie.ventilations, b.lig_id, l.lig_id);
        const part = parts.filter((p) => p.source === b.lig_id).reduce((s, p) => s + Number(p.montant), 0);
        return `<tr data-source="${b.lig_id}"><td>${echapper(libelle(b.lig_id))}</td><td class="nombre">${part ? formatNombre(part, pm) : '—'}</td>
          <td><input class="nombre" data-cle-valeur value="${echapper(k ? formatLibre(k.vfr_valeur) : '')}" ${lecture ? 'disabled' : ''}
            title="${texteHtml('document_btp.panneaux.frais.cle_aide')}"></td><td data-cle-mode></td></tr>`;
      }).join('')}
      </tbody></table></section>`);
    zone.querySelectorAll('.table-frais tr[data-source]').forEach((tr) => {
      const source = Number(tr.dataset.source);
      const k = cleLigne(ed.saisie.ventilations, source, l.lig_id);
      const mode = creerCombo({ options: [{ valeur: 'P', libelle: texte('document_btp.panneaux.frais.mode_pct') }, { valeur: 'M', libelle: texte('document_btp.panneaux.frais.mode_unite') }], valeur: k?.vfr_mode ?? 'M', vide: false });
      mode.disabled = lecture;
      tr.querySelector('[data-cle-mode]').append(mode);
      const ecrire = () => {
        const saisie = tr.querySelector('[data-cle-valeur]').value.trim();
        const v = saisie === '' ? null : lireNombre(saisie);
        if (v === undefined) { ed.surMessage?.(texte('document_btp.editeur.nombre_invalide')); return; }
        const id = m.prochainId();
        m.modifier((d) => ecrireCle(d, source, { vfr_cible: 'LIGNE', vfr_lig_id: l.lig_id }, mode.valeurCombo || 'M', v, () => id), texte('document_btp.etapes.cle_frais'));
      };
      tr.querySelector('[data-cle-valeur]').addEventListener('change', ecrire);
      mode.addEventListener('change', () => { if (tr.querySelector('[data-cle-valeur]').value.trim() !== '') ecrire(); });
    });
  }
}
