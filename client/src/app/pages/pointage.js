import { gabaritPanneau, brancherPanneau } from '../panneau-lateral.js';
import { ajouterJours, aujourdhui } from '@logibtp/socle';
import { PageBase } from '@logibtp/navigation';
import { echapper, creerCombo, actionDe, lirePreferences, ecrirePreferences, confirmer, saisir, formatDateHeure, formatDate, telechargerCsv, formatJour, nomCompte } from '@logibtp/socle/ui';
import {
  controlerSemaine, MESSAGES_POINTAGE, lundiDe, semainesDuMois, joursSemaine, lireDuree, ecrireDuree, ecartPrevu, ecrireEcart,
  ETATS_VALIDATION, MESSAGES_VALIDATION, estBloque, UNITES_RUBRIQUE, SAISIES_RUBRIQUE, TYPES_REGLE, controlerProfil, MESSAGES_PAIE, ETATS_CONGE, ETAT_CONGE, ERREUR_POINTAGE, enCours, joursPointesConge,
} from '@logibtp/pointage';
import { texte, texteHtml, icone, iconeHtml, langue, couleurTheme, pluriel } from '@logibtp/socle/dictionnaire';
import { api } from '../api.js';
import { ouvrirConge, pastilleConge, periodeConge } from '../pointage/conges.js';
import { rendreRepasSemaine } from '../pointage/repas.js';

// Module Pointage : saisie au bureau (lot 1 : grille hebdomadaire d'un salarié, une ligne par chantier, ordre, type et
// sous-type de main-d'œuvre, une colonne par jour), synthèse et validation (lot 2 : couche validée, simple ou double
// validation, dévalidation avec motif, demandes de correction) et paramètres. Contrôles répliqués (controles.js ↔
// ReglesPointage.cs, validation.js ↔ ReglesValidation.cs) : erreurs refusées par le serveur, avertissements signalés.

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'].map((j) => texte(`commun.jours_courts.${j}`));
const jourCourt = (d) => formatJour(d, { longueur: 'court' });
const nomSalarie = (s, ordre) => (ordre === 'PN' ? `${s.prenom} ${s.nom}` : `${s.nom} ${s.prenom}`);
/** Écart au prévu sous une durée de la synthèse (« +1:00 ») ; la bulle dit le prévu du jour, ou la somme de la semaine. */
const ecartHtml = (ecart, prevu = null) => {
  if (!ecart) return '';
  const bulle = prevu === null ? texteHtml('pointage.synthese.ecart_semaine') : texteHtml('pointage.synthese.ecart_jour', { prevu: ecrireDuree(prevu) || '0:00' });
  return `<br><small class="ecart-prevu" title="${bulle}">${ecrireEcart(ecart)}</small>`;
};

/** « Girard Paul (ven. 18/12) ; … » : jours travaillés sans pointage ni absence de chaque salarié. */
const listeJoursVides = (l, ordre) => l.map((x) => `${nomSalarie(x.salarie, ordre)} (${x.jours.map((j) => formatJour(j, { longueur: 'semaine' })).join(', ')})`).join(' ; ');
/** Jour `i` de la synthèse pointé alors qu'un congé demandé ou validé le couvre en entier. */
const congePointe = (l, i) => l.jours[i] > 0 && (l.absences?.[i] ?? []).reduce((s, a) => s + Number(a.part), 0) >= 1;
/**
 * Propositions de motifs de non-conformité (motifs NON_CONFORMITE des paramètres des ressources) : liste de suggestions
 * des champs de motif (datalist partagée, lue une fois) ; toute autre raison reste saisissable.
 */
const ID_MOTIFS_NC = 'motifs-non-conformite';
let motifsNc = null;
function propositionsMotifs() {
  motifsNc ??= api.ressources.motifs('NON_CONFORMITE').then((l) => {
    const liste = document.getElementById(ID_MOTIFS_NC) ?? document.body.appendChild(Object.assign(document.createElement('datalist'), { id: ID_MOTIFS_NC }));
    liste.innerHTML = l.filter((m) => m.actif !== false).map((m) => `<option value="${echapper(m.libelle)}"></option>`).join('');
  }).catch(() => { motifsNc = null; });
}
const cleLigne = (p) => [p.cha_id, p.ent_id ?? '', p.type_mo, p.sous_type ?? '', p.motif ?? ''].join('|');
/** État de validation d'un jour : pastille ronde de taille fixe, couleur par état (CSS `.pastille-etat`), libellé en bulle. */
const pastilleEtat = (e) => (ETATS_VALIDATION[e] ? `<span class="pastille-etat etat-${e.toLowerCase()}" title="${echapper(ETATS_VALIDATION[e].libelle)}"></span>` : '');

/**
 * Lignes de la grille depuis les pointages : regroupement par chantier, ordre, type, sous-type et motif ; une case =
 * un pointage (plusieurs pointages le même jour sur la même ligne : case en lecture seule, valeurs gardées).
 */
function lignesDepuis(pointages, jours) {
  const lignes = new Map();
  for (const p of pointages) {
    const k = cleLigne(p);
    if (!lignes.has(k)) lignes.set(k, { cha_id: p.cha_id, ent_id: p.ent_id, type_mo: p.type_mo, sous_type: p.sous_type, motif: p.motif, cases: jours.map(() => []) });
    lignes.get(k).cases[jours.indexOf(p.date)].push({ ...p, minutes_origine: p.minutes });
  }
  return [...lignes.values()];
}

/** Pointages à envoyer depuis les lignes : une case modifiée remplace son pointage (plage effacée si la durée change). */
function pointagesDepuis(lignes, jours) {
  const r = [];
  for (const l of lignes) {
    l.cases.forEach((c, i) => {
      for (const p of c) {
        if (!p.minutes) continue;
        const plage = p.debut != null && p.minutes === p.minutes_origine;
        r.push({
          id: p.id ?? null, origine_id: p.origine_id ?? null, date: jours[i], cha_id: l.cha_id ?? null, ent_id: l.ent_id ?? null, type_mo: l.type_mo ?? null,
          sous_type: l.sous_type || null, minutes: p.minutes, debut: plage ? p.debut : null, fin: plage ? p.fin : null, motif: l.motif || null,
          commentaire: p.commentaire ?? null,
        });
      }
    });
  }
  return r;
}

/** Champs d'une ligne de la grille, dans l'ordre de la saisie au clavier. */
const CHAMPS_LIGNE = ['cha', 'ordre', 'type', 'st', 'motif', 'j0', 'j1', 'j2', 'j3', 'j4', 'j5', 'j6'];

/**
 * Grille hebdomadaire d'un salarié (saisie ou couche validée) : combos chantier, ordre, type et sous-type, motif d'une
 * non-conformité, durées par jour, totaux, contrôles en direct. Jours verrouillés (validés) en lecture seule.
 * Mode tableau : Entrée passe à la case suivante (fin de ligne : ligne suivante ; fin du tableau : nouvelle ligne),
 * ↑ ↓ changent de ligne sur un jour, raccourcis du groupe `pointage` (raccourcis.js). Saisie en cascade : un choix
 * passe au champ suivant (chantier → ses ordres, lus au besoin → type de MO, proposé par le service de l'ordre →
 * sous-type → jours) ; une nouvelle ligne reprend chantier, ordre, type et sous-type de la ligne courante.
 * Options : ref (référentiels), chantiers (proposés), donnees { salarie, pointages, chantiers, ordres, recents },
 * lundi, lecture, verrouilles (index des jours), change() ; heuresDefaut() → Promise des minutes par défaut de chaque
 * jour (bouton « Compléter la ligne ») ; tableau (présentation `.tableau-compact`) ; regrouper
 * (lignes triées par chantier et ordre ; un groupe de plusieurs lignes a sa ligne de titre avec ses sous-totaux).
 */
class GrillePointage {
  #o;
  modifiee = false;

  constructor(zone, options) {
    this.zone = zone;
    this.#o = options;
    if (!options.lecture) propositionsMotifs();
    this.jours = joursSemaine(options.lundi);
    this.lignes = lignesDepuis(options.donnees.pointages, this.jours);
    if (options.regrouper) {
      // Tri stable par chantier puis ordre, dans l'ordre de première apparition.
      const rang = new Map();
      this.lignes.forEach((l) => { const k = `${l.cha_id}|${l.ent_id ?? ''}`; if (!rang.has(k)) rang.set(k, rang.size); });
      this.lignes = this.lignes.map((l, i) => ({ l, i })).sort((a, b) => rang.get(`${a.l.cha_id}|${a.l.ent_id ?? ''}`) - rang.get(`${b.l.cha_id}|${b.l.ent_id ?? ''}`) || a.i - b.i).map((x) => x.l);
    }
    this.#rendre();
  }

  pointages() { return pointagesDepuis(this.lignes, this.jours); }

  /** Congés du salarié (demandés ou validés) : les jours pointés qu'ils couvrent en entier sont marqués dans l'entête (S13-3). */
  marquerConges(conges) {
    this.conges = conges;
    const pointes = this.pointages().filter((p) => p.minutes > 0).map((p) => p.date);
    const jours = new Set(conges.filter(enCours).flatMap((c) => joursPointesConge(c, pointes)));
    this.zone.querySelectorAll('th[data-jh]').forEach((th) => {
      th.querySelector('.conge-pointe')?.remove();
      if (!jours.has(this.jours[Number(th.dataset.jh)])) return;
      th.insertAdjacentHTML('afterbegin', `<span class="conge-pointe" role="img" aria-label="${echapper(MESSAGES_VALIDATION.EXC_CONGE_POINTE)}" title="${echapper(MESSAGES_VALIDATION.EXC_CONGE_POINTE)}">${iconeHtml('avertissement')}</span> `);
    });
  }

  #options() {
    const d = this.#o.donnees;
    const chantiers = new Map([...this.#o.chantiers, ...(d.chantiers ?? [])].map((c) => [c.id, c]));
    const recents = new Set(d.recents ?? []);
    const ref = this.#o.ref;
    return {
      chantiers: [...chantiers.values()].sort((a, b) => Number(recents.has(b.id)) - Number(recents.has(a.id)))
        .map((c) => ({ valeur: c.id, libelle: `${c.code} ${c.libelle}`, detail: c.interne ? texte('pointage.grille.interne') : recents.has(c.id) ? texte('pointage.grille.recent') : c.clos ? texte('pointage.grille.clos') : '' })),
      clos: new Set([...chantiers.values()].filter((c) => c.clos).map((c) => c.id)),
      types: ref.types_mo.map((t) => ({ valeur: t.id, libelle: t.libelle, detail: t.code })),
      sousTypes: ref.sous_types.map((s) => ({ valeur: s.code, libelle: s.libelle })),
      nc: new Set(ref.sous_types.filter((s) => s.non_conformite).map((s) => s.code)),
    };
  }

  #controles(o) {
    const pointages = [];
    this.lignes.forEach((l, i) => l.cases.forEach((c, j) => c.forEach((p, k) => {
      if (p.minutes) {
        const plage = p.debut != null && p.minutes === p.minutes_origine;
        pointages.push({ cle: `${i}:${j}:${k}`, date: this.jours[j], cha_id: l.cha_id ?? null, type_mo: l.type_mo ?? null, minutes: p.minutes,
          debut: plage ? p.debut : null, fin: plage ? p.fin : null, non_conformite: o.nc.has(l.sous_type), motif: l.motif, chantier_clos: o.clos.has(l.cha_id) });
      }
    })));
    return controlerSemaine({ parametres: this.#o.ref.parametres, pointages });
  }

  #rendre() {
    const { zone, jours } = this;
    const o = this.#options();
    const lecture = Boolean(this.#o.lecture);
    const verrou = new Set(this.#o.verrouilles ?? []);
    const d = this.#o.donnees;
    // Tableau : chantier et ordre, type et sous-type sur deux lignes dans une même colonne (largeur réduite).
    const tableau = Boolean(this.#o.tableau);
    const nbDescr = tableau ? 2 : 5;
    zone.innerHTML = `<table class="grille-pointage${tableau ? ' tableau-compact' : ''}"><thead><tr>${tableau
      ? `<th>${texteHtml('pointage.grille.chantier')}<br><small>${texteHtml('pointage.grille.ordre_court')}</small></th><th>${texteHtml('pointage.grille.type_mo')}<br><small>${texteHtml('pointage.grille.sous_type_motif')}</small></th>`
      : ['chantier', 'ordre', 'type_mo', 'sous_type', 'motif'].map((c) => `<th>${texteHtml(`pointage.grille.${c}`)}</th>`).join('')}
        ${jours.map((x, i) => `<th class="nombre" data-jh="${i}"${verrou.has(i) ? ` title="${texteHtml('pointage.grille.jour_valide')}"` : ''}>${verrou.has(i) ? `${iconeHtml('verrou')} ` : ''}${JOURS[i]}${tableau ? `<br><small>${jourCourt(x)}</small>` : ` ${jourCourt(x)}`}</th>`).join('')}<th class="nombre">${texteHtml('commun.total')}</th><th></th></tr></thead><tbody></tbody>
        <tfoot><tr><th colspan="${nbDescr}">${texteHtml('commun.total')}</th>${jours.map((_, i) => `<th class="nombre" data-total="${i}"></th>`).join('')}<th class="nombre" data-total="s"></th><th></th></tr></tfoot></table>
      ${lecture ? '' : `<p><button type="button" data-ajouter>${iconeHtml('ajouter')} ${texteHtml('pointage.grille.ligne')}</button>${this.#o.heuresDefaut ? ` <button type="button" data-completer title="${texteHtml('pointage.grille.completer_aide')}">${iconeHtml('pointage_completer')} ${texteHtml('pointage.grille.completer')}</button>` : ''} <span class="aide">${texteHtml('pointage.grille.aide_saisie', { pas: this.#o.ref.parametres.pas_minutes })}</span></p>`}
      <div data-controles></div>`;
    const corps = zone.querySelector('tbody');
    const majTotaux = () => {
      const tot = jours.map((_, i) => this.lignes.reduce((a, l) => a + l.cases[i].reduce((b, p) => b + (p.minutes || 0), 0), 0));
      tot.forEach((t, i) => { zone.querySelector(`[data-total="${i}"]`).textContent = ecrireDuree(t); });
      zone.querySelector('[data-total="s"]').textContent = ecrireDuree(tot.reduce((a, b) => a + b, 0));
      corps.querySelectorAll('tr[data-i]').forEach((tr) => {
        tr.querySelector('[data-total-ligne]').textContent = ecrireDuree(this.lignes[Number(tr.dataset.i)].cases.flat().reduce((a, p) => a + (p.minutes || 0), 0));
      });
      // Sous-totaux des groupes (chantier et ordre) : par jour et sur la semaine.
      corps.querySelectorAll('tr[data-groupe]').forEach((tr) => {
        const [de, a] = tr.dataset.groupe.split('-').map(Number);
        const membres = this.lignes.slice(de, a + 1);
        const parJour = jours.map((_, j) => membres.reduce((s, l) => s + l.cases[j].reduce((b, p) => b + (p.minutes || 0), 0), 0));
        tr.querySelectorAll('[data-sous-total]').forEach((td) => { td.textContent = ecrireDuree(parJour[Number(td.dataset.sousTotal)]) || ''; });
        tr.querySelector('[data-sous-total-semaine]').textContent = ecrireDuree(parJour.reduce((s, m) => s + m, 0));
      });
      const c = this.#controles(o);
      corps.querySelectorAll('td.erreur, td.avertissement').forEach((td) => td.classList.remove('erreur', 'avertissement'));
      for (const x of c.filter((y) => y.cle)) {
        const [i, j] = x.cle.split(':').map(Number);
        corps.querySelector(`tr[data-i="${i}"] td[data-j="${j}"]`)?.classList.add(x.niveau === 'ERREUR' ? 'erreur' : 'avertissement');
      }
      zone.querySelector('[data-controles]').innerHTML = c.length ? `<ul class="controles">${c.map((x) => `<li class="${x.niveau === 'ERREUR' ? 'erreur' : 'avertissement'}">${iconeHtml(x.niveau === 'ERREUR' ? 'erreur' : 'avertissement')} ${echapper(MESSAGES_POINTAGE[x.code] ?? x.code)}${x.date ? ` (${jourCourt(x.date)})` : ''}${x.cle ? ` — ${texteHtml('pointage.grille.jour_ligne', { jour: JOURS[Number(x.cle.split(':')[1])], ligne: Number(x.cle.split(':')[0]) + 1 })}` : ''}</li>`).join('')}</ul>` : '';
    };
    const signaler = () => { this.modifiee = true; this.#o.change?.(); };
    const changer = () => { signaler(); majTotaux(); };
    const figee = (l) => lecture || l.cases.some((c, j) => verrou.has(j) && c.length);
    const ordresDe = (cha) => (d.ordres ?? []).filter((x) => x.cha_id === cha);
    const typeDuService = (srv) => this.#o.ref.types_mo.find((t) => t.srv_id === srv)?.id ?? null;
    /** Champ saisissable d'une ligne (null si absent, en lecture, sans option ou désactivé). */
    const champ = (i, c) => {
      const tr = corps.querySelector(`tr[data-i="${i}"]`);
      const el = tr?.querySelector(c.startsWith('j') ? `td[data-j="${c.slice(1)}"] input` : c === 'motif' ? '[data-motif]' : `[data-c="${c}"] input`);
      if (!el || el.disabled || el.readOnly) return null;
      if (c === 'ordre' && !ordresDe(this.lignes[i].cha_id).length) return null;
      return el;
    };
    const focaliser = (el) => { if (!el) return false; el.focus(); if (el.select && !el.classList.contains('combo')) el.select(); return true; };
    const premierChamp = (i, depuis = 0) => CHAMPS_LIGNE.slice(depuis).map((c) => champ(i, c)).find(Boolean) ?? null;
    /** Champ suivant (ou précédent) de la saisie ; au-delà de la dernière ligne : nouvelle ligne en cascade. */
    const suivant = (i, c, sens = 1) => {
      const k = CHAMPS_LIGNE.indexOf(c);
      if (sens > 0) {
        if (focaliser(premierChamp(i, k + 1))) return;
        if (i + 1 < this.lignes.length) { focaliser(premierChamp(i + 1)); return; }
        nouvelleLigne(i);
        return;
      }
      for (let x = k - 1; x >= 0; x--) if (focaliser(champ(i, CHAMPS_LIGNE[x]))) return;
      for (let y = i - 1; y >= 0; y--) for (let x = CHAMPS_LIGNE.length - 1; x >= 0; x--) if (focaliser(champ(y, CHAMPS_LIGNE[x]))) return;
    };
    /** Nouvelle ligne après la ligne i : chantier, ordre, type et sous-type repris (saisie en cascade), focus au chantier. */
    const nouvelleLigne = (i = this.lignes.length - 1, avecDurees = false) => {
      const prec = this.lignes[i];
      const typeService = typeDuService(d.salarie.srv_id);
      const l = { cha_id: prec?.cha_id ?? d.recents?.[0] ?? null, ent_id: prec?.ent_id ?? null, type_mo: prec?.type_mo ?? typeService ?? null,
        sous_type: prec?.sous_type ?? 'PRODUCTION', motif: avecDurees ? prec?.motif ?? null : null,
        cases: jours.map((_, j) => (avecDurees && !verrou.has(j) ? (prec?.cases[j] ?? []).filter((p) => p.minutes).slice(0, 1).map((p) => ({ minutes: p.minutes })) : [])) };
      this.lignes.splice(i + 1, 0, l);
      signaler();
      rendreLignes();
      focaliser(avecDurees ? premierChamp(i + 1, CHAMPS_LIGNE.indexOf('j0')) : premierChamp(i + 1));
    };
    /** Ordres d'un chantier lus au besoin (cascade : chantier choisi hors des ordres connus). */
    const chargerOrdres = async (cha) => {
      if (!cha || (d.ordres ?? []).some((x) => x.cha_id === cha) || this.ordresLus?.has(cha)) return false;
      (this.ordresLus ??= new Set()).add(cha);
      try { d.ordres = [...(d.ordres ?? []), ...(await api.pointage.ordresChantier(cha))]; } catch { return false; }
      return ordresDe(cha).length > 0;
    };
    const rendreLignes = () => {
      // Le champ actif est quitté avant d'être remplacé (sa liste de choix se ferme), sans effet sur les lignes.
      const actif = document.activeElement;
      if (actif && corps.contains(actif)) { this.enRendu = true; actif.blur(); this.enRendu = false; }
      // Groupes : suites de lignes du même chantier et du même ordre ; titre seulement pour plusieurs lignes.
      const cleGroupe = (l) => `${l.cha_id}|${l.ent_id ?? ''}`;
      const finGroupe = (i) => { let j = i; while (j + 1 < this.lignes.length && cleGroupe(this.lignes[j + 1]) === cleGroupe(this.lignes[i])) j++; return j; };
      const libelleGroupe = (l) => [o.chantiers.find((c) => String(c.valeur) === String(l.cha_id))?.libelle ?? texte('pointage.grille.sans_chantier'),
        (d.ordres ?? []).find((x) => x.id === l.ent_id)?.numero].filter(Boolean).join(' · ');
      corps.innerHTML = this.lignes.map((l, i) => {
        const fige = figee(l);
        const debutGroupe = this.#o.regrouper && (i === 0 || cleGroupe(this.lignes[i - 1]) !== cleGroupe(l));
        const fin = debutGroupe ? finGroupe(i) : i;
        const dansGroupe = this.#o.regrouper && (fin > i || (i > 0 && cleGroupe(this.lignes[i - 1]) === cleGroupe(l)));
        const titre = debutGroupe && fin > i
          ? `<tr class="groupe-pointage" data-groupe="${i}-${fin}"><td colspan="${nbDescr}">${iconeHtml('replier')} ${echapper(libelleGroupe(l))} <small>${echapper(pluriel('pointage.grille.lignes', fin - i + 1))}</small></td>
            ${jours.map((_, j) => `<td class="nombre" data-sous-total="${j}"></td>`).join('')}<td class="nombre" data-sous-total-semaine></td><td></td></tr>` : '';
        return `${titre}<tr data-i="${i}"${dansGroupe ? ' class="dans-groupe"' : ''}>${tableau
          ? `<td class="cellule-double"><div data-c="cha"></div><div data-c="ordre"></div></td><td class="cellule-double"><div data-c="type"></div><div data-c="st"></div>
            <div class="motif-pointage"><input data-motif list="${ID_MOTIFS_NC}" placeholder="${texteHtml('pointage.grille.motif_nc')}" value="${echapper(l.motif ?? '')}" ${!fige && o.nc.has(l.sous_type) ? '' : 'disabled'}></div></td>`
          : '<td data-c="cha"></td><td data-c="ordre"></td><td data-c="type"></td><td data-c="st"></td>'}
        ${tableau ? '' : `<td><input data-motif list="${ID_MOTIFS_NC}" size="10" value="${echapper(l.motif ?? '')}" ${!fige && o.nc.has(l.sous_type) ? '' : 'disabled'}></td>`}
        ${l.cases.map((c, j) => `<td data-j="${j}"><input class="duree" size="5" value="${ecrireDuree(c.reduce((a, p) => a + (p.minutes || 0), 0))}" ${lecture || verrou.has(j) || c.length > 1 ? 'readonly' : ''} ${c.length > 1 ? `title="${texteHtml('pointage.grille.plusieurs')}"` : c[0]?.debut != null ? `title="${ecrireDuree(c[0].debut)} – ${ecrireDuree(c[0].fin)}"` : ''}></td>`).join('')}
        <td class="nombre" data-total-ligne></td><td>${fige ? '' : `<button type="button" data-retirer title="${texteHtml('pointage.grille.retirer')}" tabindex="-1">${iconeHtml('retirer')}</button>`}</td></tr>`;
      }).join('');
      corps.querySelectorAll('tr[data-i]').forEach((tr) => {
        const i = Number(tr.dataset.i);
        const l = this.lignes[i];
        const fige = figee(l);
        const ordres = ordresDe(l.cha_id).map((x) => ({ valeur: x.id, libelle: x.numero ?? `#${x.id}`, detail: x.objet ?? x.type }));
        const combos = {
          cha: creerCombo({ options: o.chantiers, valeur: l.cha_id ?? '', vide: false, titre: texte('pointage.grille.chantier') }),
          ordre: creerCombo({ options: ordres, valeur: l.ent_id ?? '', vide: true, titre: texte(ordres.length ? 'pointage.grille.ordre_facultatif' : 'pointage.grille.sans_ordre') }),
          type: creerCombo({ options: o.types, valeur: l.type_mo ?? '', vide: false, titre: texte('pointage.grille.type_main_oeuvre') }),
          st: creerCombo({ options: o.sousTypes, valeur: l.sous_type ?? '', vide: true, titre: texte('pointage.grille.sous_type') }),
        };
        // Tableau en lecture : libellés au lieu des combos (chantier et ordre portés par la ligne du groupe).
        if (lecture && this.#o.tableau) {
          const groupe = tr.classList.contains('dans-groupe');
          for (const [k, c] of Object.entries(combos)) tr.querySelector(`[data-c="${k}"]`).textContent = groupe && (k === 'cha' || k === 'ordre') ? '' : c.value;
          tr.querySelectorAll('input.duree').forEach((inp) => { inp.closest('td').textContent = inp.value; });
          const motif = tr.querySelector('[data-motif]');
          motif.parentElement.textContent = motif.value;
          return;
        }
        for (const [k, c] of Object.entries(combos)) { c.readOnly = fige || (k === 'ordre' && !ordres.length); tr.querySelector(`[data-c="${k}"]`).append(c); }
        if (fige) return;
        // Cascade : un choix passe au champ suivant (au clavier, Entrée s'en charge).
        const apres = (c) => { if (!this.parClavier) suivant(i, c); };
        // Chantier : ses ordres (lus au besoin), lignes refaites, puis champ suivant (même au clavier : enCascade).
        combos.cha.addEventListener('change', async () => {
          if (this.enRendu) return;
          this.enCascade = true;
          l.cha_id = combos.cha.valeurCombo ? Number(combos.cha.valeurCombo) : null;
          l.ent_id = null;
          signaler();
          try { await chargerOrdres(l.cha_id); } finally { this.enCascade = false; }
          rendreLignes();
          suivant(i, 'cha');
        });
        combos.ordre.addEventListener('change', () => {
          if (this.enRendu) return;
          l.ent_id = combos.ordre.valeurCombo ? Number(combos.ordre.valeurCombo) : null;
          const t = typeDuService((d.ordres ?? []).find((x) => x.id === l.ent_id)?.srv_id);
          if (t) { l.type_mo = t; combos.type.definirValeur(t); }
          changer();
          apres('ordre');
        });
        combos.type.addEventListener('change', () => { if (this.enRendu) return; l.type_mo = combos.type.valeurCombo ? Number(combos.type.valeurCombo) : null; changer(); apres('type'); });
        combos.st.addEventListener('change', () => {
          if (this.enRendu) return;
          l.sous_type = combos.st.valeurCombo || null;
          tr.querySelector('[data-motif]').disabled = !o.nc.has(l.sous_type);
          changer();
          apres('st');
        });
        tr.querySelector('[data-motif]').addEventListener('change', (e) => { if (this.enRendu) return; l.motif = e.target.value.trim() || null; changer(); });
        tr.querySelectorAll('td[data-j] input:not([readonly])').forEach((inp) => inp.addEventListener('change', () => {
          if (this.enRendu) return;
          const j = Number(inp.closest('td').dataset.j);
          const m = lireDuree(inp.value);
          if (m === null) { inp.classList.add('invalide'); return; }
          inp.classList.remove('invalide');
          const c = l.cases[j];
          if (m === c.reduce((a, x) => a + (x.minutes || 0), 0)) { inp.value = ecrireDuree(m); return; }
          if (c.length === 0 && m) c.push({ minutes: m });
          else if (c.length === 1) c[0].minutes = m;
          inp.value = ecrireDuree(m);
          changer();
        }));
        tr.querySelector('[data-retirer]')?.addEventListener('click', () => { this.lignes.splice(this.lignes.indexOf(l), 1); signaler(); rendreLignes(); });
      });
      majTotaux();
      // Tableau en lecture : samedi et dimanche masqués s'ils n'ont aucun pointage.
      if (lecture && this.#o.tableau) {
        for (const j of [5, 6].filter((x) => !this.lignes.some((l) => l.cases[x].some((p) => p.minutes)))) {
          zone.querySelectorAll(`[data-jh="${j}"], td[data-j="${j}"], [data-total="${j}"], [data-sous-total="${j}"]`).forEach((e) => { e.hidden = true; });
        }
      }
    };
    if (!lecture) {
      // Mode tableau : la touche est lue avant les combos (capture) pour que leur choix au clavier ne déplace pas deux fois.
      // Tab (déplacement natif) compte aussi : la cascade ne déplace pas le focus avant lui.
      corps.addEventListener('keydown', (e) => { this.parClavier = Boolean(actionDe(e, 'pointage')) || e.key === 'Tab'; }, true);
      corps.addEventListener('keydown', (e) => {
        const action = actionDe(e, 'pointage');
        this.parClavier = false;
        const el = e.target;
        const tr = el.closest?.('tr[data-i]');
        if (action === 'completerLigne' && tr) { e.preventDefault(); completer(Number(tr.dataset.i)); return; }
        if (!action || !tr || e.defaultPrevented) return;
        if (this.enCascade) { e.preventDefault(); return; }
        const i = Number(tr.dataset.i);
        const td = el.closest('td');
        const c = td?.dataset.j !== undefined ? `j${td.dataset.j}` : el.matches('[data-motif]') ? 'motif' : el.closest('[data-c]')?.dataset.c;
        if (!c) return;
        const l = this.lignes[i];
        const jour = c.startsWith('j') ? Number(c.slice(1)) : null;
        if (jour !== null && (action === 'caseSuivante' || action === 'casePrecedente' || action === 'recopierSemaine')) el.dispatchEvent(new Event('change'));
        if (action === 'caseSuivante') suivant(i, c, 1);
        else if (action === 'casePrecedente') suivant(i, c, -1);
        else if ((action === 'ligneDessus' || action === 'ligneDessous') && jour !== null) {
          el.dispatchEvent(new Event('change'));
          const autre = i + (action === 'ligneDessus' ? -1 : 1);
          if (!focaliser(champ(autre, c)) && action === 'ligneDessous' && autre >= this.lignes.length) nouvelleLigne(i);
        } else if (action === 'nouvelleLigne') nouvelleLigne(i);
        else if (action === 'dupliquer') nouvelleLigne(i, true);
        else if (action === 'recopierSemaine' && jour !== null && jour < 4) {
          const m = l.cases[jour].reduce((a, p) => a + (p.minutes || 0), 0);
          for (let j = jour + 1; j <= 4; j++) {
            const cj = l.cases[j];
            if (verrou.has(j) || cj.length > 1) continue;
            if (cj.length === 0 && m) cj.push({ minutes: m }); else if (cj.length === 1) cj[0].minutes = m;
          }
          changer();
          rendreLignes();
          focaliser(champ(i, 'j4'));
        } else if (action === 'supprimerLigne' && !figee(l)) {
          this.lignes.splice(i, 1);
          signaler();
          rendreLignes();
          focaliser(premierChamp(Math.min(i, this.lignes.length - 1), CHAMPS_LIGNE.indexOf(c)) ?? premierChamp(Math.min(i, this.lignes.length - 1)));
        } else return;
        e.preventDefault();
      });
    }
    zone.querySelector('[data-ajouter]')?.addEventListener('click', () => nouvelleLigne());
    /**
     * Compléter la ligne i (la ligne en cours, sinon la dernière ; une nouvelle s'il n'y en a pas) : chaque jour travaillé
     * (heures par défaut du salarié), non validé, dont la case est vide reçoit le reste du jour = heures par défaut − heures
     * déjà saisies ce jour sur les autres lignes (rien si le reste est nul ou négatif).
     */
    const completer = async (i = this.ligneCourante ?? this.lignes.length - 1) => {
      if (!this.#o.heuresDefaut) return;
      if (!this.lignes.length) { nouvelleLigne(-1); i = 0; }
      const l = this.lignes[Math.min(Math.max(i, 0), this.lignes.length - 1)];
      if (figee(l)) return;
      let defaut;
      try { defaut = await this.#o.heuresDefaut(); } catch { return; }
      let premier = null;
      jours.forEach((date, j) => {
        const c = l.cases[j];
        if (verrou.has(j) || c.length > 1 || c.some((p) => p.minutes)) return;
        const autres = this.lignes.filter((x) => x !== l).reduce((a, x) => a + x.cases[j].reduce((b, p) => b + (p.minutes || 0), 0), 0);
        const reste = (defaut[date] ?? 0) - autres;
        if (reste <= 0) return;
        if (c.length === 1) c[0].minutes = reste; else c.push({ minutes: reste });
        premier ??= j;
      });
      if (premier === null) { this.#o.message?.(texte('pointage.grille.rien_a_completer'), 'info'); return; }
      changer();
      rendreLignes();
      focaliser(champ(this.lignes.indexOf(l), `j${premier}`));
    };
    zone.querySelector('[data-completer]')?.addEventListener('click', () => completer());
    // Ligne en cours : la dernière ligne où le focus est passé (bouton « Compléter la ligne »).
    corps.addEventListener('focusin', (e) => { const tr = e.target.closest('tr[data-i]'); if (tr) this.ligneCourante = Number(tr.dataset.i); });
    rendreLignes();
    /** Focus de départ : premier jour saisissable de la première ligne, sinon une nouvelle ligne (cascade). */
    this.commencer = () => {
      if (lecture) return;
      if (!this.lignes.length) { nouvelleLigne(-1); this.modifiee = false; this.#o.change?.(); return; }
      focaliser(premierChamp(0, CHAMPS_LIGNE.indexOf('j0')) ?? premierChamp(0));
    };
  }
}

/** Filtres communs des salariés : « Pointés » (masque les salariés sans pointage) et intérimaires (préférences `<cle>…`). */
const FILTRES_SALARIES = `<label title="${texteHtml('pointage.filtres.pointes_aide')}"><input type="checkbox" data-pointes> ${texteHtml('pointage.filtres.pointes')}</label><span data-interim></span>`;

function brancherFiltresSalaries(conteneur, page, cle, rendre) {
  const prefs = lirePreferences();
  page.pointes = Boolean(prefs[`${cle}Pointes`]);
  const pointes = conteneur.querySelector('[data-pointes]');
  pointes.checked = page.pointes;
  pointes.addEventListener('change', () => { page.pointes = pointes.checked; ecrirePreferences({ [`${cle}Pointes`]: page.pointes }); rendre(); });
  page.interim = prefs[`${cle}Interim`] || 'TOUS';
  const filtre = creerCombo({ options: ['TOUS', 'SALARIES', 'INTERIM'].map((v) => ({ valeur: v, libelle: texte(`pointage.filtres.interim.${v}`) })),
    valeur: page.interim, vide: false, titre: texte('pointage.filtres.interimaires') });
  filtre.addEventListener('change', () => { page.interim = filtre.valeurCombo; ecrirePreferences({ [`${cle}Interim`]: page.interim }); rendre(); });
  conteneur.querySelector('[data-interim]').append(filtre);
}

/** Salarié retenu par les filtres communs (intérimaires, pointés). */
const filtreSalarie = (page, salarie, jours) => (page.interim === 'INTERIM' ? salarie.interimaire : page.interim === 'SALARIES' ? !salarie.interimaire : true)
  && (!page.pointes || jours.some((m) => m > 0));

/** Jours affichés d'une liste de salariés : lundi à vendredi, samedi et dimanche s'ils ont des pointages. */
const joursAffiches = (lignes) => [0, 1, 2, 3, 4, 5, 6].filter((i) => i < 5 || lignes.some((l) => l.jours[i] > 0));

/** Bouton à icône seule : attribut data-<cle>, icône du catalogue, bulle et nom accessible (aide : bulle plus longue). */
const boutonIcone = (cle, nom, libelle, aide = libelle) => `<button type="button" class="bouton-icone" data-${cle} title="${texteHtml(aide)}" aria-label="${texteHtml(libelle)}">${iconeHtml(nom)}</button>`;
/** Couleur proposée pour une nouvelle nature d'absence : variable du thème --pointage-nature-defaut (champ couleur : #rrggbb). */
const couleurNatureDefaut = () => couleurTheme('--pointage-nature-defaut');

/** En-têtes communs des tableaux de salariés : salarié et matricule, total de la semaine. */
const ENTETE_SALARIE = `<th>${texteHtml('pointage.panneau.salarie')}<br><small>${texteHtml('pointage.panneau.matricule')}</small></th>`;
const ENTETE_TOTAL = `<th class="nombre">${texteHtml('commun.total')}<br><small>${texteHtml('pointage.panneau.semaine')}</small></th>`;

/** Barre de semaine commune (◀ date ▶, service, recherche) : appelle `changer` avec le nouveau lundi. */
function barreSemaine(conteneur, page, { changerSemaine, changerFiltre }) {
  const services = page.ref.services.map((s) => ({ valeur: s.id, libelle: s.parent_id ? `${icone('sous_niveau')} ${s.libelle}` : s.libelle, detail: s.code }));
  const srv = creerCombo({ options: services, valeur: page.service, vide: true, titre: texte('pointage.barre.service') });
  conteneur.querySelector('[data-service]').append(srv);
  srv.addEventListener('change', () => { page.service = srv.valeurCombo; changerFiltre(); });
  const date = conteneur.querySelector('[data-date]');
  date.value = page.lundi;
  const aller = async (lundi) => { if (!(await changerSemaine(lundi))) date.value = page.lundi; };
  date.addEventListener('change', () => date.value && aller(lundiDe(date.value)));
  conteneur.querySelector('[data-prec]').addEventListener('click', () => { date.value = ajouterJours(page.lundi, -7); aller(date.value); });
  conteneur.querySelector('[data-suiv]').addEventListener('click', () => { date.value = ajouterJours(page.lundi, 7); aller(date.value); });
  conteneur.querySelector('[data-recherche]').addEventListener('change', (e) => { page.recherche = e.target.value; changerFiltre(); });
}

const BARRE = `<p class="ligne barre-outils" role="toolbar"><span class="groupe-outils"><button type="button" data-prec title="${texteHtml('pointage.barre.precedente')}">${iconeHtml('precedent')}</button> <input type="date" data-date>
  <button type="button" data-suiv title="${texteHtml('pointage.barre.suivante')}">${iconeHtml('suivant')}</button> <span data-semaine class="aide"></span></span>
  <span class="groupe-outils"><span data-service></span> <input type="search" data-recherche placeholder="${texteHtml('pointage.barre.recherche')}"></span></p>`;

/** Saisie hebdomadaire au bureau : salariés du service avec leurs totaux, grille de la semaine du salarié choisi. */
export class PageSaisiePointage extends PageBase {
  icone = icone('pointage_saisie');

  get modifiee() { return Boolean(this.grille?.modifiee); }

  urlCourante() {
    const p = new URLSearchParams(Object.entries({ lundi: this.lundi, service: this.service, salarie: this.salarie }).filter(([, v]) => v));
    return `/pointage/saisie?${p}`;
  }

  async ouvrir() {
    this.titre = texte('pointage.saisie.titre');
    this.conteneur.innerHTML = `<div class="page-parametres page-pointage page-avec-panneau"><div class="entete-page"><h1 class="page-titre">${iconeHtml('pointage_saisie')} ${texteHtml('pointage.saisie.titre')}</h1>${BARRE}</div>
      ${gabaritPanneau('saisie', { titre: texte('pointage.panneau.salaries'), objet: texte('pointage.panneau.objet'), filtres: FILTRES_SALARIES })}</div>`;
    brancherPanneau(this.conteneur);
    brancherFiltresSalaries(this.conteneur, this, 'saisie', () => this.#rendreSalaries());
    this.conteneur.querySelector('[data-legende]').innerHTML = `<span class="aide">${texteHtml('pointage.saisie.legende', { verrou: icone('verrou') })}</span>`;
    if (this.requete.pointage) {
      const pos = await api.pointage.position(this.requete.pointage).catch(() => null);
      if (pos) Object.assign(this.requete, { salarie: String(pos.salarie), lundi: pos.lundi });
    }
    this.ref = await api.pointage.referentiels();
    this.chantiers = await api.pointage.chantiers();
    this.lundi = lundiDe(this.requete.lundi ?? aujourdhui());
    this.service = this.requete.service ?? '';
    this.salarie = this.requete.salarie ?? '';
    barreSemaine(this.conteneur, this, {
      changerSemaine: async (lundi) => {
        if (this.modifiee && !await confirmer(texte('pointage.saisie.abandonner'))) return false;
        this.lundi = lundi; this.#url(); await this.#chargerSalaries(); if (this.salarie) await this.#chargerSemaine();
        return true;
      },
      changerFiltre: () => { this.#url(); this.#chargerSalaries(); },
    });
    await this.#chargerSalaries();
    if (this.salarie) await this.#chargerSemaine();
  }

  #url() { this.app.routeur.remplacerUrl(this.urlCourante()); }

  async #chargerSalaries() {
    const jours = joursSemaine(this.lundi);
    this.conteneur.querySelector('[data-semaine]').textContent = texte('pointage.barre.semaine', { du: jourCourt(jours[0]), au: jourCourt(jours[6]) });
    const zone = this.conteneur.querySelector('[data-liste]');
    if (!this.service && !this.recherche) { this.salaries = null; zone.innerHTML = `<p class="aide">${texteHtml('pointage.saisie.choisir')}</p>`; return; }
    try { this.salaries = await api.pointage.salaries({ service: this.service, recherche: this.recherche, lundi: this.lundi }); } catch (e) { this.app.erreur(e); return; }
    this.#rendreSalaries();
  }

  /** Salariés du panneau : tableau compact (nom et matricule, jour et date sur deux lignes), filtres communs. */
  #rendreSalaries() {
    const zone = this.conteneur.querySelector('[data-liste]');
    if (!this.salaries) return;
    const jours = joursSemaine(this.lundi);
    const ordre = this.ref.parametres.ordre_nom;
    const l = this.salaries.filter((x) => filtreSalarie(this, x.salarie, x.jours));
    const visibles = joursAffiches(this.salaries);
    const masques = this.salaries.length - l.length;
    zone.innerHTML = `${l.length ? `<table class="tableau-compact synthese-pointage"><thead><tr>${ENTETE_SALARIE}
      ${visibles.map((i) => `<th class="nombre">${JOURS[i]}<br><small>${jourCourt(jours[i])}</small></th>`).join('')}${ENTETE_TOTAL}</tr></thead><tbody>
      ${l.map((x) => `<tr data-id="${x.salarie.id}" class="cliquable${String(x.salarie.id) === String(this.salarie) ? ' selection' : ''}">
        <td class="synthese-nom">${echapper(nomSalarie(x.salarie, ordre))}<br><small class="aide">${echapper(x.salarie.matricule)}${x.salarie.code ? ` · ${echapper(x.salarie.code)}` : ''}${x.salarie.interimaire ? ` · ${texteHtml('pointage.panneau.interim')}` : ''}</small></td>
        ${visibles.map((i) => `<td class="nombre">${ecrireDuree(x.jours[i]) || '·'}</td>`).join('')}<td class="nombre"><b>${ecrireDuree(x.jours.reduce((a, b) => a + b, 0))}</b></td></tr>`).join('')}</tbody></table>`
      : `<p class="aide">${texteHtml('pointage.saisie.aucun')}</p>`}${masques ? `<p class="aide">${texteHtml('pointage.saisie.masques', { nombre: masques })}</p>` : ''}`;
    zone.querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', async () => {
      if (this.modifiee && !await confirmer(texte('pointage.saisie.abandonner'))) return;
      this.salarie = tr.dataset.id; this.#url();
      zone.querySelectorAll('tr.selection').forEach((x) => x.classList.remove('selection'));
      tr.classList.add('selection');
      await this.#chargerSemaine();
    }));
  }

  async #chargerSemaine() {
    try { this.semaine = await api.pointage.semaine(this.salarie, this.lundi); } catch (e) { this.app.erreur(e); return; }
    this.#rendre();
  }

  /** Congés du salarié touchant la semaine et les huit suivantes (clic : ouvrir la demande). */
  async #rendreConges(zone) {
    try { this.conges = await api.pointage.conges({ salarie: this.salarie, du: this.lundi, au: ajouterJours(this.lundi, 62) }); } catch (e) { zone.innerHTML = `<p class="aide">${echapper(e.message)}</p>`; return; }
    const l = this.conges.conges.filter(enCours);
    this.grille?.marquerConges(l);
    zone.innerHTML = l.length ? `<table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('pointage.conges.periode')}</th><th class="nombre">${texteHtml('pointage.conges.jours')}</th><th>${texteHtml('pointage.conges.nature')}<br><small>${texteHtml('pointage.conges.etat')}</small></th><th>${texteHtml('pointage.conges.commentaire')}</th></tr></thead><tbody>
      ${l.map((c) => `<tr class="cliquable" data-id="${c.id}"><td>${periodeConge(c)}</td><td class="nombre">${String(c.jours).replace('.', ',')}</td>
        <td>${pastilleConge(c, this.conges.natures)} ${echapper(c.etat === ETAT_CONGE.VALIDE ? (this.conges.natures.find((n) => n.code === c.nature)?.libelle ?? c.nature) : texte('pointage.conges.a_valider'))}</td><td>${echapper(c.commentaire ?? '')}</td></tr>`).join('')}</tbody></table>`
      : `<p class="aide">${texteHtml('pointage.saisie.aucun_conge')}</p>`;
    zone.querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', async () => {
      const r = await ouvrirConge(this.app, { conge: l.find((c) => String(c.id) === tr.dataset.id), rh: this.conges.rh, natures: this.conges.natures });
      if (r) this.#rendreConges(zone);
    }));
  }

  #rendre() {
    const s = this.semaine;
    const zone = this.conteneur.querySelector('[data-detail]');
    const verrouilles = s.etats.map((e, i) => (estBloque(e) ? i : -1)).filter((i) => i >= 0);
    zone.innerHTML = `<h2>${echapper(nomSalarie(s.salarie, this.ref.parametres.ordre_nom))} <small class="aide">${echapper(s.salarie.matricule)}${s.salarie.service ? ` · ${echapper(s.salarie.service)}` : ''}</small>
        <span class="pastilles-etats">${(s.etats ?? []).map(pastilleEtat).join('')}</span></h2>
      ${verrouilles.length ? `<p class="avertissement">${iconeHtml('verrou')} ${texteHtml('pointage.saisie.jours_valides')}</p>` : ''}
      ${s.corrigee ? `<p class="avertissement">${texteHtml('pointage.saisie.corrigee')}</p>` : ''}
      <div class="titre-actions"><h3>${texteHtml('pointage.saisie.pointages')}</h3>
        <span class="titre-actions-boutons"><button type="button" data-enregistrer title="${texteHtml('pointage.saisie.enregistrer_aide')}">${iconeHtml('enregistrer')} ${texteHtml('commun.enregistrer')}</button>${verrouilles.length ? ` <button type="button" data-correction title="${texteHtml('pointage.saisie.correction_aide')}">${iconeHtml('courriel')} ${texteHtml('pointage.saisie.correction')}</button>` : ''}</span></div>
      <div data-grille></div>
      <div class="titre-actions"><h3>${iconeHtml('pointage_conge')} ${texteHtml('pointage.saisie.conges')}</h3><span class="titre-actions-boutons"><button type="button" data-conge title="${texteHtml('pointage.saisie.conge_aide')}">${iconeHtml('ajouter')} ${texteHtml('pointage.saisie.conge')}</button></span></div>
      <div data-conges><p class="aide">…</p></div>
      <div class="titre-actions"><h3>${iconeHtml('pointage_repas')} ${texteHtml('pointage.saisie.repas')}</h3></div>
      <div data-repas><p class="aide">…</p></div>
      ${[...new Set(s.pointages.filter((x) => x.groupe).map((x) => x.groupe))].map((g) => `<p class="aide">${iconeHtml('pointage_equipe')} ${texteHtml('pointage.saisie.equipe')} <a href="/pointage/groupe?id=${g}">${texteHtml('pointage.saisie.equipe_lien')}</a></p>`).join('')}
      ${s.corrections.length ? `<h3>${texteHtml('pointage.corrections.titre')}</h3><table class="tableau-compact largeur-contenu"><thead><tr>${['le', 'etat', 'motif', 'reponse'].map((k) => `<th>${texteHtml(`pointage.corrections.${k}`)}</th>`).join('')}</tr></thead><tbody>
        ${s.corrections.map((c) => `<tr><td>${formatDateHeure(c.le)}</td><td>${texteHtml(`pointage.corrections.etats.${c.etat}`)}</td><td>${echapper(c.motif ?? '')}</td><td>${echapper(c.reponse ?? '')}</td></tr>`).join('')}</tbody></table>` : ''}`;
    // Heures par défaut du salarié : journées de son calendrier de travail (fériés et fermetures compris), lues une fois par semaine.
    const heuresDefaut = () => {
      const jours = joursSemaine(this.lundi);
      this.journees ??= api.calendriers.journeesRessource('salarie', s.salarie.id, jours[0], jours[6])
        .then((l) => Object.fromEntries(l.map((x) => [String(x.date).slice(0, 10), x.fermee?.length ? 0 : x.minutes])))
        .catch((e) => { this.journees = null; throw e; });
      return this.journees;
    };
    this.journees = null;
    this.grille = new GrillePointage(zone.querySelector('[data-grille]'), { ref: this.ref, chantiers: this.chantiers, donnees: s, lundi: this.lundi, verrouilles, tableau: true, regrouper: true,
      heuresDefaut, message: (t, n) => this.app.message(t, n) });
    this.grille.commencer?.();
    const correction = async () => {
      const motif = await saisir(texte('pointage.saisie.motif_correction'));
      if (motif === null) return;
      try {
        await api.pointage.demanderCorrection({ salarie: Number(this.salarie), lundi: this.lundi, pointages: this.grille.pointages(), motif });
        this.app.message(texte('pointage.saisie.correction_envoyee'), 'succes');
        await this.#chargerSemaine();
      } catch (e) { this.app.erreur(e); }
    };
    zone.querySelector('[data-correction]')?.addEventListener('click', correction);
    this.#rendreConges(zone.querySelector('[data-conges]'));
    rendreRepasSemaine(zone.querySelector('[data-repas]'), { api: api.pointage, salarie: s.salarie.id, jours: joursSemaine(this.lundi), pointages: s.pointages, verrouilles,
      message: (t, n) => this.app.message(t, n) });
    zone.querySelector('[data-conge]').addEventListener('click', async () => {
      const r = await ouvrirConge(this.app, { initial: { salarie: s.salarie.id, du: this.lundi, au: this.lundi }, salarieLibelle: nomSalarie(s.salarie, this.ref.parametres.ordre_nom),
        rh: this.conges?.rh, natures: this.conges?.natures ?? [] });
      if (r) { this.app.message(texte('pointage.saisie.conge_enregistre'), 'succes'); this.#rendreConges(zone.querySelector('[data-conges]')); }
    });
    zone.querySelector('[data-enregistrer]').addEventListener('click', async () => {
      try {
        this.semaine = await api.pointage.enregistrerSemaine(this.salarie, this.lundi, { pointages: this.grille.pointages() });
        this.#rendre();
        this.app.message(texte('pointage.saisie.enregistree'), 'succes');
        this.#chargerSalaries();
      } catch (e) {
        if (e.code === ERREUR_POINTAGE.POI_VALIDE && await confirmer(texte('pointage.saisie.proposer_correction', { message: e.message }))) await correction();
        else this.app.erreur(e);
      }
    });
  }
}

/**
 * Synthèse MO (lot 2) : salariés d'un service avec heures retenues, état de chaque jour et exceptions (par défaut seuls
 * les salariés à examiner, « Tout voir » ; filtre des intérimaires), validation de la sélection ou de tout ce qui est
 * sans exception, dévalidation avec motif, demandes de correction, détail d'une semaine (saisie et couche validée
 * modifiable). Les salariés sont dans un panneau à gauche, réductible et redimensionnable (préférences
 * `syntheseReduite`, `syntheseLargeur`, `syntheseInterim`) : tableau compact (titres et cases sur deux lignes, en-têtes
 * figés au défilement) ; samedi et dimanche affichés seulement s'ils ont des pointages (liste et variables de paie).
 */
export class PageSynthesePointage extends PageBase {
  icone = icone('pointage_synthese');

  get modifiee() { return Boolean(this.grille?.modifiee); }

  urlCourante() {
    const p = new URLSearchParams(Object.entries({ lundi: this.lundi, service: this.service, salarie: this.salarie, tout: this.tout ? '1' : '' }).filter(([, v]) => v));
    return `/pointage/synthese?${p}`;
  }

  async ouvrir() {
    this.titre = texte('pointage.synthese.titre');
    // Actions de validation : icônes (libellé dans la bulle) avec le nombre de salariés concernés en pastille.
    const action = (cle, nom, titre) => `<button type="button" class="bouton-icone bouton-compteur" data-${cle} title="${texteHtml(titre)}" aria-label="${texteHtml(titre)}">${iconeHtml(nom)}<span class="pastille-compteur" data-compteur="${cle}"></span></button>`;
    this.conteneur.innerHTML = `<div class="page-parametres page-pointage page-avec-panneau"><div class="entete-page"><h1 class="page-titre">${iconeHtml('pointage_synthese')} ${texteHtml('pointage.synthese.titre')}</h1>${BARRE}</div>
      ${gabaritPanneau('synthese', {
    titre: texte('pointage.panneau.salaries'), objet: texte('pointage.panneau.objet'),
    filtres: `<label title="${texteHtml('pointage.synthese.tout_voir_aide')}"><input type="checkbox" data-tout> ${texteHtml('pointage.synthese.tout_voir')}</label>${FILTRES_SALARIES}`,
    actions: `${action('valider', 'pointage_valider', 'pointage.synthese.valider_selection')}${action('tout-valider', 'pointage_synthese', 'pointage.synthese.tout_valider')}${action('devalider', 'pointage_devalider', 'pointage.synthese.devalider_selection')}`,
  })}</div>`;
    brancherPanneau(this.conteneur);
    brancherFiltresSalaries(this.conteneur, this, 'synthese', () => this.#rendreListe());
    this.ref = await api.pointage.referentiels();
    this.chantiers = await api.pointage.chantiers();
    this.lundi = lundiDe(this.requete.lundi ?? ajouterJours(aujourdhui(), -7));
    this.service = this.requete.service ?? '';
    this.salarie = this.requete.salarie ?? '';
    this.tout = this.requete.tout === '1';
    this.selection = new Set();
    const c = this.conteneur;
    c.querySelector('[data-tout]').checked = this.tout;
    c.querySelector('[data-tout]').addEventListener('change', (e) => { this.tout = e.target.checked; this.#url(); this.#rendreListe(); });
    // Blocage à la journée : période de validation sur la ligne de la semaine.
    if (this.ref.parametres.blocage === 'JOUR') {
      c.querySelector('.entete-page > p.ligne').insertAdjacentHTML('beforeend', `<span class="groupe-outils"><span class="aide">${texteHtml('pointage.synthese.periode')}</span> <input type="date" data-du> ${texteHtml('pointage.synthese.au')} <input type="date" data-au></span>`);
    }
    barreSemaine(c, this, {
      changerSemaine: async (lundi) => {
        if (this.modifiee && !await confirmer(texte('pointage.synthese.abandonner'))) return false;
        this.lundi = lundi; this.salarie = ''; this.#url(); await this.#charger();
        return true;
      },
      changerFiltre: () => { this.#url(); this.#charger(); },
    });
    c.querySelector('[data-valider]').addEventListener('click', () => this.#agir('valider', [...this.selection]));
    c.querySelector('[data-devalider]').addEventListener('click', () => this.#agir('devalider', [...this.selection]));
    c.querySelector('[data-tout-valider]').addEventListener('click', () => this.#agir('valider', this.#sansException().map((l) => l.salarie.id)));
    await this.#charger();
  }

  #url() { this.app.routeur.remplacerUrl(this.urlCourante()); }

  /** Pastilles des actions : salariés sélectionnés (valider, dévalider), sans exception (tout valider) ; boutons désactivés à zéro. */
  #compteurs() {
    const n = { valider: this.selection.size, devalider: this.selection.size, 'tout-valider': this.#sansException().length };
    for (const [cle, v] of Object.entries(n)) {
      const b = this.conteneur.querySelector(`[data-${cle}]`);
      b.disabled = !v;
      b.querySelector('[data-compteur]').textContent = v ? String(v) : '';
    }
  }

  /** Jours affichés : lundi à vendredi, samedi et dimanche s'ils ont des pointages (un salarié au moins). */
  #joursVisibles() { return joursAffiches(this.donnees?.lignes ?? []); }

  #periode() {
    const du = this.conteneur.querySelector('[data-du]')?.value || null;
    const au = this.conteneur.querySelector('[data-au]')?.value || null;
    return { du, au };
  }

  #sansException() {
    return (this.donnees?.lignes ?? []).filter((l) => !l.exceptions.length && l.etats.some((e) => e !== 'VALIDE') && (this.donnees.rh || l.chef));
  }

  /** Avertit avant de valider une semaine dont un jour travaillé n'a ni pointage ni absence (T1223d, S13-5). */
  async #confirmerJoursVides(salaries) {
    const { du, au } = this.#periode();
    const vides = this.donnees.lignes.filter((l) => salaries.includes(l.salarie.id))
      .map((l) => ({ salarie: l.salarie, jours: (l.jours_vides ?? []).filter((j) => (!du || j >= du) && (!au || j <= au)) })).filter((x) => x.jours.length);
    return !vides.length || confirmer(texte('pointage.synthese.confirmer_jours_vides', { liste: listeJoursVides(vides, this.ref.parametres.ordre_nom) }));
  }

  async #agir(action, salaries) {
    if (!salaries.length) { this.app.message(texte('pointage.synthese.aucune_selection'), 'avertissement'); return; }
    let motif = null;
    if (action === 'devalider') {
      motif = await saisir(texte('pointage.synthese.motif_devalidation'));
      if (motif === null) return;
    } else if (!await this.#confirmerJoursVides(salaries)) return;
    try {
      const r = await api.pointage[action]({ salaries, lundi: this.lundi, ...this.#periode(), motif });
      const refus = r.resultats.filter((x) => x.codes.length);
      const faits = r.resultats.length - refus.length;
      this.app.message(`${texte(`pointage.synthese.${action === 'valider' ? 'valides' : 'devalides'}`, { nombre: faits, niveau: r.role })}${refus.length ? ` · ${texte('pointage.synthese.refus', { nombre: refus.length, motifs: [...new Set(refus.flatMap((x) => x.codes))].map((x) => MESSAGES_VALIDATION[x] ?? x).join(', ') })}` : ''}`,
        refus.length ? 'avertissement' : 'succes');
      if (r.resultats.some((x) => x.apres_export)) this.app.message(texte('pointage.synthese.apres_export'), 'avertissement');
      if (r.resultats.some((x) => x.conges_demandes)) this.app.message(texte('pointage.synthese.conges_demandes'), 'avertissement');
      this.selection.clear();
      await this.#charger();
    } catch (e) { this.app.erreur(e); }
  }

  async #charger() {
    const jours = joursSemaine(this.lundi);
    this.conteneur.querySelector('[data-semaine]').textContent = texte('pointage.barre.semaine', { du: jourCourt(jours[0]), au: jourCourt(jours[6]) });
    try { this.donnees = await api.pointage.synthese({ service: this.service, recherche: this.recherche, lundi: this.lundi }); } catch (e) { this.app.erreur(e); return; }
    this.#rendreCorrections();
    this.#rendreListe();
    if (this.salarie) await this.#chargerDetail();
    else this.conteneur.querySelector('[data-detail]').innerHTML = '';
  }

  #nom(id) {
    const l = this.donnees.lignes.find((x) => x.salarie.id === id);
    return l ? nomSalarie(l.salarie, this.ref.parametres.ordre_nom) : texte('pointage.synthese.salarie', { id });
  }

  #rendreCorrections() {
    const zone = this.conteneur.querySelector('[data-corrections]');
    const l = this.donnees.corrections;
    zone.innerHTML = l.length ? `<h2>${texteHtml('pointage.corrections.titre_nombre', { nombre: l.length })}</h2><ul>${l.map((c) => `<li>${echapper(this.#nom(c.salarie))} — ${texteHtml('pointage.corrections.le_par', { le: formatDateHeure(c.le), par: c.par })}${c.motif ? ` : ${echapper(c.motif)}` : ''}
      <button type="button" data-voir="${c.salarie}">${texteHtml('pointage.corrections.voir')}</button></li>`).join('')}</ul>` : '';
    zone.querySelectorAll('[data-voir]').forEach((b) => b.addEventListener('click', () => this.#ouvrir(b.dataset.voir)));
  }

  #rendreListe() {
    const zone = this.conteneur.querySelector('[data-liste]');
    const d = this.donnees;
    const interim = (l) => filtreSalarie(this, l.salarie, l.jours);
    const lignes = d.lignes.filter((l) => interim(l) && (this.tout || l.exceptions.length || String(l.salarie.id) === String(this.salarie)));
    const sans = this.#sansException();
    this.#compteurs();
    const masques = d.lignes.filter(interim).length - lignes.length;
    const jours = joursSemaine(this.lundi);
    const visibles = this.#joursVisibles();
    zone.innerHTML = `${d.lignes.length ? '' : `<p class="aide">${texteHtml('pointage.synthese.aucun')}</p>`}
      ${lignes.length ? `<table class="tableau-compact synthese-pointage"><thead><tr><th><input type="checkbox" data-tous title="${texteHtml('pointage.synthese.tout_selectionner')}"></th>${ENTETE_SALARIE}
        ${visibles.map((i) => `<th class="nombre">${JOURS[i]}<br><small>${jourCourt(jours[i])}</small></th>`).join('')}${ENTETE_TOTAL}<th class="synthese-exceptions">${texteHtml('pointage.synthese.a_examiner')}</th></tr></thead><tbody>
        ${lignes.map((l) => `<tr data-id="${l.salarie.id}" class="cliquable${String(l.salarie.id) === String(this.salarie) ? ' selection' : ''}">
          <td><input type="checkbox" data-choix ${this.selection.has(l.salarie.id) ? 'checked' : ''} ${d.rh || l.chef ? '' : 'disabled'}></td>
          <td class="synthese-nom">${echapper(nomSalarie(l.salarie, this.ref.parametres.ordre_nom))}${l.corrigee ? ` <span title="${texteHtml('pointage.synthese.corrige')}">${iconeHtml('pointage_corrige')}</span>` : ''}
            <br><small class="aide">${echapper(l.salarie.matricule)}${l.salarie.code ? ` · ${echapper(l.salarie.code)}` : ''}${l.salarie.interimaire ? ` · ${texteHtml('pointage.panneau.interim')}` : ''}</small></td>
          ${visibles.map((i) => `<td class="nombre etat-${l.etats[i].toLowerCase()}" title="${echapper(ETATS_VALIDATION[l.etats[i]].libelle)}">${congePointe(l, i) ? `<span class="conge-pointe" role="img" aria-label="${echapper(MESSAGES_VALIDATION.EXC_CONGE_POINTE)}" title="${echapper(MESSAGES_VALIDATION.EXC_CONGE_POINTE)}">${iconeHtml('avertissement')}</span>` : ''}${(l.absences?.[i] ?? []).map((a) => pastilleConge(a, d.natures)).join('')}${ecrireDuree(l.jours[i]) || '·'}${l.commentaires?.[i]?.length ? ` <span class="pointage-commentaire" role="img" aria-label="${echapper(l.commentaires[i].join('\n'))}" title="${echapper(l.commentaires[i].join('\n'))}">${iconeHtml('pointage_commentaire')}</span>` : ''}${ecartHtml(ecartPrevu(l.jours[i], l.prevus?.[i]), l.prevus?.[i])}<br>${pastilleEtat(l.etats[i])}</td>`).join('')}
          <td class="nombre"><b>${ecrireDuree(l.jours.reduce((a, b) => a + b, 0))}</b>${ecartHtml(l.jours.reduce((a, m, i) => a + (ecartPrevu(m, l.prevus?.[i]) ?? 0), 0))}</td>
          <td class="synthese-exceptions">${l.exceptions.map((x) => `<span class="badge-exception" title="${echapper(MESSAGES_VALIDATION[x])}">${echapper(MESSAGES_VALIDATION[x])}</span>`).join(' ')}</td></tr>`).join('')}</tbody></table>` : ''}
      ${masques ? `<p class="aide">${texteHtml('pointage.synthese.masques', { nombre: masques })}</p>` : ''}`;
    // Légende, fixée en bas du panneau : couleur de chaque état, mode de validation et niveau de l'utilisateur.
    this.conteneur.querySelector('[data-legende]').innerHTML = `${Object.keys(ETATS_VALIDATION).map((e) => `<span>${pastilleEtat(e)} ${echapper(ETATS_VALIDATION[e].libelle)}</span>`).join('')}
      <span class="aide">${texteHtml(`pointage.synthese.validation_${this.ref.parametres.validation === 'DOUBLE' ? 'double' : 'simple'}`)} · ${texteHtml(`pointage.synthese.niveau_${d.rh ? 'rh' : 'chef'}`)}
        · ${iconeHtml('pointage_conge')} ${texteHtml('pointage.synthese.legende_conge')} (<a href="/pointage/conges">${texteHtml('pointage.synthese.lien_conges')}</a>)</span>`;
    zone.querySelector('[data-tous]')?.addEventListener('change', (e) => {
      for (const l of lignes) if (d.rh || l.chef) { if (e.target.checked) this.selection.add(l.salarie.id); else this.selection.delete(l.salarie.id); }
      this.#rendreListe();
    });
    zone.querySelectorAll('tr[data-id]').forEach((tr) => {
      const id = Number(tr.dataset.id);
      tr.querySelector('[data-choix]').addEventListener('click', (e) => { e.stopPropagation(); if (e.target.checked) this.selection.add(id); else this.selection.delete(id); this.#compteurs(); });
      tr.addEventListener('click', () => this.#ouvrir(id));
    });
  }

  async #ouvrir(id) {
    if (this.modifiee && !await confirmer(texte('pointage.synthese.abandonner'))) return;
    this.salarie = String(id);
    this.#url();
    this.conteneur.querySelectorAll('.synthese-pointage tr.selection').forEach((x) => x.classList.remove('selection'));
    this.conteneur.querySelector(`.synthese-pointage tr[data-id="${id}"]`)?.classList.add('selection');
    await this.#chargerDetail();
  }

  async #chargerDetail() {
    try { this.detail = await api.pointage.detailSynthese(this.salarie, this.lundi); } catch (e) { this.app.erreur(e); return; }
    this.#rendreDetail();
  }

  #rendreDetail() {
    const d = this.detail;
    const zone = this.conteneur.querySelector('[data-detail]');
    const valideRh = d.etats.includes('VALIDE');
    const modifiable = !valideRh && (d.rh || !d.etats.includes('VALIDE_CHEF'));
    const base = d.valide ?? d.saisie.map((p) => ({ ...p, origine_id: p.id, id: null }));
    // Un seul bouton : semaine validée à mon niveau (RH : validation RH ; chef : la sienne ou celle du RH) → dévalider, sinon valider.
    const validee = d.etats.some((e) => e === 'VALIDE' || (!d.rh && e === 'VALIDE_CHEF'));
    zone.innerHTML = `<h2>${echapper(nomSalarie(d.salarie, this.ref.parametres.ordre_nom))} <small class="aide">${echapper(d.salarie.matricule)} · <span class="pastilles-etats">${d.etats.map(pastilleEtat).join('')}</span></small></h2>
      ${d.corrections.filter((c) => c.etat === 'EN_ATTENTE').map((c) => `<div class="correction-attente">${texteHtml('pointage.detail.demande_html', { par: c.par, le: formatDateHeure(c.le) })}${c.motif ? ` : ${echapper(c.motif)}` : ''}
        ${d.rh ? `<button type="button" data-appliquer="${c.id}">${texteHtml('pointage.detail.appliquer')}</button> <button type="button" data-rejeter="${c.id}">${texteHtml('pointage.detail.rejeter')}</button>` : ''}
        <div data-correction="${c.id}"></div></div>`).join('')}
      <div class="titre-actions"><h3>${texteHtml(d.corrigee ? 'pointage.detail.couche_validee' : 'pointage.detail.retenus')}${modifiable ? '' : ` <small class="aide">— ${texteHtml('pointage.detail.semaine_validee')}</small>`}</h3>
        <span class="titre-actions-boutons">${modifiable ? `<button type="button" data-enregistrer title="${texteHtml('pointage.detail.enregistrer_aide')}">${iconeHtml('enregistrer')} ${texteHtml('commun.enregistrer')}</button>${d.corrigee ? ` <button type="button" data-retablir title="${texteHtml('pointage.detail.retablir_aide')}">${iconeHtml('pointage_retablir')} ${texteHtml('pointage.detail.retablir')}</button>` : ''}` : ''}
        ${validee ? `<button type="button" data-devalider-un title="${texteHtml('pointage.detail.devalider_aide')}">${iconeHtml('pointage_devalider')} ${texteHtml('pointage.detail.devalider')}</button>`
          : `<button type="button" data-valider-un title="${texteHtml('pointage.detail.valider_aide')}">${iconeHtml('pointage_valider')} ${texteHtml('pointage.detail.valider_semaine')}</button>`}</span></div>
      <div data-grille-valide></div>
      ${d.corrigee ? `<details><summary>${texteHtml('pointage.detail.saisie_origine')}</summary><div data-grille-saisie></div></details>` : ''}
      <div data-paie></div>
      ${d.validations.length ? `<h3>${texteHtml('pointage.detail.validations')}</h3><ul>${d.validations.map((v) => `<li>${texteHtml(`pointage.detail.validation_${v.niveau === 'RH' ? 'rh' : 'chef'}`, { du: jourCourt(v.du), au: jourCourt(v.au), par: nomCompte(v.par), le: formatDateHeure(v.le) })}${v.annule_le ? ` — ${texteHtml('pointage.detail.annulee_html', { par: nomCompte(v.annule_par), le: formatDateHeure(v.annule_le), motif: v.annule_motif ?? '' })}` : ''}</li>`).join('')}</ul>` : ''}
      ${d.journal.length ? `<details><summary>${texteHtml('pointage.detail.journal', { nombre: d.journal.length })}</summary><ul>${d.journal.map((j) => `<li>${formatDateHeure(j.le)} ${texteHtml('pointage.detail.action_par', { action: j.action, par: j.par })}</li>`).join('')}</ul></details>` : ''}`;
    const donnees = (pointages) => ({ salarie: d.salarie, pointages, chantiers: d.chantiers, ordres: d.ordres, recents: [] });
    this.grille = new GrillePointage(zone.querySelector('[data-grille-valide]'), { ref: this.ref, chantiers: this.chantiers, donnees: donnees(base), lundi: this.lundi, lecture: !modifiable, tableau: true, regrouper: true });
    if (d.corrigee) new GrillePointage(zone.querySelector('[data-grille-saisie]'), { ref: this.ref, chantiers: this.chantiers, donnees: donnees(d.saisie), lundi: this.lundi, lecture: true, tableau: true, regrouper: true });
    for (const c of d.corrections.filter((x) => x.etat === 'EN_ATTENTE')) {
      new GrillePointage(zone.querySelector(`[data-correction="${c.id}"]`), { ref: this.ref, chantiers: this.chantiers, donnees: donnees(c.pointages), lundi: this.lundi, lecture: true });
    }
    const apres = async (promesse, message) => {
      try { this.detail = await promesse; this.grille = null; this.app.message(message, 'succes'); await this.#charger(); } catch (e) { this.app.erreur(e); }
    };
    zone.querySelector('[data-enregistrer]')?.addEventListener('click', () => apres(api.pointage.enregistrerSynthese(this.salarie, this.lundi, { pointages: this.grille.pointages() }), texte('pointage.detail.enregistrees')));
    zone.querySelector('[data-retablir]')?.addEventListener('click', async () => await confirmer(texte('pointage.detail.retablir_question'))
      && apres(api.pointage.retablirSynthese(this.salarie, this.lundi), texte('pointage.detail.retour_saisie')));
    zone.querySelector('[data-valider-un]')?.addEventListener('click', () => this.#agir('valider', [Number(this.salarie)]));
    zone.querySelector('[data-devalider-un]')?.addEventListener('click', () => this.#agir('devalider', [Number(this.salarie)]));
    zone.querySelectorAll('[data-appliquer]').forEach((b) => b.addEventListener('click', () => apres(api.pointage.appliquerCorrection(b.dataset.appliquer, {}), texte('pointage.detail.appliquee'))));
    zone.querySelectorAll('[data-rejeter]').forEach((b) => b.addEventListener('click', async () => {
      const reponse = await saisir(texte('pointage.detail.reponse'));
      if (reponse !== null) apres(api.pointage.rejeterCorrection(b.dataset.rejeter, { reponse }), texte('pointage.detail.rejetee'));
    }));
    this.#rendrePaie(zone.querySelector('[data-paie]'), modifiable);
  }

  /**
   * Variables de paie de la semaine (profil du salarié) : une ligne par rubrique, valeur par jour, semaine (heures
   * supplémentaires) et total ; rubriques saisies (S) ou modifiables (SC) en cases éditables ; zones des chantiers.
   */
  async #rendrePaie(zone, modifiable) {
    let v;
    try { v = await api.pointage.variables(this.salarie, this.lundi); } catch (e) { zone.innerHTML = `<p class="erreur">${echapper(e.message)}</p>`; return; }
    if (!v.profil) { zone.innerHTML = `<p class="aide">${texteHtml('pointage.paie.sans_profil')}</p>`; return; }
    const jours = joursSemaine(this.lundi);
    const visibles = this.#joursVisibles();
    const saisies = new Map(v.saisies.map((s) => [`${s.date}|${s.rubrique}`, s.valeur]));
    const valeurJour = (code, i) => v.variables?.jours[i]?.valeurs[code];
    const affiche = (r, x) => (x == null || x === 0 ? '' : r.unite === 'H' ? ecrireDuree(x) : String(x));
    const total = (r) => (r.unite === 'ZONE'
      ? Object.entries(v.variables?.totaux ?? {}).filter(([k]) => k.startsWith(`${r.code}_`)).map(([k, n]) => texte('pointage.paie.zone_nombre', { zone: k.slice(r.code.length + 1), nombre: n })).join(', ')
      : affiche(r, v.variables?.totaux[r.code]));
    zone.innerHTML = `<h3>${texteHtml('pointage.paie.titre')} <small class="aide">${echapper(v.profil.libelle)}${v.profil.export ? '' : ` ${texteHtml('pointage.paie.non_exportees')}`}</small></h3>
      <table class="tableau-compact variables-paie"><thead><tr><th>${texteHtml('pointage.paie.rubrique')}</th>${visibles.map((i) => `<th class="nombre">${JOURS[i]}<br><small>${jourCourt(jours[i])}</small></th>`).join('')}<th class="nombre">${texteHtml('pointage.paie.semaine')}</th><th class="nombre">${texteHtml('commun.total')}</th></tr></thead><tbody>
      ${v.rubriques.map((r) => `<tr><td title="${echapper(SAISIES_RUBRIQUE[r.saisie])}${r.code_paie ? ` · ${texteHtml('pointage.paie.code_paie', { code: r.code_paie })}` : ''}">${echapper(r.libelle)} <small class="aide">${echapper(r.code)}</small></td>
        ${visibles.map((i) => [jours[i], i]).map(([x, i]) => (r.saisie !== 'C' && modifiable
          ? `<td><input class="duree" data-rub="${echapper(r.code)}" data-jour="${x}" data-unite="${r.unite}" size="4" value="${saisies.has(`${x}|${r.code}`) ? affiche(r, saisies.get(`${x}|${r.code}`)) || '0' : ''}" placeholder="${affiche(r, valeurJour(r.code, i))}"></td>`
          : `<td class="nombre">${affiche(r, valeurJour(r.code, i))}</td>`)).join('')}
        <td class="nombre">${affiche(r, v.variables?.semaine[r.code])}</td><td class="nombre"><b>${total(r)}</b></td></tr>`).join('')}</tbody></table>
      ${modifiable && v.rubriques.some((r) => r.saisie !== 'C') ? `<p><button type="button" data-rubriques>${texteHtml('pointage.paie.enregistrer')}</button> <span class="aide">${texteHtml('pointage.paie.aide')}</span></p>` : ''}
      ${v.zones.length ? `<h4>${texteHtml('pointage.paie.zones')}${v.agence ? ` ${texteHtml('pointage.paie.agence', { agence: v.agence })}` : ''}</h4><table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('pointage.grille.chantier')}</th><th>${texteHtml('pointage.paie.zone')}</th>${this.donnees.rh && v.agence ? `<th>${texteHtml('pointage.paie.nouvelle_zone')}</th><th></th>` : ''}</tr></thead><tbody>
        ${v.zones.map((z) => `<tr><td>${echapper(z.code)} ${echapper(z.libelle)}</td><td>${z.zone == null ? `<span class="badge-exception">${texteHtml('pointage.paie.a_valider')}</span>` : texteHtml('pointage.paie.zone_numero', { zone: z.zone })}</td>
        ${this.donnees.rh && v.agence ? `<td><input type="number" min="0" max="9" size="2" data-zone="${z.cha_id}" value="${z.zone ?? ''}"></td>
          <td><button type="button" class="bouton-icone" data-zone-ok="${z.cha_id}" title="${texteHtml('pointage.paie.valider_zone_aide')}" aria-label="${texteHtml('pointage.paie.valider_zone')}">${iconeHtml('pointage_ok')}</button></td>` : ''}</tr>`).join('')}</tbody></table>` : ''}`;
    zone.querySelector('[data-rubriques]')?.addEventListener('click', async () => {
      const valeurs = [];
      for (const inp of zone.querySelectorAll('input[data-rub]')) {
        if (inp.value.trim() === '') continue;
        const n = inp.dataset.unite === 'H' ? lireDuree(inp.value) : Number(inp.value);
        if (n === null || Number.isNaN(n)) { inp.classList.add('invalide'); return; }
        valeurs.push({ date: inp.dataset.jour, rubrique: inp.dataset.rub, valeur: n });
      }
      try { await api.pointage.enregistrerVariables(this.salarie, this.lundi, { valeurs }); this.app.message(texte('pointage.paie.enregistrees'), 'succes'); this.#rendrePaie(zone, modifiable); } catch (e) { this.app.erreur(e); }
    });
    zone.querySelectorAll('[data-zone-ok]').forEach((b) => b.addEventListener('click', async () => {
      const n = zone.querySelector(`[data-zone="${b.dataset.zoneOk}"]`).value;
      try {
        await api.pointage.enregistrerZones(b.dataset.zoneOk, [{ agence: v.agence, zone: n === '' ? null : Number(n) }]);
        this.app.message(texte('pointage.paie.zone_validee'), 'succes');
        await this.#charger();
      } catch (e) { this.app.erreur(e); }
    }));
  }
}

/**
 * Export des variables de paie (semaines entières, jours validés par le RH, profils exportés : aperçu, fichier CSV
 * tracé, historique) et valorisation des heures (taux des fiches ou coûts réels importés après la paie).
 */
export class PageExportPointage extends PageBase {
  icone = icone('pointage_export');

  async ouvrir() {
    this.titre = texte('pointage.export.titre');
    const mois = semainesDuMois(aujourdhui());
    this.conteneur.innerHTML = `<div class="page-parametres page-pointage"><div class="entete-page"><h1 class="page-titre">${iconeHtml('pointage_export')} ${texteHtml('pointage.export.titre')}</h1>
      <p class="ligne">${texteHtml('pointage.export.du')} <input type="date" data-du value="${mois.du}"> ${texteHtml('pointage.synthese.au')} <input type="date" data-au value="${mois.au}"> · <span data-service></span>
        <button type="button" class="bouton-icone" data-apercu title="${texteHtml('pointage.export.apercu_aide')}" aria-label="${texteHtml('pointage.export.apercu')}">${iconeHtml('pointage_apercu')}</button>
        <button type="button" class="bouton-icone" data-exporter title="${texteHtml('pointage.export.exporter_aide')}" aria-label="${texteHtml('pointage.export.exporter')}">${iconeHtml('pointage_export')}</button></p></div>
      <p class="aide">${texteHtml('pointage.export.aide')}</p>
      <div data-resultat></div>
      <div class="titre-actions"><h2>${texteHtml('pointage.export.valorisation')}</h2><span class="titre-actions-boutons"><button type="button" data-valoriser title="${texteHtml('pointage.export.valoriser_aide')}">${iconeHtml('pointage_valoriser')} ${texteHtml('pointage.export.valoriser')}</button></span></div>
      <p class="ligne"><label><input type="radio" name="mode" value="SALARIE" checked> ${texteHtml('pointage.export.mode_salarie')}</label>
        <label><input type="radio" name="mode" value="IMPORT"> ${texteHtml('pointage.export.mode_import')}</label> <span data-valorisation class="aide"></span></p>
      <p data-import hidden><textarea data-taux rows="4" cols="50" placeholder="${texteHtml('pointage.export.taux_aide')}"></textarea></p>
      <h2>${texteHtml('pointage.export.precedents')}</h2><div data-historique class="tableau-defilant"></div></div>`;
    const c = this.conteneur;
    const ref = await api.pointage.referentiels();
    const srv = creerCombo({ options: ref.services.map((s) => ({ valeur: s.id, libelle: s.parent_id ? `${icone('sous_niveau')} ${s.libelle}` : s.libelle })), valeur: '', vide: true, titre: texte('pointage.export.service') });
    c.querySelector('[data-service]').append(srv);
    const demande = () => ({ du: c.querySelector('[data-du]').value, au: c.querySelector('[data-au]').value, service: srv.valeurCombo ? Number(srv.valeurCombo) : null });
    const afficher = (r) => {
      c.querySelector('[data-resultat]').innerHTML = `<p>${texteHtml('pointage.export.resultat', { salaries: r.salaries, lignes: r.lignes.length })}${r.id ? ` · ${texteHtml('pointage.export.enregistre', { id: r.id })}` : ''}.</p>
        ${r.conges_en_attente?.length ? `<details class="avertissement"><summary>${iconeHtml('avertissement')} ${texteHtml('pointage.export.conges_attente', { nombre: r.conges_en_attente.length })} — <a href="/pointage/conges?etat=DEMANDE">${texteHtml('pointage.export.conges_a_traiter')}</a></summary>
          <div class="tableau-defilant largeur-contenu"><table class="tableau-compact"><thead><tr>${ENTETE_SALARIE}<th>${texteHtml('pointage.conges.periode')}</th><th class="nombre">${texteHtml('pointage.conges.jours')}</th></tr></thead><tbody>
          ${r.conges_en_attente.map((x) => `<tr><td class="synthese-nom">${echapper(x.salarie.nom)} ${echapper(x.salarie.prenom)}<br><small class="aide">${echapper(x.salarie.matricule ?? '')}</small></td><td>${jourCourt(x.du)} – ${jourCourt(x.au)}</td><td class="nombre">${String(x.jours).replace('.', ',')}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
        ${r.jours_vides?.length ? `<details class="avertissement" open><summary>${iconeHtml('avertissement')} ${echapper(pluriel('pointage.export.jours_vides', r.jours_vides.length))}</summary>
          <div class="tableau-defilant largeur-contenu"><table class="tableau-compact"><thead><tr>${ENTETE_SALARIE}<th>${texteHtml('pointage.export.jours_sans_pointage')}</th></tr></thead><tbody>
          ${r.jours_vides.map((x) => `<tr><td class="synthese-nom">${echapper(x.salarie.nom)} ${echapper(x.salarie.prenom)}<br><small class="aide">${echapper(x.salarie.matricule ?? '')}</small></td><td>${x.jours.map(jourCourt).join(', ')}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
        ${r.sans_pointage?.length ? `<details class="avertissement"><summary>${iconeHtml('avertissement')} ${texteHtml('pointage.export.sans_pointage', { nombre: r.sans_pointage.length, total: r.total_salaries })}</summary>
          <div class="tableau-defilant largeur-contenu"><table class="tableau-compact"><thead><tr>${ENTETE_SALARIE}</tr></thead><tbody>
          ${r.sans_pointage.map((x) => `<tr><td class="synthese-nom">${echapper(x.salarie.nom)} ${echapper(x.salarie.prenom)}<br><small class="aide">${echapper(x.salarie.matricule ?? '')}</small></td></tr>`).join('')}</tbody></table></div></details>` : ''}
        ${r.hors_export ? `<p class="aide">${texteHtml('pointage.export.hors_export', { nombre: r.hors_export })}</p>` : ''}
        ${r.non_valides.length ? `<details class="avertissement"><summary>${iconeHtml('avertissement')} ${texteHtml('pointage.export.non_valides', { nombre: r.non_valides.length })}</summary>
          <div class="tableau-defilant largeur-contenu"><table class="tableau-compact"><thead><tr>${ENTETE_SALARIE}<th>${texteHtml('pointage.export.jours_non_valides')}</th></tr></thead><tbody>
          ${r.non_valides.map((x) => `<tr><td class="synthese-nom">${echapper(x.salarie.nom)} ${echapper(x.salarie.prenom)}<br><small class="aide">${echapper(x.salarie.matricule ?? '')}</small></td><td>${x.jours.map(jourCourt).join(', ')}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
        ${r.lignes.length ? `<div class="tableau-defilant"><table class="tableau-compact"><thead><tr><th>${texteHtml('pointage.panneau.salarie')}<br><small>${texteHtml('pointage.export.matricule_paie')}</small></th><th>${texteHtml('pointage.paie.rubrique')}<br><small>${texteHtml('pointage.export.code_paie')}</small></th><th>${texteHtml('commun.libelle')}</th><th class="nombre">${texteHtml('pointage.export.quantite')}</th></tr></thead><tbody>
          ${r.lignes.slice(0, 300).map((l) => `<tr><td class="synthese-nom">${echapper(l.nom)} ${echapper(l.prenom)}<br><small class="aide">${echapper(l.matricule)}</small></td><td>${echapper(l.rubrique)}<br><small class="aide">${echapper(l.code_paie ?? '')}</small></td><td>${echapper(l.libelle)}</td><td class="nombre">${l.quantite}</td></tr>`).join('')}</tbody></table></div>
          ${r.lignes.length > 300 ? `<p class="aide">${texteHtml('pointage.export.apercu_limite', { nombre: 300 })}</p>` : ''}` : ''}`;
    };
    const telecharger = (csv, nom) => telechargerCsv(nom, csv);
    const historique = async () => {
      const l = await api.pointage.exports().catch(() => []);
      c.querySelector('[data-historique]').innerHTML = l.length ? `<table class="tableau-compact"><thead><tr><th>${texteHtml('pointage.export.numero')}</th><th>${texteHtml('pointage.conges.periode')}</th><th class="nombre">${texteHtml('pointage.panneau.salaries')}<br><small>${texteHtml('pointage.export.lignes')}</small></th><th>${texteHtml('pointage.export.par')}<br><small>${texteHtml('pointage.export.le')}</small></th><th></th></tr></thead><tbody>
        ${l.map((e) => `<tr><td>${e.id}</td><td>${jourCourt(e.du)} – ${jourCourt(e.au)}</td><td class="nombre">${e.salaries}<br><small>${e.lignes}</small></td><td>${echapper(nomCompte(e.par))}<br><small>${formatDateHeure(e.le)}</small></td>
          <td><a class="bouton-lien" href="/api/pointage/exports/${e.id}/fichier" download title="${texteHtml('pointage.export.telecharger_aide', { id: e.id })}" aria-label="${texteHtml('pointage.export.telecharger')}">${iconeHtml('telecharger')}</a></td></tr>`).join('')}</tbody></table>` : `<p class="aide">${texteHtml('pointage.export.aucun')}</p>`;
    };
    c.querySelector('[data-apercu]').addEventListener('click', async () => { try { afficher(await api.pointage.apercuExport(demande())); } catch (e) { this.app.erreur(e); } });
    c.querySelector('[data-exporter]').addEventListener('click', async () => {
      try {
        const a = await api.pointage.apercuExport(demande());
        if (!await confirmer(a.jours_vides?.length ? texte('pointage.export.confirmer_jours_vides', { liste: listeJoursVides(a.jours_vides, ref.parametres?.ordre_nom) }) : texte('pointage.export.confirmer'))) return;
        const r = await api.pointage.exporter(demande());
        afficher(r);
        telecharger(r.csv, texte('pointage.export.fichier', { du: r.du, au: r.au }));
        await historique();
      } catch (e) { this.app.erreur(e); }
    });
    c.querySelectorAll('[name="mode"]').forEach((r) => r.addEventListener('change', () => { c.querySelector('[data-import]').hidden = c.querySelector('[name="mode"]:checked').value !== 'IMPORT'; }));
    c.querySelector('[data-valoriser]').addEventListener('click', async () => {
      const mode = c.querySelector('[name="mode"]:checked').value;
      const taux = mode === 'IMPORT' ? c.querySelector('[data-taux]').value.split(/\r?\n/).map((l) => l.split(/[;\t]/)).filter((x) => x.length >= 2 && x[0].trim())
        .map(([m, t]) => ({ matricule: m.trim(), taux: Number(t.trim().replace(',', '.')) })) : null;
      if (taux?.some((t) => Number.isNaN(t.taux))) { this.app.message(texte('pointage.export.taux_illisible'), 'erreur'); return; }
      try {
        const r = await api.pointage.valoriser({ ...demande(), mode, taux });
        c.querySelector('[data-valorisation]').textContent = texte('pointage.export.valorise', { pointages: r.pointages, salaries: r.salaries, sans_taux: r.sans_taux, cout: Number(r.cout).toLocaleString(langue(), { style: 'currency', currency: 'EUR' }) });
      } catch (e) { this.app.erreur(e); }
    });
    await historique();
  }
}

/** Paramètres du pointage (administrateur) : libellés, pas, amplitudes, validation, sous-types de main-d'œuvre. */
export class PageParametresPointage extends PageBase {
  icone = icone('pointage_saisie');

  async ouvrir() {
    this.titre = texte('pointage.parametres.titre');
    this.conteneur.innerHTML = `<div class="page-parametres"><div class="entete-page"><h1 class="page-titre">${iconeHtml('pointage_saisie')} ${texteHtml('pointage.parametres.titre')}</h1></div><div data-corps></div></div>`;
    const corps = this.conteneur.querySelector('[data-corps]');
    const admin = this.app.estAdmin();
    const ro = admin ? '' : 'disabled';
    let p = await api.pointage.parametres();
    let st = (await api.pointage.sousTypes()).map((x) => ({ ...x, existant: true }));
    const rendre = () => {
      const radio = (nom, valeur, actuel) => `<label><input type="radio" name="${nom}" value="${valeur}" ${actuel === valeur ? 'checked' : ''} ${ro}> ${texteHtml(`pointage.parametres.${nom}.${valeur}`)}</label>`;
      const ligne = (cle, champ) => `<tr><td>${texteHtml(`pointage.parametres.${cle}`)}</td><td>${champ}</td></tr>`;
      corps.innerHTML = `<div class="titre-actions"><h2>${texteHtml('pointage.parametres.societe')}</h2>${admin ? `<span class="titre-actions-boutons"><button type="button" data-enregistrer title="${texteHtml('pointage.parametres.enregistrer_aide')}">${iconeHtml('enregistrer')} ${texteHtml('commun.enregistrer')}</button></span>` : ''}</div>
        <table class="tableau-compact largeur-contenu"><tbody>
        ${ligne('libelle_salaries', `${radio('ordre', 'NP', p.ordre_nom)}
          ${radio('ordre', 'PN', p.ordre_nom)}`)}
        ${ligne('pas', `<input type="number" data-pas min="0" max="60" value="${p.pas_minutes}" ${ro}>`)}
        ${ligne('amplitude_jour', `<input type="number" data-jour min="0" max="24" step="0.25" value="${p.amplitude_jour / 60}" ${ro}>`)}
        ${ligne('amplitude_semaine', `<input type="number" data-semaine min="0" max="168" step="0.25" value="${p.amplitude_semaine / 60}" ${ro}>`)}
        ${ligne('seuil', `<input type="number" data-seuil min="0" max="168" step="0.25" value="${p.seuil_semaine / 60}" ${ro}>`)}
        ${ligne('validation_titre', `${radio('validation', 'SIMPLE', p.validation)}
          ${radio('validation', 'DOUBLE', p.validation)}`)}
        ${ligne('blocage_titre', `${radio('blocage', 'JOUR', p.blocage)}
          ${radio('blocage', 'SEMAINE', p.blocage)}`)}
        ${ligne('interimaires', `<label><input type="checkbox" data-interim ${p.interim_imputes ? 'checked' : ''} ${ro}> ${texteHtml('pointage.parametres.interim_imputes')}</label>`)}
        </tbody></table>
        <h2>${texteHtml('pointage.parametres.sous_types')}</h2><p class="aide">${texteHtml('pointage.parametres.sous_types_aide')}</p>
        <table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('commun.code')}</th><th>${texteHtml('commun.libelle')}</th><th>${texteHtml('pointage.parametres.productif')}</th><th>${texteHtml('pointage.parametres.non_conformite')}<br><small>${texteHtml('pointage.parametres.motif_exige')}</small></th><th>${texteHtml('pointage.parametres.ordre_colonne')}</th><th>${texteHtml('pointage.parametres.actif')}</th><th></th></tr></thead><tbody>
        ${st.map((x, i) => `<tr data-i="${i}"><td><input data-code size="14" value="${echapper(x.code)}" ${admin && !x.existant ? '' : 'readonly'}></td><td><input data-libelle size="28" value="${echapper(x.libelle)}" ${ro}></td>
          <td><input type="checkbox" data-productif ${x.productif ? 'checked' : ''} ${ro}></td><td><input type="checkbox" data-nc ${x.non_conformite ? 'checked' : ''} ${ro}></td>
          <td><input type="number" data-ordre size="4" value="${x.ordre}" ${ro}></td><td><input type="checkbox" data-actif ${x.actif ? 'checked' : ''} ${ro}></td>
          <td>${admin ? boutonIcone('retirer', 'retirer', 'pointage.parametres.retirer_sous_type') : ''}</td></tr>`).join('')}</tbody></table>
        ${admin ? `<p>${boutonIcone('ajouter', 'ajouter', 'pointage.parametres.ajouter_sous_type')}</p>` : ''}
        <h2>${texteHtml('pointage.parametres.profils')}</h2><div data-profils></div>
        <h2>${texteHtml('pointage.parametres.natures')}</h2><div data-natures></div>`;
      corps.querySelectorAll('tr[data-i]').forEach((tr) => {
        const x = st[Number(tr.dataset.i)];
        tr.querySelector('[data-code]').addEventListener('change', (e) => { x.code = e.target.value.trim().toUpperCase(); });
        tr.querySelector('[data-libelle]').addEventListener('change', (e) => { x.libelle = e.target.value; });
        tr.querySelector('[data-productif]').addEventListener('change', (e) => { x.productif = e.target.checked; });
        tr.querySelector('[data-nc]').addEventListener('change', (e) => { x.non_conformite = e.target.checked; });
        tr.querySelector('[data-ordre]').addEventListener('change', (e) => { x.ordre = Number(e.target.value) || 0; });
        tr.querySelector('[data-actif]').addEventListener('change', (e) => { x.actif = e.target.checked; });
        tr.querySelector('[data-retirer]')?.addEventListener('click', () => { st.splice(st.indexOf(x), 1); rendre(); });
      });
      corps.querySelector('[data-ajouter]')?.addEventListener('click', () => { st.push({ code: '', libelle: '', productif: true, non_conformite: false, ordre: (st.length + 1) * 10, actif: true }); rendre(); });
      corps.querySelector('[data-enregistrer]')?.addEventListener('click', async () => {
        const v = (sel) => corps.querySelector(sel);
        const heures = (sel) => Math.round(Number(v(sel).value) * 60);
        const saisie = {
          ordre_nom: v('[name="ordre"]:checked').value, pas_minutes: Number(v('[data-pas]').value), amplitude_jour: heures('[data-jour]'),
          amplitude_semaine: heures('[data-semaine]'), seuil_semaine: heures('[data-seuil]'), validation: v('[name="validation"]:checked').value,
          blocage: v('[name="blocage"]:checked').value, interim_imputes: v('[data-interim]').checked,
        };
        try {
          p = await api.pointage.enregistrerParametres(saisie);
          st = (await api.pointage.enregistrerSousTypes(st)).map((x) => ({ ...x, existant: true }));
          rendre();
          this.app.message(texte('pointage.parametres.enregistres'), 'succes');
        } catch (e) { this.app.erreur(e); }
      });
    };
    rendre();
    this.#profils(admin);
    this.#natures();
  }

  /**
   * Natures d'absence affectées par le service RH à la validation d'un congé (CP, RTT, AR, AT…) : code, libellé, code
   * de paie exporté, couleur (pastilles, planning), ordre, active ; modifiables par le service RH ou un administrateur
   * (le serveur contrôle le droit) ; une nature retirée déjà utilisée devient inactive.
   */
  async #natures() {
    const zone = this.conteneur.querySelector('[data-natures]');
    let natures = (await api.pointage.naturesAbsence()).map((x) => ({ ...x, existant: true }));
    const rendre = () => {
      zone.innerHTML = `<div class="titre-actions"><p class="aide">${texteHtml('pointage.natures.aide')}</p>
        <span class="titre-actions-boutons"><button type="button" data-enregistrer-n title="${texteHtml('pointage.natures.enregistrer_aide')}">${iconeHtml('enregistrer')} ${texteHtml('commun.enregistrer')}</button></span></div>
        <table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('commun.code')}</th><th>${texteHtml('commun.libelle')}</th><th>${texteHtml('pointage.natures.code_paie')}</th><th>${texteHtml('pointage.natures.couleur')}</th><th>${texteHtml('pointage.parametres.ordre_colonne')}</th><th>${texteHtml('pointage.natures.active')}</th><th></th></tr></thead><tbody>
        ${natures.map((n, i) => `<tr data-n="${i}"><td><input data-f="code" size="8" value="${echapper(n.code)}" ${n.existant ? 'readonly' : ''}></td><td><input data-f="libelle" size="30" value="${echapper(n.libelle)}"></td>
          <td><input data-f="code_paie" size="8" value="${echapper(n.code_paie ?? '')}"></td><td><input type="color" data-f="couleur" value="${echapper(n.couleur || couleurNatureDefaut())}"></td>
          <td><input type="number" data-f="ordre" size="4" value="${n.ordre}"></td><td><input type="checkbox" data-f="actif" ${n.actif ? 'checked' : ''}></td>
          <td>${boutonIcone('retirer-n', 'retirer', 'pointage.natures.retirer', 'pointage.natures.retirer_aide')}</td></tr>`).join('')}</tbody></table>
        <p>${boutonIcone('ajouter-n', 'ajouter', 'pointage.natures.ajouter')}</p>`;
      zone.querySelectorAll('tr[data-n]').forEach((tr) => {
        const n = natures[Number(tr.dataset.n)];
        tr.querySelectorAll('[data-f]').forEach((el) => el.addEventListener('change', () => {
          const f = el.dataset.f;
          if (f === 'actif') n.actif = el.checked;
          else if (f === 'ordre') n.ordre = Number(el.value) || 0;
          else if (f === 'code') n.code = el.value.trim().toUpperCase();
          else n[f] = el.value.trim() || null;
        }));
        tr.querySelector('[data-retirer-n]').addEventListener('click', () => { natures.splice(natures.indexOf(n), 1); rendre(); });
      });
      zone.querySelector('[data-ajouter-n]').addEventListener('click', () => { natures.push({ code: '', libelle: '', code_paie: null, couleur: couleurNatureDefaut(), ordre: (natures.length + 1) * 10, actif: true }); rendre(); });
      zone.querySelector('[data-enregistrer-n]').addEventListener('click', async () => {
        try {
          natures = (await api.pointage.enregistrerNaturesAbsence(natures)).map((x) => ({ ...x, existant: true }));
          rendre();
          this.app.message(texte('pointage.natures.enregistrees'), 'succes');
        } catch (e) { this.app.erreur(e); }
      });
    };
    rendre();
  }

  /**
   * Profils de paie : rubriques (code, libellé, unité, saisie, code de paie) et règles typées (paramètres en JSON :
   * voir TYPES_REGLE de paie.js) ; contrôle `controlerProfil` avant l'envoi.
   */
  async #profils(admin) {
    const zone = this.conteneur.querySelector('[data-profils]');
    let profils = await api.pointage.profils();
    let courant = profils[0] ?? null;
    const ro = admin ? '' : 'disabled';
    const options = (o) => Object.entries(o).map(([valeur, libelle]) => ({ valeur, libelle, detail: valeur }));
    /** Combos des colonnes à liste fermée (unité, saisie, type de règle). */
    const combos = (tr, objet, colonnes) => {
      for (const [cle, liste] of colonnes) {
        const c = creerCombo({ options: options(liste), valeur: objet[cle], vide: false });
        c.readOnly = !admin;
        c.addEventListener('change', () => { objet[cle] = c.valeurCombo; });
        tr.querySelector(`[data-c="${cle}"]`).append(c);
      }
    };
    const rendre = () => {
      zone.innerHTML = `<div class="titre-actions"><nav class="onglets crm-vues">${profils.map((x, i) => `<button type="button" data-p="${i}" class="${x === courant ? 'actif' : ''}">${echapper(x.libelle || x.code || texte('pointage.profils.nouveau'))}${x.actif ? '' : ` ${texteHtml('pointage.profils.inactif')}`}</button>`).join('')}</nav>
        <span class="titre-actions-boutons">${admin ? boutonIcone('nouveau', 'ajouter', 'pointage.profils.nouveau_aide') : ''}${admin && courant ? ` <button type="button" data-enregistrer-p title="${texteHtml('pointage.profils.enregistrer_aide')}">${iconeHtml('enregistrer')} ${texteHtml('commun.enregistrer')}</button>` : ''}</span></div>
        ${courant ? `<p class="ligne"><label>${texteHtml('commun.code')} <input data-code size="10" value="${echapper(courant.code)}" ${admin && !courant.id ? '' : 'readonly'}></label>
          <label>${texteHtml('commun.libelle')} <input data-libelle size="36" value="${echapper(courant.libelle)}" ${ro}></label>
          <label><input type="checkbox" data-export ${courant.export ? 'checked' : ''} ${ro}> ${texteHtml('pointage.profils.exporte')}</label>
          <label><input type="checkbox" data-actif ${courant.actif ? 'checked' : ''} ${ro}> ${texteHtml('pointage.parametres.actif')}</label></p>
          <h3>${texteHtml('pointage.profils.rubriques')}</h3><table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('commun.code')}</th><th>${texteHtml('commun.libelle')}</th><th>${texteHtml('pointage.profils.unite')}</th><th>${texteHtml('pointage.profils.saisie')}</th><th>${texteHtml('pointage.natures.code_paie')}</th><th>${texteHtml('pointage.parametres.ordre_colonne')}</th><th></th></tr></thead><tbody>
          ${courant.rubriques.map((r, i) => `<tr data-r="${i}"><td><input data-f="code" size="8" value="${echapper(r.code)}" ${ro}></td><td><input data-f="libelle" size="28" value="${echapper(r.libelle)}" ${ro}></td>
            <td data-c="unite"></td><td data-c="saisie"></td>
            <td><input data-f="code_paie" size="8" value="${echapper(r.code_paie ?? '')}" ${ro}></td><td><input data-f="ordre" type="number" size="3" value="${r.ordre}" ${ro}></td>
            <td>${admin ? boutonIcone('retirer-r', 'retirer', 'pointage.profils.retirer_rubrique') : ''}</td></tr>`).join('')}</tbody></table>
          ${admin ? `<p>${boutonIcone('ajouter-r', 'ajouter', 'pointage.profils.ajouter_rubrique')}</p>` : ''}
          <h3>${texteHtml('pointage.profils.regles')}</h3><table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('pointage.profils.type')}</th><th>${texteHtml('pointage.paie.rubrique')}</th><th>${texteHtml('pointage.profils.parametres')}</th><th>${texteHtml('pointage.parametres.ordre_colonne')}</th><th>${texteHtml('pointage.natures.active')}</th><th></th></tr></thead><tbody>
          ${courant.regles.map((r, i) => `<tr data-g="${i}"><td data-c="type"></td><td><input data-f="rubrique" size="8" value="${echapper(r.rubrique ?? '')}" ${ro}></td>
            <td><input data-f="parametres" size="60" value="${echapper(JSON.stringify(r.parametres ?? {}))}" ${ro}></td><td><input data-f="ordre" type="number" size="3" value="${r.ordre}" ${ro}></td>
            <td><input type="checkbox" data-f="actif" ${r.actif ? 'checked' : ''} ${ro}></td><td>${admin ? boutonIcone('retirer-g', 'retirer', 'pointage.profils.retirer_regle') : ''}</td></tr>`).join('')}</tbody></table>
          ${admin ? `<p>${boutonIcone('ajouter-g', 'ajouter', 'pointage.profils.ajouter_regle')}</p>` : ''}
          <p class="aide">${texteHtml('pointage.profils.aide_parametres')}</p>` : ''}`;
      zone.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => { courant = profils[Number(b.dataset.p)]; rendre(); }));
      zone.querySelector('[data-nouveau]')?.addEventListener('click', () => {
        profils.push(courant = { id: null, code: '', libelle: '', export: true, ordre: (profils.length + 1) * 10, actif: true, rubriques: [], regles: [] }); rendre();
      });
      zone.querySelectorAll('tr[data-r]').forEach((tr) => combos(tr, courant.rubriques[Number(tr.dataset.r)], [['unite', UNITES_RUBRIQUE], ['saisie', SAISIES_RUBRIQUE]]));
      zone.querySelectorAll('tr[data-g]').forEach((tr) => combos(tr, courant.regles[Number(tr.dataset.g)], [['type', TYPES_REGLE]]));
      if (!courant || !admin) return;
      zone.querySelector('[data-code]').addEventListener('change', (e) => { courant.code = e.target.value.trim().toUpperCase(); });
      zone.querySelector('[data-libelle]').addEventListener('change', (e) => { courant.libelle = e.target.value; });
      zone.querySelector('[data-export]').addEventListener('change', (e) => { courant.export = e.target.checked; });
      zone.querySelector('[data-actif]').addEventListener('change', (e) => { courant.actif = e.target.checked; });
      const lier = (tr, objet) => tr.querySelectorAll('[data-f]').forEach((el) => el.addEventListener('change', () => {
        const f = el.dataset.f;
        if (f === 'actif') objet[f] = el.checked;
        else if (f === 'ordre') objet[f] = Number(el.value) || 0;
        else if (f === 'parametres') {
          try { objet[f] = JSON.parse(el.value || '{}'); el.classList.remove('invalide'); } catch { el.classList.add('invalide'); }
        } else if (f === 'code' || f === 'rubrique') objet[f] = el.value.trim().toUpperCase() || null;
        else objet[f] = el.value;
      }));
      zone.querySelectorAll('tr[data-r]').forEach((tr) => {
        const r = courant.rubriques[Number(tr.dataset.r)];
        lier(tr, r);
        tr.querySelector('[data-retirer-r]').addEventListener('click', () => { courant.rubriques.splice(courant.rubriques.indexOf(r), 1); rendre(); });
      });
      zone.querySelectorAll('tr[data-g]').forEach((tr) => {
        const g = courant.regles[Number(tr.dataset.g)];
        lier(tr, g);
        tr.querySelector('[data-retirer-g]').addEventListener('click', () => { courant.regles.splice(courant.regles.indexOf(g), 1); rendre(); });
      });
      zone.querySelector('[data-ajouter-r]').addEventListener('click', () => { courant.rubriques.push({ code: '', libelle: '', unite: 'H', saisie: 'C', code_paie: null, ordre: (courant.rubriques.length + 1) * 10 }); rendre(); });
      zone.querySelector('[data-ajouter-g]').addEventListener('click', () => { courant.regles.push({ type: 'CUMUL_HEURES', rubrique: null, parametres: {}, ordre: (courant.regles.length + 1) * 10, actif: true }); rendre(); });
      zone.querySelector('[data-enregistrer-p]').addEventListener('click', async () => {
        if (zone.querySelector('.invalide')) { this.app.message(texte('pointage.profils.json_illisible'), 'erreur'); return; }
        for (const x of profils) {
          const e = controlerProfil(x);
          if (e.length) { this.app.message(texte('pointage.profils.erreur', { code: x.code, erreurs: e.map((c) => MESSAGES_PAIE[c]).join(', ') }), 'erreur'); return; }
        }
        try {
          profils = await api.pointage.enregistrerProfils(profils);
          courant = profils.find((x) => x.code === courant.code) ?? profils[0] ?? null;
          rendre();
          this.app.message(texte('pointage.profils.enregistres'), 'succes');
        } catch (e) { this.app.erreur(e); }
      });
    };
    rendre();
  }
}

/**
 * Congés et absences (`/pointage/conges?etat=&service=&du=&au=&recherche=`) : demandes et congés des salariés visibles
 * (service RH : tous ; responsable de service : ses équipiers ; sinon les siens), filtres état, service, période et
 * recherche ; « ＋ Demande » pour soi ou un équipier ; une ligne ouvre la demande (service RH : nature, valider, refuser).
 */
export class PageCongesPointage extends PageBase {
  icone = icone('pointage_conge');

  urlCourante() {
    const p = new URLSearchParams(Object.entries({ etat: this.etat, service: this.service, du: this.du, au: this.au, recherche: this.recherche }).filter(([, v]) => v));
    return `/pointage/conges?${p}`;
  }

  async ouvrir() {
    this.titre = texte('pointage.conges_page.titre');
    this.etat = this.requete.etat ?? '';
    this.service = this.requete.service ?? '';
    this.du = this.requete.du ?? ajouterJours(aujourdhui(), -31);
    this.au = this.requete.au ?? ajouterJours(aujourdhui(), 120);
    this.recherche = this.requete.recherche ?? '';
    this.conteneur.innerHTML = `<div class="page-parametres page-pointage"><div class="entete-page"><h1 class="page-titre">${iconeHtml('pointage_conge')} ${texteHtml('pointage.conges_page.titre')}</h1>
      <p class="ligne">${texteHtml('pointage.export.du')} <input type="date" data-du value="${this.du}"> ${texteHtml('pointage.synthese.au')} <input type="date" data-au value="${this.au}"> · <span data-etat></span> <span data-service></span>
        <input type="search" data-recherche placeholder="${texteHtml('pointage.barre.recherche')}" value="${echapper(this.recherche)}">
        ${boutonIcone('nouveau', 'ajouter', 'pointage.conges_page.nouveau', 'pointage.conges_page.nouveau_aide')}</p></div>
      <div data-resultat></div></div>`;
    const c = this.conteneur;
    this.ref = await api.pointage.referentiels();
    const etat = creerCombo({ options: Object.values(ETAT_CONGE).map((v) => ({ valeur: v, libelle: texte(`pointage.conges_page.filtre.${v}`) })),
      valeur: this.etat, vide: true, titre: texte('pointage.conges_page.etat') });
    c.querySelector('[data-etat]').append(etat);
    const srv = creerCombo({ options: this.ref.services.map((s) => ({ valeur: s.id, libelle: s.parent_id ? `${icone('sous_niveau')} ${s.libelle}` : s.libelle, detail: s.code })), valeur: this.service, vide: true, titre: texte('pointage.export.service') });
    c.querySelector('[data-service]').append(srv);
    const changer = () => {
      Object.assign(this, { etat: etat.valeurCombo, service: srv.valeurCombo, du: c.querySelector('[data-du]').value, au: c.querySelector('[data-au]').value, recherche: c.querySelector('[data-recherche]').value.trim() });
      this.app.routeur.remplacerUrl(this.urlCourante());
      this.#charger();
    };
    etat.addEventListener('change', changer);
    srv.addEventListener('change', changer);
    c.querySelectorAll('[data-du], [data-au], [data-recherche]').forEach((el) => el.addEventListener('change', changer));
    c.querySelector('[data-nouveau]').addEventListener('click', async () => {
      if (!this.donnees) return;
      const ordre = this.ref.parametres.ordre_nom;
      const salaries = this.donnees.salaries.map((x) => ({ id: x.id, libelle: nomSalarie(x, ordre), detail: [x.matricule, x.service].filter(Boolean).join(' · ') }));
      const r = await ouvrirConge(this.app, { initial: { salarie: this.donnees.moi ?? '', du: aujourdhui(), au: aujourdhui() }, salaries, rh: this.donnees.rh, natures: this.donnees.natures });
      if (r) { this.app.message(texte('pointage.saisie.conge_enregistre'), 'succes'); this.#charger(); }
    });
    await this.#charger();
  }

  async #charger() {
    const zone = this.conteneur.querySelector('[data-resultat]');
    try { this.donnees = await api.pointage.conges({ du: this.du, au: this.au, service: this.service, etat: this.etat, recherche: this.recherche }); } catch (e) { this.app.erreur(e); return; }
    const d = this.donnees;
    const ordre = this.ref.parametres.ordre_nom;
    const nature = (code) => d.natures.find((n) => n.code === code)?.libelle ?? code ?? '';
    const aTraiter = d.conges.filter((x) => x.etat === 'DEMANDE').length;
    const deux = (a, b) => `<th>${texteHtml(`pointage.conges_page.${a}`)}<br><small>${texteHtml(`pointage.conges_page.${b}`)}</small></th>`;
    zone.innerHTML = `<p class="aide">${texteHtml('pointage.conges_page.nombre', { nombre: d.conges.length })}${aTraiter ? ` · <b>${texteHtml('pointage.conges_page.a_traiter', { nombre: aTraiter })}</b>` : ''} · ${texteHtml(`pointage.conges_page.${d.rh ? 'rh' : 'non_rh'}`)}.</p>
      ${d.conges.length ? `<div class="tableau-defilant"><table class="tableau-compact"><thead><tr>${deux('salarie', 'matricule_service')}<th>${texteHtml('pointage.conges.periode')}</th><th class="nombre">${texteHtml('pointage.conges.jours')}</th>
        ${deux('nature', 'etat_court')}${deux('commentaire', 'reponse')}${deux('demande_par', 'le')}${deux('traite_par', 'le')}</tr></thead><tbody>
        ${d.conges.map((x) => `<tr class="cliquable etat-conge-${x.etat.toLowerCase()}" data-id="${x.id}"><td class="synthese-nom">${echapper(nomSalarie(x, ordre))}<br><small class="aide">${echapper([x.matricule, x.service].filter(Boolean).join(' · '))}</small></td>
          <td>${periodeConge(x)}</td><td class="nombre">${String(x.jours).replace('.', ',')}</td>
          <td>${pastilleConge(x, d.natures)} ${echapper(x.etat === ETAT_CONGE.VALIDE ? nature(x.nature) : ETATS_CONGE[x.etat])}</td>
          <td>${echapper(x.commentaire ?? '')}${x.reponse ? `<br><small class="aide">${echapper(x.reponse)}</small>` : ''}</td>
          <td>${echapper(nomCompte(x.demande_par))}<br><small>${formatDate(x.demande_le)}</small></td><td>${echapper(nomCompte(x.traite_par))}<br><small>${x.traite_le ? formatDate(x.traite_le) : ''}</small></td></tr>`).join('')}</tbody></table></div>`
    : `<p class="aide">${texteHtml('pointage.conges_page.aucun')}</p>`}`;
    zone.querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', async () => {
      const r = await ouvrirConge(this.app, { conge: d.conges.find((x) => String(x.id) === tr.dataset.id), rh: d.rh, natures: d.natures });
      if (r) this.#charger();
    }));
  }
}
