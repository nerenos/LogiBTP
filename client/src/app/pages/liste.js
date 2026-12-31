import { ACTION_DROIT } from '@logibtp/socle';
import { texte, texteHtml, icone, iconeHtml, nouveau, existe } from '@logibtp/socle/dictionnaire';
import { echapper, formatNombre } from '@logibtp/socle/ui';
import { urlDocument, urlFiche, TYPE_FICHE, TYPE_DOCUMENT, TYPES_AVANCEMENT_MARCHE, MODULE_FACULTATIF, SUJET_FENETRE } from '../codes.js';
import { PageBase } from '@logibtp/navigation';
import { ListeDonnees } from '@logibtp/liste/ui';
import { PanneauArbres } from '@logibtp/bibliotheque/ui';
import { SOURCES_LISTE } from '../vues-liste.js';
import { FiltreRattachement, NIVEAUX } from '../structure/filtre-rattachement.js';
import { groupesThemes, titreMenu } from '../navigation/menus.js';
import { api } from '../api.js';
import { marquerArticles } from '../stock/marquer.js';
import { memoriserSuite } from '../suite-liste.js';
import { transformerDocument } from '../documents/transformation.js';
import { creerDepuisMarche } from '../structure/document-marche.js';
import { activerDepotFactures, choisirFactures, peutDeposerFacture, SOURCE_FE_RECUES } from '../facture-electronique/depot-facture.js';

/**
 * Types de documents créables depuis une vue : types du thème actifs pour la société, restreints au type filtré par la
 * vue (`type_element` = ou dans).
 */
function typesCreables(vue, app, themes) {
  const types = (themes.find((t) => t.thl_code === vue.definition.theme)?.thl_types ?? []).filter((t) => app.typeActif?.(t.code) !== false);
  const f = (vue.definition.filtres ?? []).find((x) => x.colonne === 'type_element');
  const filtres = f ? [f.valeur, ...(f.valeurs ?? [])].filter(Boolean).map(String) : null;
  return filtres ? types.filter((t) => filtres.includes(t.code)) : types;
}

/** Document créé depuis le marché filtré ou choisi, puis ouvert ; refus du serveur (marché sans commande validée…) affiché. */
async function ouvrirDepuisMarche(app, type, marche = null) {
  try {
    const d = await creerDepuisMarche(app, marche ? { ...type, marche } : type);
    if (d) app.naviguer(urlDocument(d.ent_id));
  } catch (e) { app.erreur(e); }
}

/**
 * Création d'un document d'un type (O1) : ordre d'exécution depuis le marché choisi (commandes du marché reprises),
 * ordre d'entretien depuis la fiche du matériel ; sinon nouveau document du type. rattachement() : élément qui filtre la
 * liste au moment du clic ({ projet | affaire | chantier | marche: id }), transmis à la pièce créée (T1231a, M17).
 */
export function creationType(type, app, rattachement = () => ({})) {
  if (type.code === TYPE_DOCUMENT.E_OE) {
    return {
      libelle: texte('pages_btp.liste.creation.ordre_execution', { type: type.libelle }),
      action: () => ouvrirDepuisMarche(app, { ...type, titre: texte('pages_btp.liste.creation.marche_a_lancer', { type: type.libelle }) }, rattachement().marche),
    };
  }
  // Situations et factures d'avancement : jamais vides, depuis le marché choisi.
  if (TYPES_AVANCEMENT_MARCHE.includes(type.code)) {
    return { libelle: texte('pages_btp.liste.creation.depuis_marche', { type: type.libelle }), action: () => ouvrirDepuisMarche(app, type, rattachement().marche) };
  }
  if (type.code === TYPE_DOCUMENT.E_ENT) {
    return { libelle: texte('pages_btp.liste.creation.ordre_entretien', { type: type.libelle }), action: () => app.naviguer('/liste/materiels') };
  }
  return { libelle: type.libelle, action: () => app.naviguer(`/document/nouveau?${new URLSearchParams({ type: type.code, ...rattachement() })}`) };
}

/** Bouton de création proposé par la liste, d'après la source de la vue ouverte. */
function creationDepuisVue(vue, app, themes = [], rattachement) {
  const source = vue?.definition?.source?.vue;
  // Documents et ordres : type du thème (ou de la vue) ; plusieurs types : bouton à liste de choix.
  if (source === 'documents' || source === 'ordres') {
    const types = typesCreables(vue, app, themes);
    if (!types.length) return null;
    if (types.length === 1) {
      const c = creationType(types[0], app, rattachement);
      return { libelle: `${icone('ajouter')} ${nouveau(types[0].libelle)}`, titre: c.libelle, action: c.action };
    }
    return { libelle: texte(`pages_btp.liste.creation.${source === 'ordres' ? 'ordre' : 'document'}`, { icone: icone('ajouter'), fleche: icone('liste_creer_choix') }), choix: types.map((t) => creationType(t, app, rattachement)) };
  }
  // Structure des affaires : fiches projet, affaire, chantier, marché.
  const structure = { projets: 'projet', affaires: 'affaire', chantiers: 'chantier', marches: 'marche', marches_st: 'marche' }[source];
  if (structure) return { libelle: `${icone('ajouter')} ${nouveau(texte(`pages_btp.liste.creer.${structure}`))}`, action: () => app.naviguer(`/fiche/${structure}/nouveau`) };
  if (source === 'elements') {
    const type = (vue.definition.filtres ?? []).find((f) => f.colonne === 'type' && ['OUVRAGE', 'ENSEMBLE'].includes(f.valeur))?.valeur ?? null;
    const libelle = `${icone('ajouter')} ${nouveau(texte(`pages_btp.liste.creer.${['OUVRAGE', 'ENSEMBLE'].includes(type) ? type : 'ARTICLE'}`))}`;
    return { libelle, action: () => app.naviguer(`/fiche/element/nouveau${type ? `?type=${type}` : ''}`) };
  }
  // Annuaire : création avec la première relation (casquette) filtrée par la vue (Clients, Fournisseurs…).
  if (source === 'personnes') {
    const casquette = (vue.definition.filtres ?? []).find((f) => f.colonne === 'casquettes')?.valeurs?.[0];
    return { libelle: `${icone('ajouter')} ${nouveau(texte(`pages_btp.liste.creer.${'personne'}`))}`, action: () => app.naviguer(`/fiche/personne/nouveau${casquette ? `?casquette=${casquette}` : ''}`) };
  }
  if (source === 'individus') return { libelle: `${icone('ajouter')} ${nouveau(texte(`pages_btp.liste.creer.${'individu'}`))}`, action: () => app.naviguer('/fiche/individu/nouveau') };
  const type = { salaries: 'salarie', materiels: 'materiel' }[source];
  if (!type) return null;
  return { libelle: `${icone('ajouter')} ${nouveau(texte(`pages_btp.liste.creer.${type === TYPE_FICHE.SALARIE ? 'salarie' : 'materiel'}`))}`, action: () => app.naviguer(`/fiche/${type}/nouveau`) };
}

/** Fiche de chaque source de liste (thèmes d'un seul type de fiche). */
const FICHE_PAR_SOURCE = {
  salaries: 'salarie', materiels: 'materiel', elements: 'element', personnes: 'personne', individus: 'individu',
  projets: 'projet', affaires: 'affaire', chantiers: 'chantier', marches: 'marche', marches_st: 'marche',
};

/**
 * SUPPRIMER sur les documents, une famille ou un type au moins, ou CREER : l'auteur d'un brouillon jamais validé le
 * supprime (B1226B-M17, Q5). Droits inconnus : oui ; le serveur juge chaque ligne.
 */
export function peutSupprimerDocuments(app) {
  const noeuds = ['documents', ...Object.keys(app.droits?.lignes ?? {}).filter((n) => n.startsWith('documents/'))];
  return noeuds.some((n) => app.peut(n, ACTION_DROIT.SUPPRIMER) || app.peut(n, ACTION_DROIT.CREER));
}

/** Document à supprimer, tel que le nomme la confirmation : numéro, tiers et montant HT de la vue, quand elle les porte (B1226B). */
export const decrireDocument = (l) => [
  l.numero ?? `#${l._id}`, l.client ?? l.fournisseur ?? l.tiers,
  l.total_ht === null || l.total_ht === undefined ? null : texte('document_btp.page.montant_ht', { montant: formatNombre(l.total_ht, 2) }),
].filter(Boolean).join(' · ');

/**
 * Consulter, copier, supprimer les éléments sélectionnés : thème d'un seul type de fiche, ou documents (en ligne).
 * Suppression : fiches au profil ADMIN (droit SUPPRIMER) ; documents à qui a SUPPRIMER sur au moins un type (T1223c, Q11),
 * le droit du type de chaque ligne et les autres refus étant contrôlés par le serveur.
 */
function actionsDepuisVue(vue, app, services, themes = []) {
  const source = vue?.definition?.source?.vue;
  const theme = themes.find((t) => t.thl_code === vue?.definition?.theme);
  const consulter = (l, e) => app.ouvrirElement({ id: l._id, type: l._type, ligne: l }, { nouvelleFenetre: Boolean(e && (e.ctrlKey || e.shiftKey || e.metaKey)) });
  if (source === 'documents') {
    return {
      consulter,
      copier: async (l) => {
        const rep = await api.copier(l._id);
        const id = rep.document?.ent_id ?? rep.ent_id;
        app.publier(SUJET_FENETRE.ENREGISTRE, { ids: [id], cree: true });
        // Copie d'un devis (T1223a, lot 14, Q20) : elle reste en brouillon, à supprimer si elle ne sert pas.
        const cle = rep.document?.ent_verrouille === false || rep.ent_verrouille === false ? 'pages_btp.liste.copie_brouillon' : 'pages_btp.liste.copie';
        app.message(texte(cle, { numero: rep.document?.ent_numero ?? rep.ent_numero ?? '' }), 'succes');
        await app.naviguer(urlDocument(id));
      },
      supprimer: peutSupprimerDocuments(app) ? (l) => api.supprimerDocument(l._id) : null,
      // Pièce validée : le serveur refuse sa suppression, elle n'est donc pas proposée (B1227B).
      supprimable: (l) => (l.verrouille ?? (l.statut ? l.statut !== 'Brouillon' : false)) !== true,
      decrire: decrireDocument,
      // Transformation d'un document validé (même fenêtre de choix que la page document) ; le document créé s'ouvre.
      autres: [{
        code: 'transformer', icone: icone('pages_btp_transformer'), libelle: texte('pages_btp.liste.transformer'), titre: texte('pages_btp.liste.transformer_aide'),
        actif: ([l]) => (l.verrouille ?? (l.statut ? l.statut !== 'Brouillon' : true)) !== false,
        action: async ([l], e) => {
          const cree = await transformerDocument({ entId: l._id, typeCode: l._type, numero: l.numero, objet: l.objet, app, message: (t, n) => app.message(t, n) });
          if (!cree) return;
          app.publier(SUJET_FENETRE.ENREGISTRE, { ids: [cree.ent_id], cree: true });
          app.message(`${cree.libelle} ${cree.ent_numero ?? ''} créé`, 'succes');
          await app.naviguer(urlDocument(cree.ent_id), { nouvelleFenetre: Boolean(e && (e.ctrlKey || e.shiftKey || e.metaKey)) });
        },
      }],
    };
  }
  const type = FICHE_PAR_SOURCE[source];
  if (!type || (theme?.thl_types?.length ?? 0) > 1) return null;
  // Bibliothèque, module Stock actif : marquage en masse des articles sélectionnés.
  const marquer = type === TYPE_FICHE.ELEMENT && app.moduleActif(MODULE_FACULTATIF.STOCK) ? [{
    code: 'marquer', icone: icone('pages_btp_marquer'), libelle: texte('pages_btp.liste.marquer'), titre: texte('pages_btp.liste.marquer_aide'),
    actif: (lignes) => lignes.length > 0,
    action: async (lignes) => {
      const n = await marquerArticles(lignes.map((l) => Number(l._id)));
      if (n !== null) { app.message(texte('pages_btp.liste.marques', { nombre: n }), 'succes'); app.publier(SUJET_FENETRE.ENREGISTRE, { ids: lignes.map((l) => l._id) }); }
    },
  }] : [];
  return {
    consulter,
    copier: (l, e) => app.naviguer(`${urlFiche(type, l._id)}?copie=1`, { nouvelleFenetre: Boolean(e && (e.ctrlKey || e.shiftKey || e.metaKey)) }),
    supprimer: app.estAdmin() ? (l) => services.fiche.supprimer(type, l._id) : null,
    ...(marquer.length ? { autres: marquer } : {}),
  };
}

/**
 * Liste (module Liste) : /liste/<thème>?vue=<id>[&projet=CODE&affaire=CODE&chantier=CODE&marche=CODE] (filtre par
 * rattachement : barre des listes de documents, colonnes de même nom des autres listes). Le thème et la vue choisis sont reportés dans l'URL. La page est
 * conservée quand on ouvre une fiche : au retour, elle retrouve ses lignes et sa position, puis se contrôle.
 */
/** Colonnes d'identifiant de ressource acceptées dans l'adresse d'une liste (filtre posé par les fiches). */
const COLONNES_RESSOURCE = ['salarie_id', 'materiel_id'];

/**
 * Fournisseur de la liste dont les refus de droit (403) deviennent « Votre profil ne donne pas accès à ces données »
 * (campagne T1223a, lot 9, Q10) au lieu du code du droit, sous une liste vide.
 */
export function refusExplique(fournisseur) {
  return new Proxy(fournisseur, {
    get(cible, nom, recepteur) {
      const v = Reflect.get(cible, nom, recepteur);
      if (typeof v !== 'function') return v;
      return (...args) => {
        const r = v.apply(cible, args);
        return r instanceof Promise ? r.catch((e) => { throw e?.statut === 403 ? Object.assign(new Error(texte('pages_btp.liste.acces_refuse')), { statut: 403, code: e.code }) : e; }) : r;
      };
    },
  });
}

/** Module facultatif dont dépend chaque thème de liste : module coupé, ses vues ne rendraient que des lignes absentes (B1228A-M13). */
const MODULE_THEME = Object.freeze({
  sav_equipements: MODULE_FACULTATIF.SAV, ordres: MODULE_FACULTATIF.EXECUTION,
  stk_mouvements: MODULE_FACULTATIF.STOCK, stk_lots: MODULE_FACULTATIF.STOCK, stock_documents: MODULE_FACULTATIF.STOCK, stock_reservations: MODULE_FACULTATIF.STOCK, depots: MODULE_FACULTATIF.STOCK,
  pointages: MODULE_FACULTATIF.POINTAGE, pointages_materiel: MODULE_FACULTATIF.POINTAGE, repas: MODULE_FACULTATIF.POINTAGE,
  st_ao: MODULE_FACULTATIF.SOUS_TRAITANCE, st_commandes: MODULE_FACULTATIF.SOUS_TRAITANCE, st_factures: MODULE_FACULTATIF.SOUS_TRAITANCE, marches_st: MODULE_FACULTATIF.SOUS_TRAITANCE,
  fe_recues: MODULE_FACULTATIF.FACTURE_ELECTRONIQUE, fe_flux: MODULE_FACULTATIF.FACTURE_ELECTRONIQUE,
});

/** Thème de liste utilisable : sans module, ou module actif pour la société. */
export const themeActif = (app, theme) => !MODULE_THEME[theme] || app.moduleActif?.(MODULE_THEME[theme]) !== false;

/** Fournisseur de la liste sans les thèmes ni les vues des modules désactivés. */
export function sansModulesInactifs(fournisseur, app) {
  const filtres = {
    themes: async (...a) => (await fournisseur.themes(...a)).filter((t) => themeActif(app, t.thl_code)),
    vues: async (...a) => (await fournisseur.vues(...a)).filter((v) => themeActif(app, v.vli_theme)),
  };
  return new Proxy(fournisseur, {
    get(cible, nom) {
      if (filtres[nom]) return filtres[nom];
      const v = Reflect.get(cible, nom, cible);
      return typeof v === 'function' ? v.bind(cible) : v;
    },
  });
}

/** Nœud de droits des pages de liste. */
const NOEUD_LISTES = 'listes';

export class PageListe extends PageBase {
  static conserver = true;
  icone = icone('pages_btp_liste');

  async ouvrir() {
    const app = this.app;
    // Sans le droit « listes » (T1223c, M15) : message seul, aucune lecture (le serveur répondrait 403).
    if (app.acces?.(NOEUD_LISTES) === false) {
      this.titre = texte('pages_btp.liste.titre');
      this.conteneur.innerHTML = `<div class="page-liste"><p class="aide">${texteHtml('pages_btp.liste.acces_refuse')}</p></div>`;
      app.majPage();
      return;
    }
    // Module coupé (adresse gardée en favori) : dit pourquoi, au lieu d'une liste toujours vide (B1228A-M13).
    if (this.params.theme && !themeActif(app, this.params.theme)) {
      this.titre = titreMenu(`/liste/${this.params.theme}`) ?? texte('pages_btp.liste.titre');
      this.conteneur.innerHTML = `<div class="page-liste"><p class="aide" role="alert">${texteHtml('pages_btp.liste.module_inactif')}</p></div>`;
      app.majPage();
      return;
    }
    this.conteneur.innerHTML = `<div class="page-liste"><div class="page-liste-ressource filtre-rattachement" hidden></div><div class="page-liste-filtre" hidden></div><div class="page-liste-zone"></div></div>`;
    const s = await app.services();
    // Rattachement demandé par l'adresse (raccourcis des fiches projet, affaire, chantier, marché).
    const codes = Object.fromEntries(NIVEAUX.filter((n) => this.requete[n.type]).map((n) => [n.type, this.requete[n.type]]));
    const refs = await s.structure?.referentiels().catch(() => null) ?? null;
    let premier = true;
    // Ressource demandée par l'adresse (fiches salarié, intérimaire, matériel : derniers pointages) : colonne d'identifiant + libellé.
    const colonneRessource = COLONNES_RESSOURCE.find((c) => this.requete[c]);
    this.ressource = colonneRessource ? { colonne: colonneRessource, valeur: this.requete[colonneRessource], libelle: this.requete.ressource ?? this.requete[colonneRessource], retiree: false } : null;
    this.liste = new ListeDonnees(this.conteneur.querySelector('.page-liste-zone'), {
      fournisseur: refusExplique(sansModulesInactifs(s.liste, app)),
      // Suite des lignes affichées confiée à la fenêtre : précédent / suivant dans la fiche ouverte (suite-liste.js).
      ouvrir: (l) => {
        memoriserSuite([...new Set(this.liste.lignesAffichees().map((x) => app.urlElement({ id: x._id, type: x._type, ligne: x })))], app.routeur?.cle ?? location.pathname);
        return app.ouvrirElement(l, { nouvelleFenetre: l.nouvelleFenetre });
      },
      message: (t, n) => app.message(t, n),
      // Requête manuelle : profil ADMIN, contrôlée côté serveur.
      peutRequete: app.estAdmin(),
      peutGererThemes: app.peutGererThemes(),
      // Combo des thèmes regroupée comme les menus du bandeau.
      groupeTheme: (t) => groupesThemes().get(t.thl_code) ?? null,
      creation: (vue) => creationDepuisVue(vue, app, this.liste?.themes ?? [], () => this.filtre?.rattachement() ?? {}),
      actionsElements: (vue) => actionsDepuisVue(vue, app, s, this.liste?.themes ?? []),
      // Impression de la vue (recherche en cours comprise) ou d'étiquettes (module Édition) ; factures reçues à traiter :
      // import d'une facture reçue hors plateforme (lot 14 de la facturation électronique).
      actionsVue: (vue) => [...(vue?.definition?.source?.vue === SOURCE_FE_RECUES && peutDeposerFacture(app) ? [{
        icone: icone('facture_electronique_btp_importer'), libelle: texte('facture_electronique_btp.depot.importer'), titre: texte('facture_electronique_btp.depot.importer_aide'),
        action: () => choisirFactures(app),
      }] : []), ...(vue?.vli_id ? [{
        icone: icone('pages_btp_imprimer'), libelle: texte('pages_btp.fiche.imprimer'), titre: texte('pages_btp.liste.imprimer_aide'),
        action: () => {
          const recherche = this.liste?.recherche ? `&recherche=${encodeURIComponent(this.liste.recherche)}` : '';
          app.naviguer(`/edition?source=liste&id=${vue.vli_id}${recherche}`, { nouvelleFenetre: true });
        },
      }] : [])],
      surVue: ({ theme, vue }) => { this.filtre?.rendre(); this.#rendreRessource(); this.#vueChoisie(theme, vue); },
      // Codes des filtres de la vue en clair : type de pièce du thème, autres codes au dictionnaire.
      libelleValeur: (colonne, valeur, vue) => (this.liste?.themes ?? []).find((t) => t.thl_code === vue?.definition?.theme)?.thl_types
        ?.find((t) => colonne === 'type_element' && t.code === valeur)?.libelle
        ?? (existe(`pages_btp.liste.valeurs.${colonne}.${valeur}`) ? texte(`pages_btp.liste.valeurs.${colonne}.${valeur}`) : null),
      filtresVue: (vue) => {
        const source = vue?.definition?.source?.vue ?? null;
        const colonnes = (SOURCES_LISTE[source]?.colonnes ?? []).map((c) => c[0]);
        const ressource = this.ressource ? { [this.ressource.colonne]: !this.ressource.retiree && colonnes.includes(this.ressource.colonne) ? [String(this.ressource.valeur)] : null } : {};
        if (!this.filtre) return ressource;
        const f = { ...ressource, ...this.filtre.filtresPour(source, colonnes, premier ? codes : null) };
        premier = false;
        return f;
      },
      // Vues de la bibliothèque : arbres des familles et des natures dans le panneau ancrable (filtres fam_id, nat_id).
      panneau: ({ vue, conteneur, liste }) => (vue.definition?.source?.vue === 'elements' ? new PanneauArbres({ conteneur, liste, fournisseur: s.bibliotheque }) : null),
      // Éléments de la bibliothèque glissables vers un document (autre fenêtre) : article ou ouvrage, même société.
      // Identifiant : _id (colonne id de la source) ; type ARTICLE / OUVRAGE par la colonne type si elle est affichée
      // (sinon article : l'élément est relu au dépôt, un ouvrage est inséré avec ses composantes).
      glisser: ({ ligne, definition }) => (definition?.source?.vue === 'elements' && ligne._id
        ? {
          type: ligne.type === 'ENSEMBLE' ? 'application/x-logibtp-ensemble' : ligne.type === 'OUVRAGE' ? 'application/x-logibtp-ouvrage' : 'application/x-logibtp-article',
          rang: { ENSEMBLE: 2, OUVRAGE: 1 }[ligne.type] ?? 0,
          valeur: { id: Number(ligne._id), code: ligne.code, bib: ligne.bib_code, type: ligne.type ?? null, societe: location.host },
          texte: `${ligne.code ?? ''} ${ligne.libelle ?? ''}`.trim(),
        }
        : null),
    });
    // Factur-X ou XML glissé sur la liste des factures reçues : même traitement qu'un flux reçu (lot 14), liste revérifiée.
    this.retirerDepot = activerDepotFactures(this.conteneur.querySelector('.page-liste-zone'), {
      app, accepte: () => this.liste?.vue?.definition?.source?.vue === SOURCE_FE_RECUES, apres: () => this.liste.verifier().catch(() => {}),
    });
    if (refs) {
      this.filtre = new FiltreRattachement(this.conteneur.querySelector('.page-liste-filtre'), {
        liste: this.liste, refs, surChange: () => this.#vueChoisie(this.liste.theme, this.liste.vue?.vli_id ?? null),
      });
    }
    if (this.params.theme) this.liste.theme = this.params.theme;
    // Fiche enregistrée dans cette fenêtre ou dans une autre : rafraîchissement ciblé des lignes.
    this.desabonner = [
      app.abonner(SUJET_FENETRE.ENREGISTRE, ({ ids, cree }) => (cree ? this.liste.verifier() : this.liste.rafraichirLignes(ids)).catch(() => {})),
      app.abonner(SUJET_FENETRE.THEMES, () => this.liste.chargerThemes().then(() => this.liste.chargerVues()).catch(() => {})),
    ];
    await this.liste.demarrer(this.requete.vue ? Number(this.requete.vue) : null);
  }

  #vueChoisie(theme, vue) {
    const t = this.liste.themes.find((x) => x.thl_code === theme);
    this.icone = t?.thl_icone || icone('pages_btp_liste');
    // Titre = entrée de menu (T1223d, R1) : celle de la vue, sinon celle du thème, suivie de la vue si ce n'est pas celle d'ouverture.
    this.vueOuverture ??= { theme, vue: this.requete.vue ? null : vue };
    const duTheme = titreMenu(`/liste/${theme}`) ?? t?.thl_libelle;
    const ouverture = this.vueOuverture.theme === theme && this.vueOuverture.vue === vue;
    this.titre = titreMenu(`/liste/${theme}?vue=${vue}`)
      ?? ([duTheme, ouverture && titreMenu(`/liste/${theme}`) ? null : this.liste.vue?.vli_nom].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(' – ')
        || texte('pages_btp.liste.titre'));
    const ressource = this.ressource && !this.ressource.retiree ? { [this.ressource.colonne]: this.ressource.valeur, ressource: this.ressource.libelle } : {};
    const url = this.app.routeur.url('liste', { theme }, { vue, ...(this.filtre?.codes() ?? {}), ...ressource });
    if (this.app.routeur.page === this) this.app.routeur.remplacerUrl(url);
    this.app.majPage();
  }

  /** Pastille de la ressource filtrée (adresse) avec le bouton qui la retire ; masquée si la source n'a pas la colonne. */
  #rendreRessource() {
    const zone = this.conteneur.querySelector('.page-liste-ressource');
    const r = this.ressource;
    const source = this.liste.vue?.definition?.source?.vue ?? null;
    const actif = r && !r.retiree && (SOURCES_LISTE[source]?.colonnes ?? []).some((c) => c[0] === r.colonne);
    zone.hidden = !actif;
    if (!actif) { zone.replaceChildren(); return; }
    zone.innerHTML = `<span class="filtre-rattachement-titre">${texteHtml('pages_btp.liste.ressource.titre')}</span><span class="pastille cochee">${echapper(r.libelle)}</span>
      <button type="button" data-effacer title="${texteHtml('pages_btp.liste.ressource.retirer')}">${iconeHtml('retirer')} ${texteHtml('pages_btp.liste.ressource.effacer')}</button>`;
    zone.querySelector('[data-effacer]').addEventListener('click', () => {
      r.retiree = true;
      this.liste.definirFiltreExterne(r.colonne, null);
      this.#rendreRessource();
      this.#vueChoisie(this.liste.theme, this.liste.vue?.vli_id ?? null);
    });
  }

  async reprendre() { this.liste?.verifier().catch(() => {}); }

  fermer() {
    this.retirerDepot?.();
    this.desabonner?.forEach((f) => f());
    this.liste?.detruire();
  }
}
