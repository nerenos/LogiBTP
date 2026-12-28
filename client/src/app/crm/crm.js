import { texte, texteHtml, icone, iconeHtml, textesParCode } from '@logibtp/socle/dictionnaire';
import { echapper, htmlSur, formatDateHeure, formatHeure, ouvrirDialogue } from '@logibtp/socle/ui';
import { dateLocale, ajouterJours } from '@logibtp/socle';
import { NATURES_NOTE, ETATS_NOTE, ETATS_CLOS, NATURE_NOTE, ETAT_NOTE, LONGUEUR_OBJET } from '@logibtp/crm';
import { lireMail } from '@logibtp/ged';
import { api } from '../api.js';
import { lireIndividusStructure } from '../panneaux-btp.js';
import { SUJET_FENETRE, TYPE_FICHE } from '../codes.js';

// Outils communs des écrans du CRM (module CRM, ANALYSE-MODULE-CRM.md) : contexte de l'utilisateur, individus de notre
// structure, libellés, échéances, saisie d'une note, courriel déposé, zone de texte mis en forme.

/** Cadenas des listes : contenu masqué à l'utilisateur, ou note privée ou personnelle qu'il peut lire (qui d'autre la voit, au survol). */
export function marqueProtegee(n) {
  const code = n?.masquee === 'PRIVEE' || (n?.prive && !n.masquee) ? 'prive_titre' : n?.masquee || n?.rgpd ? 'rgpd_titre' : null;
  return code ? `<span title="${texteHtml(`crm_btp.note.${code}`)}">${iconeHtml('verrou')}</span> ` : '';
}

/** Contexte de l'utilisateur (individu, services, droits, types), lu une fois par fenêtre. */
export function contexteCrm(app) {
  app.contexteCrm ??= api.crm.contexte().catch((e) => { app.contexteCrm = null; throw e; });
  return app.contexteCrm;
}

/** Fiches dont l'enregistrement change la liste des individus de la structure. */
const FICHES_INDIVIDUS = [TYPE_FICHE.SALARIE, TYPE_FICHE.INDIVIDU];

/**
 * Individus de notre structure (responsables, destinataires) pour les combos, lus une fois par fenêtre ; relus après
 * l'enregistrement d'un salarié ou d'un individu (dans cette fenêtre ou une autre). Un échec n'est pas gardé.
 */
export async function individusCrm(app) {
  app.suiviIndividusCrm ??= app.abonner(SUJET_FENETRE.ENREGISTRE, (e) => { if (FICHES_INDIVIDUS.includes(e?.type)) app.individusCrm = null; });
  app.individusCrm ??= app.services().then((s) => lireIndividusStructure(s.annuaire)).catch(() => { app.individusCrm = null; return []; });
  return app.individusCrm;
}

export const libelleNature = (code) => NATURES_NOTE.find((n) => n.valeur === code)?.libelle ?? code;
export const iconeNature = (code) => NATURES_NOTE.find((n) => n.valeur === code)?.icone ?? icone('crm_btp_puce');
export const libelleEtat = (code) => ETATS_NOTE.find((e) => e.valeur === code)?.libelle ?? code;
export const estClose = (note) => ETATS_CLOS.includes(note.etat);


/** Valeur d'un champ datetime-local pour une date ISO (heure locale). */
export function versChampDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
}

/** Date ISO (UTC) d'un champ datetime-local ; vide → null. */
export const depuisChampDate = (v) => (v ? new Date(v).toISOString() : null);

/** Échéance d'une note, ou début et fin d'un rendez-vous (« 02/11/2026 09:00 – 10:30 », jour répété s'il change). */
export function plageNote(note) {
  if (!note.echeance) return '';
  const debut = formatDateHeure(note.echeance);
  if (!note.fin) return debut;
  const memeJour = dateLocale(new Date(note.echeance)) === dateLocale(new Date(note.fin));
  return texte('crm_btp.liste.plage', { debut, fin: memeJour ? formatHeure(note.fin) : formatDateHeure(note.fin) });
}

/** Fin d'un rendez-vous dont le début est déplacé : la durée est gardée. */
export const finDecalee = (note, echeance) => (note.fin && note.echeance && echeance
  ? new Date(new Date(echeance).getTime() + new Date(note.fin).getTime() - new Date(note.echeance).getTime()).toISOString() : note.fin);

/** Échéance d'une note : texte et classe (en retard si dépassée, ou rendez-vous fini, et note ouverte). */
export function echeanceNote(note) {
  if (!note.echeance) return { texte: '', classe: '', html: '' };
  const retard = !estClose(note) && new Date(note.fin ?? note.echeance) < new Date();
  const t = plageNote(note);
  return { texte: t, classe: retard ? 'crm-retard' : '', html: `${retard ? marqueRetard() : ''}${echapper(t)}` };
}

/** Marque d'un retard (WCAG 1.4.1) : icône nommée, en plus du rouge. */
export const marqueRetard = () => `<span class="crm-retard-marque" role="img" aria-label="${texteHtml('crm_btp.liste.retard')}" title="${texteHtml('crm_btp.liste.retard')}">${iconeHtml('avertissement')}</span> `;

/** Pastille d'état d'une note. */
export const pastilleEtat = (note) => `<span class="crm-etat crm-etat-${String(note.etat).toLowerCase()}">${echapper(libelleEtat(note.etat))}</span>`;

const COULEURS_RAPPEL = textesParCode('crm_btp.couleurs_rappel', ['ROUGE', 'ORANGE', 'VERT']);

/** Pastille de couleur d'un rappel (rouge, orange, vert). */
export const pastilleRappel = (r) => (r.couleur ? `<span class="crm-pastille crm-pastille-${r.couleur.toLowerCase()}" title="${COULEURS_RAPPEL[r.couleur] ?? ''}"></span>` : '<span class="crm-pastille"></span>');

/** Description d'un rappel : à date, ou n jours avant l'échéance. */
export function libelleRappel(r, seuils = null) {
  if (r.type === 'DATE') return texte('crm_btp.rappel.le', { quand: formatDateHeure(r.quand) });
  const j = r.delai_jours ?? seuils?.orange;
  const avant = j === null || j === undefined ? texte('crm_btp.rappel.avant') : texte('crm_btp.rappel.jours_avant', { jours: j });
  return texte('crm_btp.rappel.echeance', { avant, reference: r.reference ? ` (${formatDateHeure(r.reference)})` : '' });
}

/** Nouvelle date proposée d'un rappel reporté : demain, à l'heure du rappel à date, sinon à 9 h. */
export function reportPropose(rappel, maintenant = new Date()) {
  const quand = rappel.type === 'DATE' && rappel.quand ? new Date(rappel.quand) : null;
  const demain = new Date(`${ajouterJours(dateLocale(maintenant), 1)}T00:00:00`);
  demain.setHours(quand?.getHours() ?? 9, quand?.getMinutes() ?? 0, 0, 0);
  return demain.toISOString();
}

/**
 * « Reporter » un rappel (B1227A) : demande la nouvelle date et heure, et le remet à cette date (un rappel avant
 * échéance devient un rappel à date ; la note n'est pas modifiée). Renvoie les rappels de la note, ou null (annulé).
 */
export async function reporterRappel(rappel) {
  const quand = await ouvrirDialogue({
    titre: texte('crm_btp.rappels.reporter'), valeurAnnulation: null, focus: '[data-report]',
    html: `<label class="dialogue-saisie">${texteHtml('crm_btp.rappels.reporter_au')} <input type="datetime-local" data-avenir data-report value="${versChampDate(reportPropose(rappel))}"></label>`,
    boutons: [{ libelle: texte('commun.annuler'), valeur: null }, { libelle: texte('crm_btp.rappels.reporter'), valeur: (d) => depuisChampDate(d.querySelector('[data-report]').value), principal: true }],
  });
  return quand ? api.crm.modifierRappel(rappel.id, { type: 'DATE', quand, delai_jours: null, ind_id: null }) : null;
}

/**
 * Résultat à viser d'après la touche (B1227A) : rang du résultat, -1 pour le champ de recherche, null si la touche ne
 * concerne pas le parcours. `rang` : résultat qui a le focus (-1 : le champ). ↓ entre dans les résultats puis descend,
 * ↑ remonte (jusqu'au champ), Échap revient au champ.
 */
export function rangVise(touche, rang, nombre) {
  if (!nombre) return null;
  if (touche === 'ArrowDown') return Math.min(rang + 1, nombre - 1);
  if (rang >= 0 && touche === 'ArrowUp') return rang - 1;
  return rang >= 0 && touche === 'Escape' ? -1 : null;
}

/** Clavier d'une zone de recherche (`data-recherche`) et de ses résultats (`data-choix`, des boutons : Entrée choisit). */
export function parcourirResultats(zone) {
  zone.addEventListener('keydown', (e) => {
    const champ = zone.querySelector('[data-recherche]');
    const boutons = [...zone.querySelectorAll('[data-choix]')];
    const rang = boutons.indexOf(e.target);
    if (rang < 0 && e.target !== champ) return;
    const vise = rangVise(e.key, rang, boutons.length);
    if (vise === null) return;
    e.preventDefault();
    e.stopPropagation();
    (vise < 0 ? champ : boutons[vise]).focus();
  });
}

/** Lien HTML vers l'élément principal d'une note. */
export function lienElement(e) {
  if (!e) return '';
  const texte = `${e.icone ? `${e.icone} ` : ''}${echapper(e.libelle)}`;
  return e.url ? `<a href="${echapper(e.url)}">${texte}</a>` : texte;
}

/** Note à créer : valeurs par défaut (lien vers l'élément de départ, objet, service et échéance proposés). */
export function nouvelleSaisie({ nature = NATURE_NOTE.ACTION, etat = ETAT_NOTE.A_FAIRE, element = null, parent = null, objet = '', srv = null, echeance = null, fin = null } = {}) {
  return {
    nature, etat, tno_id: null, srv_id: srv, objet, message_html: null, responsable_id: null, echeance, fin, parent_id: parent,
    prive: false, rgpd: false, dans_fil: false, liens: element ? [{ type_element: element.type, id_element: String(element.id), principal: true }] : [], destinataires: [],
  };
}

/**
 * Types de note proposés à la saisie (B1228A-M14) : actifs, et réservés à un service aux seuls membres de ce service et à
 * l'administrateur (le serveur refuse les autres) ; `garde` : type déjà porté par la note, toujours présent.
 */
export function typesSaisissables(ctx, garde = null) {
  const services = new Set((ctx.services ?? []).map((s) => s.id));
  return (ctx.types ?? []).filter((t) => t.id === garde || (t.actif !== false && (!t.srv_id || ctx.admin || services.has(t.srv_id))));
}

/**
 * Note à créer depuis son adresse (`/crm/note/nouveau?…`) : une tâche a pour responsable son auteur, sauf `a_prendre`
 * (responsable vide, posé ensuite par `appliquerDemande` pour une demande de validation). `type` : code du type de note (actif). Service inconnu ou inactif, type inconnu et échéance illisible :
 * ignorés.
 */
export function saisieDepuisAdresse(r, ctx) {
  const instantIso = (v) => { const d = new Date(v ?? NaN); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
  const s = nouvelleSaisie({
    nature: NATURES_NOTE.some((n) => n.valeur === r.nature) ? r.nature : NATURE_NOTE.ACTION,
    element: r.type_element && r.id_element ? { type: r.type_element, id: r.id_element } : null,
    parent: r.parent ? Number(r.parent) : null,
    objet: (r.objet ?? '').slice(0, LONGUEUR_OBJET),
    srv: ctx.tous_services.find((x) => x.id === Number(r.srv))?.id ?? null,
    echeance: instantIso(r.echeance),
    fin: instantIso(r.fin),
  });
  if (s.nature === NATURE_NOTE.TACHE && !r.a_prendre) s.responsable_id = ctx.individu_id;
  if (r.type) s.tno_id = typesSaisissables(ctx).find((t) => t.code === r.type)?.id ?? null;
  return s;
}

/**
 * Service choisi sur une note neuve : une tâche confiée à un service est à prendre par ses membres, le responsable posé
 * d'office (l'auteur, `parDefaut`) est donc retiré (T1223d, plan 6, Q3). Un responsable choisi à la main, une tâche déjà
 * enregistrée ou une autre nature : inchangé. Renvoie vrai si le responsable a été retiré.
 */
export function confierAuService(saisie, { parDefaut = null } = {}) {
  if (saisie.nature !== NATURE_NOTE.TACHE || !saisie.srv_id || parDefaut === null || saisie.responsable_id !== parDefaut) return false;
  saisie.responsable_id = null;
  return true;
}

/**
 * Demande de validation : service, responsable et destinataires proposés par le serveur (`DemandesValidationBtp`), pour
 * qu'elle arrive toujours à quelqu'un. Sans service proposé, celui de la note est gardé.
 */
export function appliquerDemande(saisie, demande) {
  saisie.srv_id = demande.srv_id ?? saisie.srv_id;
  saisie.responsable_id = demande.responsable?.id ?? null;
  saisie.destinataires = demande.destinataires.map((d) => d.id);
  return saisie;
}

/** Phrase qui dit, avant l'enregistrement, qui recevra la demande de validation. */
export function quiRecoit(demande) {
  const noms = demande.destinataires.map((d) => d.libelle).join(', ');
  if (demande.responsable && noms) return texte('crm_btp.note.demande.responsable_et', { responsable: demande.responsable.libelle, noms });
  if (demande.responsable) return texte('crm_btp.note.demande.responsable', { responsable: demande.responsable.libelle });
  return noms ? texte('crm_btp.note.demande.valideurs', { noms }) : texte('crm_btp.note.demande.personne');
}

/** Saisie d'une note lue (détail du serveur) pour l'enregistrer de nouveau. */
export function saisieDeNote(d) {
  const n = d.note;
  return {
    nature: n.nature, etat: n.etat, tno_id: n.tno_id, srv_id: n.srv_id, objet: n.objet, message_html: n.message_html, responsable_id: n.responsable_id,
    echeance: n.echeance, fin: n.fin ?? null, parent_id: n.parent_id, prive: n.prive, rgpd: n.rgpd, dans_fil: n.dans_fil,
    liens: d.liens.map((l, i) => ({ type_element: l.type, id_element: l.id, principal: i === 0 })),
    destinataires: d.destinataires.map((x) => x.ind_id), maj_le: n.maj_le,
  };
}

/** Texte brut en HTML (paragraphes échappés). */
export const texteEnHtml = (texte) => String(texte ?? '').split(/\n{2,}/).map((p) => `<p>${echapper(p).replace(/\n/g, '<br>')}</p>`).join('');

/** Fichier courriel (.eml, .msg) ? */
export const estCourriel = (fichier) => /\.(eml|msg)$/i.test(fichier?.name ?? '');

/**
 * Note créée depuis un courriel déposé : objet, expéditeur et date dans le message, type COURRIEL, pour mémo ; le
 * fichier du courriel est rangé dans la GED de la note. Renvoie le détail de la note créée.
 */
export async function noteDepuisCourriel(app, fichier, element) {
  const mail = await lireMail(fichier);
  const ctx = await contexteCrm(app);
  const s = nouvelleSaisie({ etat: ETAT_NOTE.MEMO, element });
  s.tno_id = typesSaisissables(ctx).find((t) => t.code === 'COURRIEL')?.id ?? null;
  s.objet = (mail.objet || fichier.name).slice(0, 200);
  s.message_html = `<p><b>${texteHtml('crm_btp.courriel.de')}</b> ${echapper(mail.de)}${mail.a ? `<br><b>${texteHtml('crm_btp.courriel.a')}</b> ${echapper(mail.a)}` : ''}${mail.date ? `<br><b>${texteHtml('crm_btp.courriel.date')}</b> ${echapper(formatDateHeure(mail.date))}` : ''}</p>${texteEnHtml(mail.message)}`;
  const d = await api.crm.creer(s);
  const { ged } = await app.services();
  await ged.deposer({ fichier, nom_fichier: fichier.name, meta: { titre: s.objet, categorie: 'crm', type_element: 'crm_note', id_element: String(d.note.id), date_document: mail.date?.slice(0, 10) ?? null } });
  return d;
}

/**
 * Zone de texte mis en forme (gras, italique, souligné, listes) : contenteditable, HTML relu par htmlSur (même liste
 * blanche que le serveur). Renvoie { element, valeur() }.
 */
export function zoneRiche(html, { lecture = false, surChange = () => {}, libelle = null } = {}) {
  const div = document.createElement('div');
  div.className = 'crm-riche';
  div.innerHTML = `${lecture ? '' : `<div class="crm-riche-outils" role="toolbar" aria-label="${texteHtml('crm_btp.riche.barre')}">
    <button type="button" data-cmd="bold" title="${texteHtml('crm_btp.riche.gras')}"><b>${texteHtml('crm_btp.riche.gras_court')}</b></button><button type="button" data-cmd="italic" title="${texteHtml('crm_btp.riche.italique')}"><i>${texteHtml('crm_btp.riche.italique_court')}</i></button>
    <button type="button" data-cmd="underline" title="${texteHtml('crm_btp.riche.souligne')}"><u>${texteHtml('crm_btp.riche.souligne_court')}</u></button><button type="button" data-cmd="insertUnorderedList" title="${texteHtml('crm_btp.riche.puces')}">${iconeHtml('crm_btp_liste_puces')}</button>
    <button type="button" data-cmd="insertOrderedList" title="${texteHtml('crm_btp.riche.numeros')}">${iconeHtml('crm_btp_liste_numeros')}</button><button type="button" data-cmd="removeFormat" title="${texteHtml('crm_btp.riche.effacer')}">${iconeHtml('crm_btp_effacer_forme')}</button></div>`}
    <div class="crm-riche-texte" ${lecture ? '' : `contenteditable="true" role="textbox" aria-multiline="true" aria-label="${echapper(libelle ?? texte('crm_btp.riche.zone'))}"`}>${htmlSur(html ?? '')}</div>`;
  const zone = div.querySelector('.crm-riche-texte');
  // Sélection de la zone gardée quand le focus passe sur la barre (clavier), rétablie avant la commande.
  let plage = null;
  const garder = () => { const s = getSelection(); if (s.rangeCount && zone.contains(s.anchorNode)) plage = s.getRangeAt(0).cloneRange(); };
  zone.addEventListener('blur', garder);
  // Souris : mousedown sans perte de la sélection ; la commande part au clic (souris, Entrée ou Espace : WCAG 2.1.1).
  div.querySelectorAll('[data-cmd]').forEach((b) => {
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      if (document.activeElement !== zone) {
        zone.focus();
        if (plage) { const s = getSelection(); s.removeAllRanges(); s.addRange(plage); }
      }
      document.execCommand(b.dataset.cmd);
      surChange();
    });
  });
  zone.addEventListener('input', () => surChange());
  return { element: div, valeur: () => { const h = htmlSur(zone.innerHTML).trim(); return h && zone.textContent.trim() ? h : null; } };
}
