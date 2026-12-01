# Audit d'accessibilité — Application complète — 2026-11-29

## Synthèse

| Sévérité | Défauts nouveaux |
|---|---|
| Critique | 7 |
| Majeur | 15 |
| Mineur | 14 |
| **Total** | **36** |

Ces 36 défauts s'ajoutent aux 24 de l'audit des salariés du 28/11 (`a11y-2026-11-28.md`, codes C1–C6, M1–M10, m1–m8). Les codes continuent la même numérotation : C7, M11, m9… La section « Constats du 28/11 sur d'autres écrans » indique l'étendue de ces constats sur le reste de l'application. Ils ne sont pas recomptés.

**Pages couvertes** :
- **Desktop** : 1440 × 900, thèmes clair et sombre.
- **Scan axe** : 151 écrans distincts, soit 302 passages (clair + sombre), et 381 vues analysées avec les onglets des fiches. Le périmètre comprend :
  - tous les écrans des menus : Accueil, Commercial, Achats, Affaires, Exécution, Planning et pointage, Ressources, Annuaire et bibliothèque, Stock, CRM, mail et GED, Comptabilité, Paramètres (31 pages) ;
  - une fiche ou un document ouvert depuis chaque liste qui en a, avec chaque onglet de fiche ;
  - le module Terrain (`/terrain`, `/borne`) en 390 × 844.
- **Contrôles interactifs** (agent `ui-auditor`, MCP Playwright), sur un écran par famille :
  - liste (`/liste/devis`) ;
  - fiche personne (Coordonnées, Tarifs) ;
  - document (`/document/6`, éditeur de lignes) ;
  - planning (Gantt) ;
  - pointage (saisie) ;
  - CRM (notes, nouvelle note) ;
  - GED ;
  - stock (magasin) ;
  - paramètres (documents, pointage) ;
  - Terrain et borne à 390 px ;
  - arbre de la bibliothèque.

**Méthode** :
1. **Scan axe-core 4.14** (WCAG 2.0 / 2.1 / 2.2 A et AA) par `e2e/audit-a11y-application.spec.ts` : 26 tests passés en 16,9 min. 9 règles sont en défaut :

   | Règle axe | Nœuds | Écrans |
   |---|---|---|
   | `label` | 6 299 | 62 |
   | `aria-required-attr` | 2 638 | 103 |
   | `target-size` | 1 488 | 40 |
   | `color-contrast` | 763 | 214 |
   | `aria-required-parent` | 32 | 2 |
   | `nested-interactive` | 18 | 3 |
   | `label-content-name-mismatch` | 10 | 4 |
   | `scrollable-region-focusable` | 8 | 4 |
   | `list` | 8 | 2 |

   Rapports bruts : `test-results/a11y-application/` (`rapport.md`, `ecrans.md`, `rapport.json`).
2. **Contrôles clavier et ARIA** de ce qu'axe ne voit pas :
   - ordre de Tab, focus visible, retour du focus des fenêtres ;
   - combos dépliés, menus contextuels, onglets, arbres ;
   - raccourcis tapés dans un champ ;
   - Terrain en 390 px.
3. **Thème et règles du projet** : couleurs en dur, `<select>`, dates, touches en dur. Chaque sélecteur est rattaché au composant qui le produit par `graphify query`, puis par lecture des lignes désignées.

**Les 4 correctifs qui règlent le plus de défauts** :
1. **Nom des champs de tableau** (C7). Une fonction du socle nomme chaque champ par l'en-tête de sa colonne. Elle est activée une fois dans `client/src/app/application.js:63`, comme `activerCombos`. Elle règle environ 6 000 des 6 299 nœuds `label`, sur 62 écrans, dont les 31 pages de paramètres.
2. **Combo du socle** (C1 du 28/11), qui reste le premier défaut en nombre : 2 576 nœuds `aria-required-attr` sur 78 écrans.
3. **Thème sombre** :
   - `--texte-sur-accent` (C4 du 28/11) ;
   - `--lien` défini dans le thème (C12) ;
   - `[hidden]` rendu prioritaire (M21).

   Ensemble, ils règlent 413 des 763 nœuds `color-contrast` (le compteur de la cloche à lui seul : 209 écrans).
4. **Composants clavier communs** : `activerOnglets` (M13), arbre à tabindex itinérant (C8, C9, M17) et lignes cliquables (C11). Ils rendent utilisables au clavier les listes (vues), la bibliothèque, la GED, le pointage, le planning, le document et le magasin.

**Non testé, et pourquoi** :
- **Écrans en erreur pendant le scan**. Ils ont été scannés dans l'état où ils s'affichent, mais leur contenu n'est pas couvert (détail en annexe B) :

  | Écran | Erreur |
  |---|---|
  | CRM › suivi | 500 |
  | Paramètres › ressources | 500 |
  | Paramètres › révision | 500 |
  | Nouvel équipement SAV | erreur JavaScript |
  | Rentabilité › faits | 404 |
  | Projection | 404 |
  | Éditions | 404, sans élément à éditer |
  | Factures électroniques reçues | 422 |
  | Nouveau mail | 409 |

- **Détails non ouverts**, liste vide dans la démo : Équipement SAV, Lot de stock, CRM › demande.
- **Écrans scannés avant la fin de leur affichage**, dans un seul des deux thèmes : fiche chantier (clair), fiche affaire (sombre), lots de stock (clair). Le scan n'y trouve que le bandeau (3 cibles sur 21, 0 ou 1 règle), alors que l'autre thème en relève 2 ou 3. Ces écrans ne sont donc couverts que par l'autre thème. Cause probable : le défaut connu d'affichage de la liste.
- **Actions qui écrivent**, non lancées pour respecter la lecture seule : enregistrements, erreurs de validation, mode modification d'un document validé, saisie dans la grille de pointage (elle enregistre d'elle-même).
- **Glisser-déposer du panneau « À planifier »** : le panneau est vide dans la démo ; le défaut est déduit du code.
- **Contrastes du thème sombre dans les contrôles interactifs** : le navigateur MCP n'émule pas le sombre. Ces contrastes viennent du scan axe, qui a émulé les deux thèmes.
- **Lecteur d'écran réel, zoom 200 %, reflow à 320 px** (1.4.4, 1.4.10) : seuls la borne et le Terrain ont été vus en 390 px.
- **Piège de focus des `<dialog>` modales** : comportement natif de `showModal`, non compté, comme le 28/11.

**Ce qui fonctionne** :
- Aucun `<select>` natif visible : `activerCombos` les remplace tous. Aucun débordement horizontal à 1440 px.
- Terrain à 390 px : aucun débordement, `tablist` correct, cibles du contenu de 44 px ou plus, `aria-expanded` sur ☰.
- Menu contextuel du socle : s'ouvre par Maj+F10, le focus va au premier élément, ↓ parcourt, Échap rend le focus à la grille.
- `confirmer` / `ouvrirDialogue` : titre relié, Échap ferme, le focus revient au déclencheur.
- Grille du document : atteinte au Tab ; les flèches déplacent la cellule courante, bien marquée.
- Combos `creerCombo` : ↓ déplie et Entrée choisit ; `listbox` et `option` sont présents.
- Séparateurs du socle : ←/→ redimensionnent (planning, pointage).
- La frappe dans les champs et dans la zone riche n'est pas capturée par les raccourcis.
- Pages Pointage : `<h1>`, `toolbar`, `complementary`, boutons d'icône avec `aria-label`.

---

## Critique

Bloque un utilisateur au clavier ou au lecteur d'écran, ou contraste inférieur à 3:1.

| # | Critère / règle | Écrans | `fichier:ligne` à corriger | Constat | Correctif proposé |
|---|---|---|---|---|---|
| C7 | 1.3.1, 4.1.2, 3.3.2 (axe `label`, environ 6 000 nœuds) | 62 écrans : les 31 pages de paramètres (référentiels 1 330 nœuds, comptabilité 454, exécution 448, documents 388, ressources 372, sous-traitance 364, pointage 346…), plan comptable, tiers comptables, synthèse des pointages, marchés à facturer, fiche personne › Tarifs, CRM › plans, nouvel équipement SAV, magasin | Pas de composant commun : chaque écran écrit `<td><input data-c=…>`. Exemples : `client/src/app/pages/parametres-referentiels.js:62-67` ; `client/src/app/pages/comptabilite.js` (`data-compte`) ; `modules/document/js/ui/parametrage.js:80-94` ; `client/src/app/pages/parametres-documents.js:248-251`, `:312-313` ; `client/src/app/pages/pointage.js:242`, `:851`, `:1034` ; `client/src/app/annuaire/tarifs-fournisseur.js:30-41` ; `client/src/app/pages/marches-a-facturer.js:78` ; `client/src/app/stock/magasin.js:44` | Les champs, cases, couleurs et combos des tableaux éditables n'ont aucun nom accessible : l'en-tête `<th>` ne nomme pas un `<input>`. Le lecteur d'écran annonce « modifier, texte » pour chaque cellule. C3 (28/11) est un cas de ce défaut. | Dans le socle, `activerNomsChamps(racine)`, sur le modèle d'`activerCombos` (`socle/js/src/ui/combo.js:123`, avec `MutationObserver`). Pour tout `input`, `textarea` ou `.combo` placé dans un `td` et sans nom, poser `aria-label` = texte du `<th>` de la colonne, suivi du texte de la 1re cellule de la ligne. L'appeler dans `application.js:63`. Une case de sélection seule (`data-coche`, `data-choix`) prend `texte('commun.selectionner_ligne', { ligne })`. |
| C8 | 2.1.1, 4.1.2 | Toutes les listes (panneau des vues) | `modules/liste/js/ui/panneau-vues.js:35`, `:44`, `:124`, `:133` (boutons en `tabindex=-1` l. 126, 136, 138) | `role=tree` sans aucun `treeitem` focusable. Seul le clic agit (l. 44). Au clavier, on ne peut ni changer de vue, ni déplier un thème, ni marquer ★. | Tabindex itinérant sur les `treeitem`. ↑/↓, ←/→ et Entrée par des actions du groupe `liste` (`declarerRaccourcis` + `actionDe`). `role=group` sous chaque thème, `aria-selected` sur la vue courante, `aria-label` par `texte()`. |
| C9 | 2.1.1, 4.1.2 (axe `aria-required-parent` 32 nœuds, `list` 8) | Bibliothèque (`vue=12`, `vue=1400`) : Familles, Natures ; référentiels de la bibliothèque | `modules/bibliotheque/js/ui/arbres.js:112-116` ; `modules/bibliotheque/js/ui/referentiels.js:113` | `span.bib-ouvrir` n'est ni focusable ni actionnable au clavier : les sous-familles repliées sont inaccessibles. Les `<ul>` imbriqués (l. 116) n'ont pas `role=group`. Les feuilles portent `aria-expanded=""`. | `<button>` avec `aria-expanded` et `aria-label` par `texte()`. `role="group"` sur l'`ul` enfant. →/← par `actionDe`. Pas d'`aria-expanded` sur une feuille. |
| C10 | 2.1.1 (axe `scrollable-region-focusable`, 4 vues) | Planning (Gantt, charge, pose, atelier) | `modules/planning/js/ui/vue-planning.js:43` (`.vp-corps`), `:405` (barres) | Les barres `div.vp-barre` ne sont pas focusables et la vue n'a aucun gestionnaire de clavier : sélection, déplacement et redimensionnement à la souris seulement. La zone qui défile n'est pas atteignable au clavier. | Barres focusables (tabindex itinérant, `aria-label` par `texte()` : chantier, dates, ressource). Entrée ouvre l'onglet Tâche. Déplacer et redimensionner par des actions du groupe `planning` (`actionDe`), comme `separateur.js`. `.vp-corps` en `tabindex=0` avec un nom. |
| C11 | 2.1.1 | Saisie, Congés et Synthèse des pointages ; repas ; inventaires ; équipes ; ressources d'une tâche | `client/src/app/pages/pointage.js:519`, `:542`, `:751`, `:1210` ; `client/src/app/pointage/repas.js:30` ; `client/src/app/stock/inventaires.js:43` ; `client/src/app/pages/planning-equipes.js:72` ; `client/src/app/planning/ressources-tache.js:237` (style `client/src/styles.css:653`) | `tr.cliquable` ne s'ouvre qu'au clic : on ne peut pas choisir au clavier le salarié à pointer. | `activerLignesCliquables(racine)` dans le socle : `tabindex`, Entrée et Espace par `actionDe`, `aria-current` sur la ligne ouverte. Ou bien le nom de la ligne en `<button class="lien">`. |
| C12 | 1.4.3 Contraste, 2,91:1 (axe `color-contrast`) | Thème sombre : tout `button.lien` du cœur (Rentabilité : « Mois en cours », « Depuis l'origine »…) | `client/src/styles.css:941` | `color: var(--lien, #1d5fbf)` : `--lien` n'existe pas dans `socle/js/personnalisation/theme.css`. Le repli fixe `#1d5fbf` (accent du clair) s'applique en sombre, sur `#16181c`. La règle masque en plus celle du socle (`socle/js/src/ui/socle.css:277`, `var(--accent)`). C'est aussi une couleur en dur. | Supprimer la règle de `styles.css:941` : celle du socle suffit. Ou définir `--lien` dans `theme.css`, en clair et dans les deux blocs sombres (l. 50 et 72). |
| C13 | 1.4.3 Contraste, 1,30:1 ; règle « couleur en dur » | Éditions (`/edition`), clair et sombre | `client/src/styles.css:384` | `.edition-pages { background: #7d838c }` en dur. Le message `p.aide` (`--discret`) y tombe à 1,30:1 en clair et 1,48:1 en sombre. | Variable de thème `--fond-apercu`. Messages de la zone dans `--texte-sur-apercu` (ou dans une carte `--surface`). |

## Majeur

Critère WCAG AA non respecté.

| # | Critère / règle | Écrans | `fichier:ligne` à corriger | Constat | Correctif proposé |
|---|---|---|---|---|---|
| M11 | 2.4.3 Ordre du focus | Fiche personne › Coordonnées (🕘) ; libellé d'une ligne de document ; toute fenêtre de `ouvrirModale` | `socle/js/src/ui/dialogue.js:116-123` ; `modules/annuaire/js/ui/coordonnees.js:212` ; `socle/js/src/ui/editeur-riche.js:86` ; 11 autres `fond.remove()` (analyse-coefs, bibliotheque/appel, structure/adresses, entreprises-fr/recherche, fiche/parametrage, ged/depot, liste/concepteur, liste/themes, navigation/panneau-fenetres) | Fermée par `remove()`, la fenêtre laisse le focus sur `<body>`. `ouvrirDialogue` (l. 47), lui, rend bien le focus. | `ouvrirModale` mémorise l'élément actif. Une `fermerModale(d)` du socle fait `close()`, puis `remove()`, puis rend le focus. Les 12 appelants l'utilisent. |
| M12 | 4.1.2, 1.1.1 (boutons à icône seule) | 🕘 de la fiche personne ; 📥 📄 ✕ des Tarifs ; 📎 ◧ ⬓ ◨ du document ; ✕ du planning (sans aucun nom) ; Ajouter du CRM ; ancrages de la liste | `socle/js/src/dictionnaire/index.js:176-180` (`iconeHtml`). Usages : `modules/annuaire/js/ui/coordonnees.js:113` ; `client/src/app/annuaire/tarifs-fournisseur.js:43-48` ; `client/src/app/pages/document.js:62-64`, `:78` ; `client/src/app/pages/planning.js:1059` ; `client/src/app/pages/crm-note.js:178`, `:221`, `:245` ; `modules/liste/js/ui/liste.js:192-194` | `iconeHtml` rend un emoji brut (sans `aria-hidden`) ou une `<img alt="">`. Un bouton à icône seule est donc nommé par le glyphe, ou n'a aucun nom. Cause du socle, dont M10 (28/11) est un cas. | Emoji dans `<span aria-hidden="true">`. `boutonIcone(nom, libelle)` dans le socle, qui pose `aria-label` et `title` par `texte()`. |
| M13 | 4.1.2, 2.1.1 (onglets hors fiche) | Document ; panneau du planning ; Terrain ; magasin (Sortie / Retour) ; vues du CRM | `client/src/app/pages/document.js:74-81` ; `client/src/app/pages/planning.js:183` ; `client/src/app/stock/magasin.js:28` ; `client/src/app/pages/crm.js:37` ; `client/src/app/pages/crm-demandes.js:33` ; outil commun `socle/js/src/ui/onglets.js` | Document : `tab` sans `aria-controls` ni tabindex itinérant, ←/→ sans effet. Planning et magasin : aucun rôle, état rendu par la seule classe `actif`. Terrain : `tablist` correct, mais ←/→ sans effet. Vues du CRM : pas d'`aria-current`. | `activerOnglets(nav)` dans `onglets.js` : rôles, `aria-selected`, tabindex itinérant, ←/→/Début/Fin par `actionDe(e, 'onglets')`. L'appliquer aussi à la fiche (corrige M2). |
| M14 | 2.4.7, 1.4.11 (repère de focus < 3:1, hors bandeau) | Menu contextuel ; grille du document ; jetons ; tuiles de la GED ; zone riche du CRM | `socle/js/src/ui/socle.css:53`, `:190`, `:296` ; `modules/ged/js/ui/ged.css:102` ; `client/src/styles.css:480` | Le repère n'est qu'un fond ou une ombre `--accent-clair` : 1,46:1 en clair, 1,1:1 en sombre. La zone riche du CRM n'en a aucun. | `outline: 2px solid var(--focus, var(--accent))` (même variable que m4). `.crm-riche:focus-within` avec une bordure `var(--accent)`. |
| M15 | 2.1.1 | CRM › nouvelle note (barre de mise en forme) | `client/src/app/crm/crm.js:125-129` | Les boutons n'écoutent que `mousedown` : Entrée et Espace sont sans effet. | Écouter `click` (en gardant `preventDefault` sur `mousedown` pour la sélection), ou reprendre la barre de `editeur-riche.js`. |
| M16 | 4.1.2 | Zone riche du CRM ; éditeur de libellé | `client/src/app/crm/crm.js:123` ; `socle/js/src/ui/editeur-riche.js:48` | `contenteditable` sans `role=textbox`, sans `aria-multiline`, sans nom. | `role="textbox" aria-multiline="true"`, `aria-label` par `texteHtml`. |
| M17 | 2.1.1, 4.1.2, 2.4.3, 2.5.8 | GED (arbre des dossiers), coffre | `modules/ged/js/ui/explorateur.js:407-419` ; `modules/ged/js/ui/ged.css:65` | Pas de `tree` ni de `treeitem` ; le dossier n'est pas focusable. « Déplier » n'a ni le nom du dossier ni `aria-expanded`, et mesure 17,6 px de large. Après Entrée, l'arbre est reconstruit et le focus tombe sur `<body>`. La liste du contenu se parcourt aux flèches, mais sans ARIA (même nature que C6). | `tree`, `treeitem`, tabindex itinérant, →/← par `actionDe(e, 'ged')`, `aria-label` par `texte()`. Après le rendu, focus rendu au même `data-chemin`. `.ged-deplier` en `min-width: 24px`. |
| M18 | 2.5.7 Mouvements de glissement (2.2 AA) | Planning › À planifier, barres | `modules/planning/js/ui/vue-planning.js:469` | Planifier, déplacer et redimensionner ne se font qu'en glissant. | Action « Planifier… » : ressource par `creerCombo`, date par `activerDates`, depuis un bouton ou un raccourci (`actionDe`). |
| M19 | 1.4.10 Redistribution ; 3.3.2 | `/borne` à 390 px | `client/src/app/pages/borne.js:107` | Jeton en `size=48` : 585 px dans 390 px, d'où un défilement horizontal. Nommé par le seul `placeholder` ; 35 px de haut. | Classe `borne-champ` sans `size` (`inline-size: 100%`, `min-block-size: 44px`). `aria-label` par `texteHtml`. |
| M20 | 2.5.8 ; règle 44 px du Terrain | Bandeau en gabarit téléphone (`/terrain`) : Retour 23 × 20, cloche 19 × 20, compte 19 × 20, Menus 83 × 35 | `modules/navigation/js/ui/navigation.css:44` ; `client/src/styles.css:28` ; `.bandeau-infos` de `modules/navigation/js/ui/bandeau.js` | Cibles de moins de 24 px. Le contenu du Terrain, lui, est conforme. `navigation.css:117` agrandit Retour en bandeau vertical seulement. | En gabarit téléphone : `min-width` et `min-height: var(--cible-tactile, 44px)` sur Retour, cloche, compte et Menus. |
| M21 | 1.3.1, 1.4.3 (2,92:1 en sombre) | Planning (5 vues) : bouton d'attente vide affiché | `client/src/app/pages/planning.js:177` ; cause `client/src/styles.css:584` (`.badge-exception { display: inline-block }`) | L'attribut `hidden` est écrasé par la classe : un bouton vide et focusable s'affiche, `#b45309` sur `#332619`. Le cœur corrige au cas par cas (`styles.css:67`, `:71`, `:92`, `:99`, `:107`, `:267`, `:618`, `:679` ; `socle.css:135`, `:283`, `:290`). | Une règle globale dans `socle/js/src/ui/socle.css` : `[hidden] { display: none !important; }`. Les règles au cas par cas tombent. En plus, `--pointage-avertissement-texte` éclairci en sombre. |
| M22 | 1.4.3 Contraste | Document (Net à payer) ; grille d'un document ou mouvement de stock (ligne sélectionnée) ; bibliothèque (nœuds vides) | `modules/document/js/ui/document.css:72` (`opacity: 0.8`) ; `socle/js/src/ui/socle.css:76` (`.col-type` `--discret` sur `--selection`) ; `modules/bibliotheque/js/ui/bibliotheque.css:53` (`opacity: 0.5`) | Ratios mesurés : Net à payer 3,59:1 (clair) et 4,40:1 (sombre) ; type et montants de la ligne sélectionnée 3,87:1 ; nœud « vide » 3,16:1. | Retirer les `opacity` et prendre une couleur du thème (`--texte` ; `--discret` seulement sur `--surface`). La ligne sélectionnée garde `color: inherit` (ou `--discret` assombri, voir M1). |
| M23 | 2.5.8 Taille de cible (axe `target-size`, 254 nœuds hors en-têtes de M7) | Listes (ancrage ◧ ⬓ ◨ et « – » du panneau) ; document ; bibliothèque (cases de l'arbre) ; rentabilité (dépli ▸, cases) ; planning (» ⧉) ; plan comptable ; ventilation | `modules/liste/js/ui/liste.js:192-195` ; `client/src/app/pages/document.js:62-65` ; `modules/bibliotheque/js/ui/arbres.js:114` ; `modules/rentabilite/js/ui/index.js:218` et `modules/rentabilite/js/ui/rentabilite.css:62` ; `client/src/app/pages/planning.js:184` | Cibles de 13 à 22 px, collées les unes aux autres. | Une variable de thème `--cible-min: 24px` (celle proposée pour M7), appliquée en `min-width` / `min-height` aux boutons d'icône (`.bouton-icone`, `[data-dock]`, `.rentabilite-bascule`) et aux cases des arbres. |
| M24 | 2.5.3 Étiquette dans le nom (axe `label-content-name-mismatch`) | Planning (4 vues) : onglets Alertes, Jalons | `client/src/app/pages/planning.js:183` | `aria-label="Alertes"` alors que le bouton affiche « ⚠ 1 » : le compteur visible n'est pas dans le nom. | Mettre à jour `aria-label` avec le compteur (`texte('planning_btp.panneau.onglet_compte', { libelle, n })`), en même temps que `.badge-onglet`. L'icône en `aria-hidden`. |
| M25 | 4.1.2 (axe `nested-interactive`) | Fiche marché et marché de sous-traitance › Gestion ; paramètres › calendriers ; planning › alertes | `client/src/app/fiches/fiche-structure.js:557` ; `client/src/app/pages/parametres-calendriers.js:207` ; `client/src/app/pages/planning.js:1001` | Des boutons de création, le champ Année et « Tout traiter » sont placés dans un `<summary>` : ils sont inatteignables ou annoncés avec le résumé. | Les sortir du `<summary>` : barre d'actions au début du contenu du `<details>`, ou en-tête `h3` + boutons hors de `summary`. |

## Mineur

Ergonomie, cohérence, règles du projet.

| # | Critère / règle | Écrans | `fichier:ligne` à corriger | Constat | Correctif proposé |
|---|---|---|---|---|---|
| m9 | Règle 44 px du Terrain | Terrain › Saisie libre | `client/src/styles.css:1080` | Champs de 40 px de haut. | `min-block-size: var(--cible-tactile, 44px)`. |
| m10 | 2.4.3 | Terrain › Retirer la ligne | `client/src/app/terrain/pointage-terrain.js:298` | Après le rendu, le focus tombe sur `<body>`. | Rendre le focus à la ligne voisine, ou au bouton d'ajout. |
| m11 | Ergonomie (Échap) | Feuille ☰ Menus (téléphone) | `modules/navigation/js/ui/bandeau.js:201-209` | Échap ne ferme pas la feuille (`aria-expanded` reste à `true`). | Action `fermer` par `actionDe`, puis focus rendu au bouton ☰. |
| m12 | 4.1.2 | Historique d'une coordonnée ; éditeur de libellé | `modules/annuaire/js/ui/coordonnees.js:205` ; `socle/js/src/ui/editeur-riche.js:35` | `<dialog>` sans nom, qui contient un second `role=dialog`. | `aria-labelledby` sur le `<dialog>`, rôle intérieur retiré. |
| m13 | 1.3.1 | `confirmer` / `alerter` | `socle/js/src/ui/dialogue.js:31` | Le message n'est pas relié à la fenêtre (pas d'`aria-describedby`). | `aria-describedby` vers `.dialogue-corps`. |
| m14 | 4.1.2 | Filtre Projet / Affaire / Chantier / Marché des listes de pièces | `client/src/app/structure/filtre-rattachement.js:82` | `radiogroup` sans nom ; 4 arrêts de Tab ; ←/→ sans effet. | `aria-labelledby` vers le titre ; tabindex itinérant et `actionDe`. |
| m15 | 3.3.2 (nom réduit au `placeholder` ou au `title`, hors m1) | Recherche des vues, code de rattachement, jalons, CRM, champs de date | `modules/liste/js/ui/panneau-vues.js:34` ; `client/src/app/structure/selection.js:99` ; `client/src/app/pages/planning.js:1037-1038` ; `client/src/app/pages/crm-note.js:178` ; `socle/js/src/ui/champ-date.js` | Nom accessible absent ou réduit à une aide. L'aide « Saisie abrégée… » des dates devient le nom du champ. | `aria-label` par `texteHtml` ; l'aide de date en `aria-describedby`. |
| m16 | 1.4.1 Couleur | Échéances en retard du CRM | `client/src/app/crm/crm.js:44` ; `client/src/app/pages/crm-demandes.js:74` ; `client/src/app/pages/crm-plan.js:139` | Le retard n'est rendu que par le rouge et le gras. | Icône par `iconeHtml` (en `aria-hidden`) et texte masqué par `texte()`. |
| m17 | Règle des dates (`activerDates`) | Planning, CRM, panneau du document, stock | 16 `datetime-local` : `client/src/app/pages/planning.js:1037`, `:1127-1128` ; `client/src/app/pages/crm-note.js:89`, `:244` ; `client/src/app/crm/crm.js:29`, `:37` ; `client/src/app/panneaux-btp.js:430` ; `client/src/app/stock/article.js:40`, `:45` ; `client/src/app/stock/clotures.js:19-20` ; `client/src/app/stock/etat-valorise.js:26` ; `client/src/app/stock/etat.js:29` ; `client/src/app/stock/inventaires.js:58`, `:116` ; date ISO brute affichée à `planning.js:1035` | Champs natifs, sans `completerDate`. | `activerDates` étendu à la date + heure ; affichage par `formatDateHeure`. |
| m18 | Règles « `<select>` simple » et « couleur en dur » | Éditeur de libellé (lignes de document, CRM) | `socle/js/src/ui/editeur-riche.js:43`, `:9` | `<select>` brut ; palette `#…` fixe, dont `#1f2328`, illisible en sombre. | `creerCombo` ; palette prise dans des variables du thème. |
| m19 | Règle « touche en dur » (hors m8) | CRM, éditeur de libellé, annuaire | `client/src/app/pages/crm-note.js:210` ; `socle/js/src/ui/editeur-riche.js:97` ; `modules/annuaire/js/ui/coordonnees.js:216` | `e.key === 'Enter'` / `'Escape'` testés en dur. | `actionDe(e, 'dialogue')`, ou un `<form>` avec `submit`. |
| m20 | 4.1.2 (`aria-pressed`, hors M5) | Pastilles du magasin ; ancrages du document et de la liste | `client/src/app/stock/magasin.js:58-61` ; `client/src/app/pages/document.js:62-64` ; `modules/liste/js/ui/liste.js:192-194` | État rendu par la seule classe `actif`. | `aria-pressed` mis à jour avec la classe. |
| m21 | 4.1.2 (cohérence) | Menu contextuel | `socle/js/src/ui/menu-contextuel.js:19` | `role=menu` sans nom. | `aria-label` par `texte()`. |
| m22 | 3.2.2 / 3.3.4 (prévention des erreurs) | Fiche personne › Tarifs | `client/src/app/annuaire/tarifs-fournisseur.js:89-96` | En consultation, les champs sont modifiables et la ligne s'enregistre en base au `focusout` : un simple Tab hors de la ligne écrit. | Lecture seule hors du mode modification de la fiche, ou enregistrement par un bouton, annoncé en `aria-live`. |

---

## Constats du 28/11 sur d'autres écrans

Ces constats ne sont pas recomptés. Leur correctif, prévu pour les salariés, vaut aussi pour les écrans ci-dessous.

| Code | Étendue mesurée le 29/11 | Composant |
|---|---|---|
| C1 | 2 576 nœuds `aria-required-attr` sur 78 écrans : tous les documents, fiches, plannings, pointages, CRM, stock, comptabilité et 22 pages de paramètres. S'y ajoutent 1 630 nœuds `label` sur des combos sans nom : ceux de `creerCombo` appelé sans `titre`, et ceux de `comboDepuisSelect` (`socle/js/src/ui/combo.js:82`), qui ne reprend que l'`aria-label` du `<select>`, pas son `<label for>` ni son `id`. | `socle/js/src/ui/combo.js:20`, `liste-deroulante.js:25`, `:104` ; ajouter la reprise de l'`id` (ou d'`aria-labelledby`) dans `comboDepuisSelect` (C7 nomme les combos de tableau) |
| C2 | Champs `.fiche-saisie-champ` sans libellé dans toutes les fiches du module Fiche (projet, affaire, chantier, marché, marché de sous-traitance, matériel, personne, individu, société, élément de bibliothèque) : environ 300 nœuds. | `modules/fiche/js/ui/fiche.js:499` (plus `client/src/app/fiches/fiche-annuaire.js:302`, `:323`, `:348` et `client/src/app/annuaire/choix.js:153`, qui créent leurs propres champs) |
| C4 | Compteur de la cloche (blanc sur `--accent` sombre, 2,41:1) sur **les 209 écrans** en sombre. Environ 70 boutons `principal` (Enregistrer, Créer, Valider…), segments « Tous » des 29 listes, `badge-onglet` du planning. Même cause dans `modules/navigation/js/ui/navigation.css:140` (`color: #fff`). | `socle/js/personnalisation/theme.css:57`, `:78` + `#fff` en dur |
| C5 | Autres règles de vue en `#b42318` : 2,42:1 en sombre (« Prochaine date » des ordres et des matériels, alertes, pannes, motifs, retards). | `client/src/app/vues-liste.js:358`, `:404`, `:412`, `:606`, `:804`, `:807` → `var(--danger)` (et `fond: '#fdecea'` → variable du thème) |
| C6 | Toutes les listes du module Liste (environ 40 écrans) ; même absence d'ARIA dans la liste du contenu de la GED (M17). | `modules/liste/js/ui/liste.js:184` |
| M1 | `--discret` sur `--titre-fond` (4,39:1) : badge « Consultation » sur 72 écrans, libellés d'indicateurs sur 25 fiches, `<small>` de synthèse sur 46, ligne de totaux des 16 listes, `<code>` des variables (Paramètres › mail, comptes, import OptimBTP). Sur `--selection`, voir M22. | `socle/js/personnalisation/theme.css:10`, `:20` |
| M2 / M3 | Les onglets de toutes les fiches (10 types) ; voir M13 pour un composant commun. | `modules/fiche/js/ui/fiche.js:245`, `:325`, `:330` |
| M4 | Séparateurs du planning (5 vues) et du panneau latéral du pointage : produits par le même `separateur()`. | `socle/js/src/ui/separateur.js:17-19` (appelé par `client/src/app/pages/planning.js:358` et `client/src/app/panneau-lateral.js:33`) |
| M7 | En-têtes tri / filtre (21 × 20 px) : 1 234 nœuds sur les 30 listes. | `modules/liste/js/ui/liste.css:132` |
| M9 | 58 des 148 écrans n'ont aucun `<h1>` : toutes les listes, fiches et documents, tout le planning, la bibliothèque, l'accueil Terrain. Seuls les 7 documents ont un `<main>`. | `client/index.html:13` |

---

## Découpage en lots

Un lot = un composant ou un module, avec son critère de fin. L'ordre suit le nombre de défauts réglés. Les lots du socle passent en premier, car les écrans en héritent.

| Lot | Composant / module | Défauts | Critère de fin |
|---|---|---|---|
| A1 | Socle : thème (`theme.css`, `socle.css`) | C4, M1, C12, C13, M21, M22 (part du thème), m4, M14 (outline) | `--texte-sur-accent`, `--lien` (ou règle de `styles.css:941` retirée), `--fond-apercu`, `--focus` créés en clair et en sombre ; `[hidden]` global ; aucun `#fff` ni `#7d838c` dans `socle.css`, `styles.css:30`, `:384`, `:941`, `navigation.css:140`. Le scan axe ne relève plus aucun `color-contrast` sur le compteur, les boutons principaux, `button.lien`, Éditions et le bouton d'attente du planning. |
| A2 | Socle : combo (`combo.js`, `liste-deroulante.js`) | C1 et reprise de l'`id` / du libellé dans `comboDepuisSelect` | 0 nœud `aria-required-attr` sur `.combo` ; un combo issu d'un `<select>` libellé garde son nom (test unitaire du socle) ; le scan axe ne relève plus de `.combo` dans `label`. |
| A3 | Socle : noms des champs de tableau (`activerNomsChamps`, appelée dans `application.js:63`) | C7, C3 | Test du socle : un `input` de `td` sans nom reçoit « en-tête · ligne » ; le scan axe ne relève plus de `label` dans les 31 pages de paramètres, le plan comptable, les tiers comptables, la synthèse des pointages, les marchés à facturer et les Tarifs. |
| A4 | Socle : fenêtres (`dialogue.js`, `editeur-riche.js`) | M11, m12, m13, m2, m3, m18, m19 (éditeur), M16 (éditeur) | `fermerModale` employée par les 12 appelants ; le focus revient au déclencheur à chaque fermeture (test Playwright sur 🕘 et sur le libellé de ligne) ; aucun `<select>` ni `#…` dans `editeur-riche.js`. |
| A5 | Socle : composants clavier (`onglets.js`, arbre, lignes cliquables, `iconeHtml`) | M13, M12, C11, m21, m20 (socle) | `activerOnglets`, `activerArbre` (tabindex itinérant, `actionDe`), `activerLignesCliquables` et `boutonIcone` livrés avec leurs tests ; `iconeHtml` met l'emoji en `aria-hidden`. |
| A6 | Module Liste | C6, M5, M7 (et M23 pour les ancrages), M10, m1, m8, C8, m15 (recherche des vues), m20 (ancrages) | Le panneau des vues se pilote entièrement au clavier ; `role=grid` et `aria-activedescendant` posés ; cibles ≥ 24 px ; 0 `target-size` sur les listes. |
| A7 | Module Fiche (et fiches du cœur) | C2, M2, M3, M6, m6, m7, M25 (`fiche-structure.js:557`), m22 (Tarifs) | 0 `label` sur `.fiche-saisie-champ` ; onglets par `activerOnglets`, focus rendu à l'onglet ; aucun bouton dans un `<summary>` ; les Tarifs n'écrivent plus au `focusout`. |
| A8 | Module Planning et page planning du cœur | C10, M18, M24, M21 (bouton d'attente), M23 (» ⧉), M25 (alertes), m17 (planning) | Barres focusables et déplaçables au clavier ; action « Planifier… » sans glisser ; 0 `scrollable-region-focusable`, `label-content-name-mismatch`, `nested-interactive` dans les 5 vues. |
| A9 | Pointage (cœur, `client/src/app/pages/pointage.js`, `terrain/`) et borne | C11 (lignes), M19, M20, m9, m10, m11 | Un salarié se choisit au clavier ; `/borne` sans défilement à 390 px ; toutes les cibles du Terrain ≥ 44 px, bandeau compris. |
| A10 | Module Bibliothèque | C9, M22 (nœuds vides), M23 (cases) | Arbres Familles et Natures en `tree` / `group` valide, dépliables au clavier ; 0 `aria-required-parent` et 0 `list`. |
| A11 | Module GED | M17, M14 (tuiles) | Arbre au clavier, focus conservé après dépli, repère de focus ≥ 3:1. |
| A12 | CRM (cœur) | M15, M16 (zone riche), m16, m17 (CRM), m19 (CRM), M13 (vues) | La barre de mise en forme répond à Entrée et Espace ; la zone riche est nommée ; le retard est signalé autrement que par la couleur. |
| A13 | Navigation (bandeau) | M8, M9, M20, m11 | `<main>`, lien d'évitement, `h1` par page ; menus avec `aria-expanded` et un contour visible ; feuille ☰ fermée par Échap. |
| A14 | Document (module et page du cœur) | M22 (Net à payer, ligne sélectionnée), M12 / m20 (ancrages et 📎), M13 (onglets), C5 (règles de vue en dur, `vues-liste.js`) | 0 `color-contrast` sur les documents en clair et en sombre ; ancrages nommés et à `aria-pressed`. |
| A15 | Dates date + heure | m17 | Aucun `datetime-local` natif restant ; `activerDates` couvre l'heure. |

Après chaque lot : relancer `npx playwright test e2e/audit-a11y-application.spec.ts --project=chromium --workers=1 --trace off --grep "<domaine>"`, puis comparer `test-results/a11y-application/rapport.md` avec celui du 29/11.

---

## Annexe A — rattachement des sélecteurs axe

| Règle axe | Sélecteurs (nœuds) | Composant producteur |
|---|---|---|
| `label` | `input[data-c]`, `input[type=checkbox][data-c]`, `input[type=color]`, `[data-f]`, `[data-compte]`, `[data-coche]`, `[data-choix]`, `[data-i]`… (environ 4 600) | Tableaux éditables des écrans du cœur et des modules → C7 |
| `label` | `input.combo` (1 630) | Combos sans nom (`creerCombo` sans `titre`, `comboDepuisSelect`) → C1 / C7 |
| `label` | `.fiche-saisie-champ` (environ 300) | `modules/fiche/js/ui/fiche.js:499` et fiches de l'annuaire → C2 |
| `aria-required-attr` | `.combo[role=combobox]` (2 576) | `combo.js:20` → C1 |
| `aria-required-attr` | `.ged-sep`, `.separateur-panneau-planning`, `.panneau-separateur` (62) | `separateur.js:17` → M4 |
| `aria-required-parent`, `list` | `li[role=treeitem]` sous `<ul>` (40) | `modules/bibliotheque/js/ui/arbres.js:112-116` → C9 |
| `color-contrast` | `span.compteur`, `button.principal`, `button.actif[data-tout]`, `badge-onglet` (sombre, environ 320) | `--accent` sombre + `#fff` → C4 |
| `color-contrast` | `.fiche-mode`, `small`, `.fiche-indicateur-libelle`, `code`, `.liste-totaux-etiquette` (clair, environ 360) | `--discret` / `--titre-fond` → M1 |
| `color-contrast` | `button.lien[data-raccourci]` (sombre) | `client/src/styles.css:941` → C12 |
| `color-contrast` | `p.aide` dans `.edition-pages` | `client/src/styles.css:384` → C13 |
| `color-contrast` | `button.badge-exception[hidden]` | `[hidden]` écrasé → M21 |
| `color-contrast` | `.net > small`, `.col-type`, `.col-coef`, `.mt`, `.bib-noeud-bib`, `span` des nœuds vides | `document.css:72`, `socle.css:76`, `bibliotheque.css:53` → M22 |
| `color-contrast` | `td[data-code=prochaine_date]`, `td[data-code=salaire_brut]` | `vues-liste.js` → C5 |
| `target-size` | `button[data-tri]`, `button[data-filtre]` (1 234) | `liste.css:132` → M7 |
| `target-size` | `[data-dock]`, `[data-action=reduire]`, `input[data-k]`, `.rentabilite-bascule`, `[data-cocher]`, `.ged-deplier`, `.bouton-icone` (254) | → M23, M17 |
| `nested-interactive` | `details[data-groupe] > summary`, `summary` des calendriers | `fiche-structure.js:557`, `parametres-calendriers.js:207` → M25 |
| `label-content-name-mismatch` | `button[data-onglet=alertes\|jalons]` | `planning.js:183` → M24 |
| `scrollable-region-focusable` | `.vp-corps` | `vue-planning.js:43` → C10 |

## Annexe B — anomalies fonctionnelles relevées pendant le scan (hors accessibilité)

| Écran | Symptôme | Cause (journal de l'API, source) |
|---|---|---|
| CRM › suivi (`/crm/suivi`) | 500 | `NullReferenceException` dans `modules/crm/dotnet/LogiBTP.Crm.Web/ServiceCrm.cs:95` (`DecrireAsync`) |
| Paramètres › ressources | 500 | `42601: syntax error at or near "IS"` dans `src/LogiBTP.Api/Btp/PlansEntretien.cs:182` |
| Paramètres › révision | 500 | `FormatException` (JSON illisible, position 269) dans `src/LogiBTP.Api/Btp/SqlBtp.cs:44` |
| Nouvel équipement SAV (`/sav/equipement/nouveau`) | `TypeError: Cannot set properties of null` : la page ne finit pas son rendu | `client/src/app/sav/equipement.js:87` : `[data-retrait]` n'existe qu'en modification (l. 75), mais il est rempli aussi en création |
| Rentabilité › faits, Projection, Éditions | 404 sur une ressource au chargement | Non analysé : sans doute le comportement attendu en l'absence de paramètre ou de donnée de démo, à confirmer |
| Factures électroniques reçues | 422, répété à chaque ligne | `invalid input syntax for type bigint: "FE901584231H"` : un identifiant de facture reçue (texte) est passé à une requête qui attend un entier (requête de la liste `fe_recues`, vue 1014) |
| Nouveau mail | 409 | Non analysé (aucun compte mail configuré ?) |
