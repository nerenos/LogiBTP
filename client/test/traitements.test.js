import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { menus } from '../src/app/navigation/menus.js';
import { ROUTES } from '../src/app/pages/index.js';
import { texte } from '@logibtp/socle/dictionnaire';

const lire = (f) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8');

// Traitements longs, lot 9 : branchement du cœur client.
describe('traitements longs, cœur client', () => {
  it('le planning écoute la diffusion du socle et le réexport provisoire du cœur est supprimé', () => {
    expect(existsSync(fileURLToPath(new URL('../src/app/diffusion.js', import.meta.url)))).toBe(false);
    expect(lire('../src/app/pages/planning.js')).toContain("socle/js/src/diffusion.js'");
  });

  it("la page d'administration est routée et dans le menu Paramètres, réservée à l'administrateur", () => {
    expect(ROUTES.some((r) => r.chemin === '/parametres/traitements')).toBe(true);
    const app = (admin) => ({ moduleActif: () => true, estAdmin: () => admin, peutGererThemes: () => admin, preferences: { get: () => 'auto' }, fenetres: { liste: () => [] }, acces: () => true, peut: () => true });
    const entree = (a) => menus(a).find((m) => m.code === 'parametres').elements().find((e) => e.url === '/parametres/traitements');
    expect(entree(app(true)).desactive).toBe(false);
    expect(entree(app(false)).desactive).toBe(true);
    expect(entree(app(true)).libelle).toBe(texte('navigation_btp.menus.parametres.parametres_traitements.libelle'));
  });

  it("l'application abonne globalement la diffusion et monte l'icône de la barre", () => {
    const source = lire('../src/app/traitements.js');
    expect(source).toContain('SUJET_DIFFUSION.TRAITEMENTS');
    expect(source).toContain('marquerTraitementsActifs');
    expect(source).toContain('new IconeTraitements');
    expect(lire('../src/main.js')).toContain("@logibtp/traitement/ui/traitement.css");
    expect(lire('../src/app/application.js')).toContain('demarrerTraitements');
  });

  it('la transformation de plusieurs pièces est déclarée avec son nom et le lien vers le document créé (lot 17)', () => {
    // Lecture du source : le `node_modules` du worktree ne résout pas tous les paquets du socle (voir le plan, lot 9).
    const source = lire('../src/app/traitements.js');
    expect(source).toContain('declarerTraitement(TRAITEMENT_DOCUMENT.TRANSFORMATION_MULTIPLE');
    expect(source).toContain('urlDocument(tache.resultat.documentId)');
    expect(texte('traitements_btp.libelles.documents_plusieurs')).toBe('Transformation de plusieurs pièces');
  });
});
