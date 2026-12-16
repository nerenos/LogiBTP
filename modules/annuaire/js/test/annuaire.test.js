import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  sirenValide, siretValide, cleTva, tvaValide, ibanValide, bicValide, erreursIdentifiants, planifierCoordonnees,
  FournisseurAnnuaireMemoire, coordonneesParDefaut, construireGraphe, fusionnerGraphes, enColonneAnnuaire, planFusion, motsDoublon,
} from '../src/index.js';
import { disposerGraphe } from '@logibtp/graphe';

const dossier = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tests/cas');
const lire = (f) => JSON.parse(fs.readFileSync(path.join(dossier, f), 'utf-8'));

describe('identifiants (jeu partagé 01_identifiants.json)', () => {
  const jeu = lire('01_identifiants.json');
  it('SIREN', () => jeu.siren.forEach((c) => expect(sirenValide(c.valeur), c.valeur).toBe(c.attendu)));
  it('SIRET', () => jeu.siret.forEach((c) => expect(siretValide(c.valeur), c.valeur).toBe(c.attendu)));
  it('clé de TVA', () => jeu.cle_tva.forEach((c) => expect(cleTva(c.siren)).toBe(c.attendu)));
  it('TVA intracommunautaire', () => jeu.tva.forEach((c) => expect(tvaValide(c.valeur), c.valeur).toBe(c.attendu)));
  it('IBAN', () => jeu.iban.forEach((c) => expect(ibanValide(c.valeur), c.valeur).toBe(c.attendu)));
  it('BIC', () => jeu.bic.forEach((c) => expect(bicValide(c.valeur), c.valeur).toBe(c.attendu)));
  for (const c of jeu.personnes) {
    it(`personne : ${c.nom}`, () => expect(erreursIdentifiants(c.valeurs).map(({ champ, code }) => ({ champ, code }))).toEqual(c.erreurs));
  }
});

describe('plan des coordonnées (jeu partagé 02_coordonnees.json)', () => {
  for (const c of lire('02_coordonnees.json').cas) {
    it(c.nom, () => {
      const r = planifierCoordonnees({ existantes: c.existantes, saisies: c.saisies, partages: c.partages });
      expect(r.operations).toEqual(c.attendu.operations);
      expect(r.erreurs.map(({ index, champ, code }) => ({ index, champ, code }))).toEqual(c.attendu.erreurs);
      expect(r.choix_requis).toEqual(c.attendu.choix_requis);
    });
  }
});

describe("fusion d'un tiers provisoire (jeu partagé 04_fusion.json)", () => {
  for (const c of lire('04_fusion.json').cas) {
    it(c.nom, () => expect(planFusion(c.source, c.cible, c.choix)).toEqual(c.attendu));
  }
  it('mots comparés pour un doublon de nom', () => {
    for (const c of lire('04_fusion.json').mots_doublon) expect(motsDoublon(c.nom), c.nom).toEqual(c.attendu);
  });
});

/** Annuaire de test : une société, un établissement, un individu salarié de la société et client particulier. */
function annuaire(options = {}) {
  return new FournisseurAnnuaireMemoire({
    niveaux: [{ code: 'SOCIETE', libelle: 'Société', ordre: 1 }, { code: 'ETABLISSEMENT', libelle: 'Établissement', ordre: 2 }, { code: 'PARTICULIER', libelle: 'Particulier', morale: false, ordre: 9 }],
    casquettes: [{ code: 'CLIENT', libelle: 'Client', groupes: ['client'] }, { code: 'FOURNISSEUR', libelle: 'Fournisseur', groupes: ['fournisseur'] }],
    types_lien: [{ code: 'FACTURER_A', libelle: 'Facturer à', libelle_inverse: 'Payeur pour' }],
    personnes: [
      { id: 1, code: 'ENT', niveau: 'SOCIETE', raison_sociale: 'ENT SAS', casquettes: ['FOURNISSEUR'], siret: '40483304800022' },
      { id: 2, code: 'ENT-LYON', niveau: 'ETABLISSEMENT', raison_sociale: 'ENT Lyon', parent_id: 1, casquettes: ['FOURNISSEUR'] },
    ],
    individus: [{ id: 1, civilite: 'M.', nom: 'Ab', prenom: 'Jean', roles: [] }],
    rattachements: [{ id: 1, per_id: 1, ind_id: 1, fonction: 'Commercial', principal: true }],
    coordonnees: [
      { id: 1, nature: 'ADRESSE', ligne1: '1 rue du Port', code_postal: '69002', ville: 'Lyon', pays: 'FR' },
      { id: 2, nature: 'TELEPHONE', valeur: '04 72 00 00 01' },
      { id: 3, nature: 'ADRESSE', ligne1: '8 impasse des Lilas', code_postal: '69100', ville: 'Villeurbanne', pays: 'FR' },
      { id: 4, nature: 'TELEPHONE', valeur: '06 12 34 56 78' },
    ],
    usages: [
      { id: 1, coo_id: 1, per_id: 1, usage: 'SIEGE', principal: true, ordre: 0 },
      { id: 2, coo_id: 1, per_id: 2, usage: 'PRINCIPALE', principal: true, ordre: 0 },
      { id: 3, coo_id: 2, per_id: 1, usage: 'STANDARD', principal: true, ordre: 0 },
      { id: 4, coo_id: 3, ind_id: 1, usage: 'PERSONNELLE', principal: true, ordre: 0 },
      { id: 5, coo_id: 4, rat_id: 1, usage: 'PORTABLE', principal: true, ordre: 0 },
    ],
    ...options,
  });
}

describe('annuaire en mémoire', () => {
  it('lit les coordonnées partagées avec les autres fiches', async () => {
    const a = annuaire();
    const g = await a.geres('personne').lire(a.personnes[0]);
    const adresse = g.coordonnees.find((u) => u.nature === 'ADRESSE');
    expect(adresse.partages).toEqual([{ type: 'personne', id: 2, libelle: 'ENT Lyon', usage: 'PRINCIPALE' }]);
    expect(g.rattachements[0]).toMatchObject({ individu: 'M. Jean Ab', fonction: 'Commercial', principal: true });
    expect(g.rattachements[0].coordonnees[0]).toMatchObject({ valeur: '06 12 34 56 78', usage: 'PORTABLE' });
    expect(g.enfants.map((e) => e.id)).toEqual([2]);
  });

  it('coordonnée partagée : choix requis, puis modification pour toutes les fiches avec historique', async () => {
    const a = annuaire();
    const g = await a.geres('personne').lire(a.personnes[0]);
    const coordonnees = g.coordonnees.map((u) => (u.nature === 'ADRESSE' ? { ...u, ligne1: '3 rue du Port' } : u));
    await expect(a.geres('personne').valider(a.personnes[0], { coordonnees })).rejects.toMatchObject({ code: 'CHOIX_REQUIS' });
    const avecChoix = coordonnees.map((u) => (u.nature === 'ADRESSE' ? { ...u, choix: 'MODIFICATION' } : u));
    await a.geres('personne').ecrire(a.personnes[0], { coordonnees: avecChoix });
    expect(a.personnes[1].adresse).toBe('3 rue du Port, 69002 Lyon');
    expect(await a.historiqueCoordonnee(1)).toMatchObject([{ avant: { ligne1: '1 rue du Port' } }]);
  });

  it('coordonnée partagée : autre information pour cette fiche seulement', async () => {
    const a = annuaire();
    const g = await a.geres('personne').lire(a.personnes[1]);
    const coordonnees = g.coordonnees.map((u) => ({ ...u, ligne1: '9 quai Perrache', choix: 'AUTRE' }));
    await a.geres('personne').ecrire(a.personnes[1], { coordonnees });
    expect(a.personnes[1].adresse).toBe('9 quai Perrache, 69002 Lyon');
    expect(a.personnes[0].adresse).toBe('1 rue du Port, 69002 Lyon');
    expect(a.coordonnees).toHaveLength(5);
  });

  it('coordonnée modifiée par ailleurs entre-temps : refus', async () => {
    const a = annuaire();
    const g = await a.geres('personne').lire(a.personnes[0]);
    a.coordonnees.find((c) => c.id === 2).valeur = '04 72 99 99 99';
    const coordonnees = g.coordonnees.map((u) => (u.nature === 'TELEPHONE' ? { ...u, valeur: '04 72 00 00 02' } : u));
    await expect(a.geres('personne').valider(a.personnes[0], { coordonnees })).rejects.toMatchObject({ code: 'COORDONNEE_MODIFIEE' });
  });

  it('usage supprimé : coordonnée orpheline supprimée, coordonnée encore utilisée conservée', async () => {
    const a = annuaire();
    await a.geres('personne').ecrire(a.personnes[0], { coordonnees: [] });
    expect(a.coordonnees.map((c) => c.id)).toEqual([1, 3, 4]);
  });

  it('contact créé depuis une personne (nouvel individu) et rattachement supprimé', async () => {
    const a = annuaire();
    const g = await a.geres('personne').lire(a.personnes[1]);
    const rattachements = [...g.rattachements, {
      nouvel_individu: { civilite: 'Mme', nom: 'Durand', prenom: 'Lucie' }, fonction: 'Assistante', coordonnees: [{ nature: 'EMAIL', usage: 'PRO', valeur: 'l.durand@ent.fr' }],
    }];
    await a.geres('personne').ecrire(a.personnes[1], { rattachements });
    const lucie = a.individus.find((i) => i.nom === 'Durand');
    expect(lucie).toMatchObject({ personnes: 'ENT Lyon', fonction: 'Assistante', email: 'l.durand@ent.fr' });
    // Rattachement absent de la saisie : inchangé ; retrait explicite : supprimé avec ses coordonnées propres.
    await a.geres('personne').ecrire(a.personnes[1], { rattachements: [] });
    expect(a.rattachements.filter((r) => r.per_id === 2)).toHaveLength(1);
    const g2 = await a.geres('personne').lire(a.personnes[1]);
    await a.geres('personne').ecrire(a.personnes[1], { rattachements: g2.rattachements.map((r) => ({ rat_id: r.rat_id, supprime: true })) });
    expect(a.rattachements.filter((r) => r.per_id === 2)).toEqual([]);
    expect(a.coordonnees.some((c) => c.valeur === 'l.durand@ent.fr')).toBe(false);
  });

  it('compte particulier : personne titulaire, coordonnées personnelles partagées (même identifiant)', async () => {
    const a = annuaire();
    const { id } = await a.creerParticulier(1);
    const p = a.personnes.find((x) => x.id === id);
    expect(p).toMatchObject({ niveau: 'PARTICULIER', raison_sociale: 'M. AB Jean', casquettes: ['CLIENT'], adresse: '8 impasse des Lilas, 69100 Villeurbanne' });
    const g = await a.geres('individu').lire(a.individus[0]);
    expect(g.rattachements.map((r) => r.personne)).toEqual(['ENT SAS', 'M. AB Jean']);
    expect(g.coordonnees[0].partages).toEqual([{ type: 'personne', id, libelle: 'M. AB Jean', usage: 'PERSONNELLE' }]);
    expect((await a.creerParticulier(1)).existant).toBe(true);
  });

  it('coordonnées proposées : celles des fiches liées, sans doublon', async () => {
    const a = annuaire();
    const p = await a.coordonneesProposees('personne', 2);
    expect(p.map((c) => [c.coo_id, c.source.type, c.source.id])).toEqual([[1, 'personne', 1], [2, 'personne', 1]]);
    const i = await a.coordonneesProposees('individu', 1);
    expect(i.map((c) => c.coo_id)).toEqual([1, 2, 4]);
  });

  it('liens entre personnes (vus des deux côtés) et contrôles', async () => {
    const a = annuaire();
    await a.geres('personne').ecrire(a.personnes[1], { liens: [{ autre_id: 1, tli_code: 'FACTURER_A' }] });
    const g = await a.geres('personne').lire(a.personnes[0]);
    expect(g.liens).toMatchObject([{ inverse: true, autre_id: 2, tli_code: 'FACTURER_A' }]);
    await expect(a.geres('personne').valider(a.personnes[0], { liens: [{ autre_id: 1, tli_code: 'FACTURER_A' }] })).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(() => a.controlerPersonne(1, { parent_id: 2 })).toThrow('Hiérarchie');
    expect(() => a.controlerPersonne(2, { siret: '404 833 048 00022' })).toThrow(/SIRET/);
  });

  it('recherche sans accents ni casse, coordonnées par défaut', async () => {
    const a = annuaire();
    expect((await a.rechercherPersonnes({ recherche: 'ent-lyon' })).map((p) => p.id)).toEqual([2]);
    expect((await a.rechercherPersonnes({ casquette: 'CLIENT' }))).toEqual([]);
    expect((await a.rechercherIndividus({ recherche: 'jean' }))[0].nom_complet).toBe('M. Jean Ab');
    expect(coordonneesParDefaut().map((c) => c.nature)).toEqual(['ADRESSE', 'TELEPHONE', 'EMAIL']);
  });

  it('filtre des choix : tiers et individu écartés des choix, présents dans la fiche', async () => {
    const base = annuaire();
    const tous = (await base.rechercherPersonnes()).map((p) => p.id);
    const individus = (await base.rechercherIndividus()).map((i) => i.id);
    const ecarte = tous[0];
    const a = annuaire({ filtreChoix: { personne: (p) => p.id !== ecarte, individu: (i) => i.id !== individus[0] } });
    expect((await a.rechercherPersonnes()).map((p) => p.id)).toEqual(tous.filter((id) => id !== ecarte));
    expect((await a.rechercherIndividus()).map((i) => i.id)).toEqual(individus.slice(1));
    expect((await a.personne(ecarte)).id).toBe(ecarte);
    expect((await base.rechercherPersonnes()).map((p) => p.id)).toEqual(tous);
  });
});

describe('rattachements par page', () => {
  /** Une personne et 45 contacts (dont un principal), noms numérotés. */
  function nombreux() {
    const individus = Array.from({ length: 45 }, (_, i) => ({ id: i + 1, nom: `Contact${String(i + 1).padStart(2, '0')}`, prenom: i === 30 ? 'Élodie' : 'Jean', roles: [] }));
    return new FournisseurAnnuaireMemoire({
      niveaux: [{ code: 'SOCIETE', libelle: 'Société', ordre: 1 }],
      personnes: [{ id: 1, code: 'S', niveau: 'SOCIETE', raison_sociale: 'Société S', casquettes: [] }],
      individus, rattachements: individus.map((i) => ({ id: i.id, per_id: 1, ind_id: i.id, fonction: i.id === 7 ? 'Directeur' : 'Ouvrier', principal: i.id === 40, actif: i.id !== 1 })),
    });
  }

  it('la fiche lit la première page et le nombre ; pages suivantes et recherche', async () => {
    const a = nombreux();
    const g = await a.geres('personne').lire(a.personnes[0]);
    expect(g.nb_rattachements).toBe(45);
    expect(g.rattachements).toHaveLength(20);
    expect(g.rattachements[0].individu).toBe('Jean Contact40');
    expect(g.rattachements.at(-1).individu).toBe('Jean Contact19'); // « Élodie » trié sans accent en deuxième
    const p3 = await a.pageRattachements('personne', 1, { page: 3 });
    expect(p3).toMatchObject({ total: 45, page: 3, taille: 20 });
    // Principal, puis actifs par nom, l'inactif en dernier.
    expect(p3.lignes.map((r) => r.individu)).toEqual(['Jean Contact42', 'Jean Contact43', 'Jean Contact44', 'Jean Contact45', 'Jean Contact01']);
    expect((await a.pageRattachements('personne', 1, { recherche: 'directeur' })).lignes.map((r) => r.ind_id)).toEqual([7]);
    expect((await a.pageRattachements('personne', 1, { recherche: 'elodie' })).total).toBe(1);
  });

  it("enregistrement partiel : modification d'un contact d'une autre page, doublon refusé", async () => {
    const a = nombreux();
    const p3 = await a.pageRattachements('personne', 1, { page: 3 });
    const r = p3.lignes[0];
    await a.geres('personne').ecrire(a.personnes[0], { rattachements: [{ ...r, fonction: 'Chef de chantier' }] });
    expect(a.rattachements.find((x) => x.id === r.rat_id).fonction).toBe('Chef de chantier');
    expect(a.rattachements).toHaveLength(45);
    await expect(a.geres('personne').valider(a.personnes[0], { rattachements: [{ ind_id: 5, fonction: 'Doublon' }] })).rejects.toMatchObject({ code: 'VALIDATION' });
  });
});

describe('graphe relationnel (jeu partagé 03_graphe.json)', () => {
  const jeu = lire('03_graphe.json');
  for (const c of jeu.cas) it(c.nom, () => expect(construireGraphe(jeu.donnees, c.depart, c.options)).toEqual(c.attendu));

  it('disposition en couches : groupe en haut, dépôts puis contacts en bas, sans chevauchement', () => {
    const g = construireGraphe(jeu.donnees, { type: 'personne', id: 3 }, { profondeur: 2, contacts: true, max_contacts: 8 });
    const { positions } = disposerGraphe(g, { ecartX: 100, ecartY: 50, enColonne: enColonneAnnuaire });
    const y = (k) => positions.get(k).y;
    expect(y('P1')).toBeLessThan(y('P2'));
    expect(y('P2')).toBeLessThan(y('P3'));
    expect(y('P3')).toBeLessThan(y('P5'));
    expect(y('P5')).toBeLessThan(y('I1'));
    for (const [k, p] of positions) for (const [k2, p2] of positions) if (k !== k2 && p.y === p2.y) expect(Math.abs(p.x - p2.x)).toBeGreaterThanOrEqual(100 - 1e-6);
  });

  it("développement d'un nœud : graphes fusionnés, résumé des contacts retiré quand tous sont affichés", () => {
    const a = construireGraphe(jeu.donnees, { type: 'personne', id: 3 }, { profondeur: 1, max_contacts: 2 });
    const b = construireGraphe(jeu.donnees, { type: 'personne', id: 3 }, { profondeur: 1, max_contacts: 20 });
    const f = fusionnerGraphes(a, b);
    expect(f.noeuds.some((n) => n.cle === 'G3')).toBe(false);
    expect(f.noeuds.filter((n) => n.type === 'individu').map((n) => n.cle).sort()).toEqual(['I1', 'I2', 'I3', 'I4']);
    expect(f.noeuds.filter((n) => n.depart).map((n) => n.cle)).toEqual(['P3']);
  });

  it('annuaire en mémoire : même construction', async () => {
    const g = await annuaire().graphe('individu', 1, { profondeur: 1 });
    expect(g.noeuds.map((n) => n.cle)).toEqual(['P1', 'I1']);
    expect(g.aretes.map((x) => x.cle)).toEqual(['R1']);
  });
});

describe('tiers provisoires en mémoire', () => {
  it('doublons : SIRET bloquant, nom proche à confirmer, puis création provisoire', async () => {
    const a = annuaire();
    expect((await a.doublons({ raison_sociale: 'SARL Ent' })).noms.map((p) => p.id)).toEqual([2, 1]);
    await expect(a.creerProvisoire({ raison_sociale: 'Nouveau', siret: '404 833 048 00022' })).rejects.toMatchObject({ code: 'DOUBLON_SIRET' });
    await expect(a.creerProvisoire({ raison_sociale: 'ENT' })).rejects.toMatchObject({ code: 'DOUBLON_NOM' });
    await expect(a.creerProvisoire({ raison_sociale: 'X', siret: '123' })).rejects.toMatchObject({ code: 'VALIDATION' });
    const p = await a.creerProvisoire({ raison_sociale: 'ENT', casquettes: ['CLIENT'], confirme: true });
    expect(p).toMatchObject({ raison_sociale: 'ENT', niveau: 'SOCIETE', provisoire: true, casquettes: ['CLIENT'] });
    expect((await a.validerProvisoire(p.id)).provisoire).toBe(false);
    await expect(a.validerProvisoire(p.id)).rejects.toMatchObject({ code: 'NON_PROVISOIRE' });
  });

  it('contact créé à la volée : doublons d’individus proposés, rattachement au tiers avec e-mail et téléphone', async () => {
    const a = annuaire();
    await expect(a.creerContact(2, { prenom: 'Paul' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(a.creerContact(99, { nom: 'Durand' })).rejects.toMatchObject({ code: 'INTROUVABLE' });
    // Même nom qu'un individu existant : proposé (pas encore contact de ENT Lyon), création sur confirmation seulement.
    const doublon = await a.creerContact(2, { prenom: 'jean', nom: 'AB' }).catch((e) => e);
    expect(doublon).toMatchObject({ code: 'DOUBLON_CONTACT', details: { individus: [{ id: 1, nom_complet: 'M. Jean Ab', rattache: false }] } });
    expect((await a.creerContact(1, { nom: 'Ab' }).catch((e) => e)).details.individus[0].rattache).toBe(true);
    // Individu existant rattaché : premier contact du tiers, donc principal.
    const r = await a.creerContact(2, { ind_id: 1, fonction: 'Conducteur de travaux', email: 'jean.ab@ent.fr' });
    expect(r).toMatchObject({ ind_id: 1, per_id: 2, individu: 'M. Jean Ab', fonction: 'Conducteur de travaux', principal: true });
    expect(r.coordonnees.map((c) => [c.nature, c.usage, c.valeur])).toEqual([['EMAIL', 'PRO', 'jean.ab@ent.fr']]);
    // Déjà contact : rattachement rendu tel quel, sans doublon.
    expect((await a.creerContact(2, { ind_id: 1 })).rat_id).toBe(r.rat_id);
    expect(a.rattachements.filter((x) => x.per_id === 2)).toHaveLength(1);
    // Nouvel individu : non principal (le tiers en a déjà un), coordonnées contrôlées.
    await expect(a.creerContact(2, { nom: 'Durand', email: 'pas-un-courriel' })).rejects.toMatchObject({ code: 'VALIDATION' });
    const n = await a.creerContact(2, { civilite: 'Mme', prenom: 'Léa', nom: 'Durand', telephone: '06 11 22 33 44' });
    expect(n).toMatchObject({ individu: 'Mme Léa Durand', principal: false });
    expect(n.coordonnees.map((c) => [c.nature, c.valeur])).toEqual([['TELEPHONE', '06 11 22 33 44']]);
    expect(a.individus.find((i) => i.id === n.ind_id)).toMatchObject({ nom: 'Durand', prenom: 'Léa' });
    expect((await a.creerContact(2, { nom: 'Durand', confirme: true })).ind_id).not.toBe(n.ind_id);
  });

  it('fusion : valeurs choisies, contacts et coordonnées reportés, références de l’hôte, provisoire supprimé', async () => {
    const a = annuaire();
    const p = await a.creerProvisoire({ raison_sociale: 'Ent provisoire', casquettes: ['CLIENT'], confirme: true });
    a.usages.push({ id: 9, coo_id: 3, per_id: p.id, usage: 'SIEGE', principal: true, ordre: 0 }, { id: 10, coo_id: 1, per_id: p.id, usage: 'SIEGE', principal: true, ordre: 1 });
    a.rattachements.push({ id: 7, per_id: p.id, ind_id: 1, fonction: 'Acheteur' });
    a.usages.push({ id: 11, coo_id: 2, rat_id: 7, usage: 'BUREAU', principal: true, ordre: 0 });
    a.personnes.find((x) => x.id === p.id).commentaire = 'Saisi sur chantier';
    a.reporterFusion = (s, c) => ({ documents: s !== c ? 2 : 0 });
    const apercu = await a.apercuFusion(p.id, 1);
    expect(apercu.conflits).toEqual(['per_raison_sociale']);
    const r = await a.fusionner(p.id, { cible_id: 1, choix: { per_raison_sociale: 'cible' } });
    expect(r).toEqual({ cible_id: 1, reports: { coordonnees: 1, documents: 2 } });
    const ent = a.personnes.find((x) => x.id === 1);
    expect(ent).toMatchObject({ raison_sociale: 'ENT SAS', commentaire: 'Saisi sur chantier', casquettes: ['FOURNISSEUR', 'CLIENT'] });
    expect(a.personnes.some((x) => x.id === p.id)).toBe(false);
    // Coordonnée 3 reportée sans être principale (la société a déjà son adresse principale) ; la 1 n'est pas doublée.
    expect(a.usages.filter((u) => u.per_id === 1).map((u) => [u.coo_id, !!u.principal])).toEqual([[1, true], [2, true], [3, false]]);
    // Individu déjà contact : un seul rattachement, qui reçoit les coordonnées de l'autre (la 2).
    expect(a.rattachements.filter((x) => x.ind_id === 1).map((x) => x.id)).toEqual([1]);
    expect(a.usages.filter((u) => u.rat_id === 1).map((u) => u.coo_id)).toEqual([4, 2]);
    await expect(a.fusionner(1, { cible_id: 2 })).rejects.toMatchObject({ code: 'NON_PROVISOIRE' });
  });
});
