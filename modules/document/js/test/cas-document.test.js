import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lireCas, verifier, verifierErreurs } from '@logibtp/socle/testing';
import { calculerDocument, comparerResultats } from '../src/index.js';

// Jeux du module Document (moteur générique), partagés avec LogiBTP.Documents.Tests (xUnit).
const dossier = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tests/cas');

describe('Module Document : jeux de test partagés du moteur générique', () => {
  for (const { fichier, cas } of lireCas(dossier)) {
    it(`${fichier} – ${cas.nom}`, () => {
      const res = calculerDocument(cas.entree);
      const a = cas.attendu;
      const fautes = [];
      verifierErreurs(a.erreurs, res.erreurs, fautes);
      if (a.document) verifier(a.document, res.document, 'document', fautes);
      if ('situation' in a) {
        if (a.situation === null) expect(res.situation ?? null, 'situation').toBeNull();
        else verifier(a.situation, res.situation, 'situation', fautes);
      }
      for (const [id, att] of Object.entries(a.lignes ?? {})) verifier(att, res.lignes.find((l) => l.lig_id === Number(id)), `lignes[${id}]`, fautes);
      for (const att of a.tva ?? []) verifier(att, res.tva.find((t) => t.tva_code === att.tva_code), `tva[${att.tva_code}]`, fautes);
      if (a.pied) {
        expect(res.pied).toHaveLength(a.pied.length);
        a.pied.forEach(({ lignes, ...att }, i) => {
          verifier(att, res.pied[i], `pied[${i}]`, fautes);
          expect(res.pied[i].lignes).toEqual(lignes);
        });
      }
      // Pieds de section (documents à plusieurs sections) : structure de chaque pied.
      for (const ps of a.pieds_sections ?? []) {
        const obtenu = (res.pieds_sections ?? []).find((x) => x.lig_id === ps.lig_id);
        expect(obtenu, `pieds_sections[${ps.lig_id}]`).toBeTruthy();
        expect(obtenu.pied).toHaveLength(ps.pied.length);
        ps.pied.forEach(({ lignes, ...att }, i) => {
          verifier(att, obtenu.pied[i], `pieds_sections[${ps.lig_id}][${i}]`, fautes);
          expect(obtenu.pied[i].lignes).toEqual(lignes);
        });
      }
      expect(fautes).toEqual([]);
    });

    it(`${fichier} – stabilité`, () => {
      const r1 = calculerDocument(cas.entree);
      const r2 = calculerDocument({ ...cas.entree, document: r1.document, lignes: r1.lignes });
      expect(comparerResultats(r1, r2)).toEqual([]);
    });
  }
});

describe('Module Document : comparaison client / serveur', () => {
  const resultat = (libelle) => ({ document: {}, lignes: [{ lig_id: 1, lig_libelle_affiche: libelle }] });

  it('libellé échappé par le client, en clair après le nettoyage du serveur : pas d\'écart', () => {
    expect(comparerResultats(
      resultat('Réparation d&#39;une couv et d&#39;un bardage &quot;neuf&quot;&nbsp;!'),
      resultat('Réparation d\'une couv et d\'un bardage "neuf"\u00a0!'),
    )).toEqual([]);
  });

  it('caractères accentués en entités numériques (campagne T1223d, S10-7) : pas d\'écart, &lt; et &amp; gardés', () => {
    expect(comparerResultats(resultat('R&#233;novation &#8211; Les &#xC9;rables'), resultat('Rénovation – Les Érables'))).toEqual([]);
    expect(comparerResultats(resultat('a &#60; b'), resultat('a < b'))).toHaveLength(1);
  });

  it('libellés de texte différent : écart', () => {
    expect(comparerResultats(resultat('d&#39;une couv'), resultat('d\'un bardage'))).toHaveLength(1);
  });
});
