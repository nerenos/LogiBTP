# Audit axe de l'application — 2026-11-30

Écrans : 302 passages (clair + sombre). Domaines relancés après création des données : Exécution et ordres, Stock, CRM, mail et GED.

## label — critical — 46 nœud(s), 15 sélecteur(s), 19 écran(s)
Form elements must have labels (https://dequeuniversity.com/rules/axe/4.14/label?application=playwright)

Écrans : Règlements reçus, Règlements émis, Habilitations, Fiche : élément de bibliothèque — Utilisations, Tiers comptables, Export comptable, Paramètres, Paramètres : champs-supplementaires, Paramètres : connexions, Paramètres : documents, Paramètres : editions, Paramètres : execution, Stock, Magasin, Approvisionnement, Lot de stock, CRM : nouvelle note, CRM : demandes, CRM : demande

- `.combo` — CRM : demande (dark)
  - `<input type="text" autocomplete="off" class="combo" role="combobox" aria-expanded="false" aria-haspopup="listbox">`
  - Fix any of the following:   Element does not have an implicit (wrapped) <label>   Element does not have an explicit <label>   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Elem
- `input[data-jours=""]` — Habilitations (dark)
  - `<input data-jours="" value="60" size="4" inputmode="numeric">`
  - Fix any of the following:   Element does not have an implicit (wrapped) <label>   Element does not have an explicit <label>   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Elem
- `span[data-segment=""] > .combo[type="text"][autocomplete="off"]` — Tiers comptables (dark)
  - `<input type="text" autocomplete="off" class="combo" role="combobox" aria-expanded="false" aria-haspopup="listbox">`
  - Fix any of the following:   Element does not have an implicit (wrapped) <label>   Element does not have an explicit <label>   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Elem
- `span[data-fiche=""] > .combo[type="text"][autocomplete="off"]` — Paramètres : champs-supplementaires (dark)
  - `<input type="text" autocomplete="off" class="combo" role="combobox" aria-expanded="false" aria-haspopup="listbox">`
  - Fix any of the following:   Element does not have an implicit (wrapped) <label>   Element does not have an explicit <label>   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Elem
- `input` — Paramètres : connexions (dark)
  - `<input data-rappels="" value="30, 7, 1" size="14">`
  - Fix any of the following:   Element does not have an implicit (wrapped) <label>   Element does not have an explicit <label>   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Elem
- `p:nth-child(4) > .combo[type="text"][autocomplete="off"]:nth-child(1)` — Paramètres : documents (dark)
  - `<input type="text" autocomplete="off" class="combo" role="combobox" aria-expanded="false" aria-haspopup="listbox">`
  - Fix any of the following:   Element does not have an implicit (wrapped) <label>   Element does not have an explicit <label>   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Elem
- `p:nth-child(4) > .combo[type="text"][autocomplete="off"]:nth-child(2)` — Paramètres : documents (dark)
  - `<input type="text" autocomplete="off" class="combo" role="combobox" aria-expanded="false" aria-haspopup="listbox">`
  - Fix any of the following:   Element does not have an implicit (wrapped) <label>   Element does not have an explicit <label>   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Elem
- `.mode-acomptes > p:nth-child(2) > .combo[type="text"][autocomplete="off"]` — Paramètres : documents (dark)
  - `<input type="text" autocomplete="off" class="combo" role="combobox" aria-expanded="false" aria-haspopup="listbox">`
  - Fix any of the following:   Element does not have an implicit (wrapped) <label>   Element does not have an explicit <label>   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Elem
- … 7 autre(s) : voir rapport.json

## aria-required-attr — critical — 60 nœud(s), 5 sélecteur(s), 18 écran(s)
Required ARIA attributes must be provided (https://dequeuniversity.com/rules/axe/4.14/aria-required-attr?application=playwright)

Écrans : Fiche : projet — Pièces jointes, Fiche : marché — Pièces jointes, Planning (Gantt chantiers), Planning (charge par service), Planning (pose semaine), Planning (atelier jour), Planning (livraisons), Saisie des pointages, Synthèse des pointages, Fiche : salarié — Pièces jointes, Fiche : matériel — Pièces jointes, Fiche : personne — Pièces jointes, Fiche : individu — Pièces jointes, Fiche : élément de bibliothèque — Pièces jointes, Fiche : affaire — Pièces jointes, CRM : plan, GED, GED : coffre

- `div[data-sep="visu"]` — GED : coffre (dark)
  - `<div class="ged-sep" data-sep="visu" role="separator" aria-orientation="vertical" tabindex="0"></div>`
  - Fix any of the following:   Required ARIA attribute not present: aria-valuenow
- `.ged-sep-h` — GED : coffre (dark)
  - `<div class="ged-sep ged-sep-h" data-sep="dock" role="separator" aria-orientation="horizontal" tabindex="0"></div>`
  - Fix any of the following:   Required ARIA attribute not present: aria-valuenow
- `.separateur-panneau-planning` — Planning (livraisons) (dark)
  - `<div class="separateur-panneau-planning" data-separateur-panneau="" title="Glisser pour élargir le panneau" role="separator" aria-orientation="vertical" tabindex="0"></div>`
  - Fix any of the following:   Required ARIA attribute not present: aria-valuenow
- `.panneau-separateur` — Synthèse des pointages (dark)
  - `<div class="panneau-separateur" data-separateur="" title="Glisser pour élargir le panneau" role="separator" aria-orientation="vertical" tabindex="0"></div>`
  - Fix any of the following:   Required ARIA attribute not present: aria-valuenow
- `div[data-sep="arbre"]` — GED : coffre (dark)
  - `<div class="ged-sep" data-sep="arbre" role="separator" aria-orientation="vertical" tabindex="0"></div>`
  - Fix any of the following:   Required ARIA attribute not present: aria-valuenow

## button-name — critical — 32 nœud(s), 16 sélecteur(s), 2 écran(s)
Buttons must have discernible text (https://dequeuniversity.com/rules/axe/4.14/button-name?application=playwright)

Écrans : Paramètres : annuaire, Atelier

- `tr[data-i="0"] > .bib-actions > button[data-action="enregistrer"]` — Paramètres : annuaire (dark)
  - `<button type="button" data-action="enregistrer"><span class="icone" aria-hidden="true">✓</span></button>`
  - Fix any of the following:   Element does not have inner text that is visible to screen readers   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Element has no title attribute   
- `tr[data-i="1"] > .bib-actions > button[data-action="enregistrer"]` — Paramètres : annuaire (dark)
  - `<button type="button" data-action="enregistrer"><span class="icone" aria-hidden="true">✓</span></button>`
  - Fix any of the following:   Element does not have inner text that is visible to screen readers   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Element has no title attribute   
- `tr[data-i="2"] > .bib-actions > button[data-action="enregistrer"]` — Paramètres : annuaire (dark)
  - `<button type="button" data-action="enregistrer"><span class="icone" aria-hidden="true">✓</span></button>`
  - Fix any of the following:   Element does not have inner text that is visible to screen readers   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Element has no title attribute   
- `tr[data-i="3"] > .bib-actions > button[data-action="enregistrer"]` — Paramètres : annuaire (dark)
  - `<button type="button" data-action="enregistrer"><span class="icone" aria-hidden="true">✓</span></button>`
  - Fix any of the following:   Element does not have inner text that is visible to screen readers   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Element has no title attribute   
- `tr[data-i="4"] > .bib-actions > button[data-action="enregistrer"]` — Paramètres : annuaire (dark)
  - `<button type="button" data-action="enregistrer"><span class="icone" aria-hidden="true">✓</span></button>`
  - Fix any of the following:   Element does not have inner text that is visible to screen readers   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Element has no title attribute   
- `tr[data-i="5"] > .bib-actions > button[data-action="enregistrer"]` — Paramètres : annuaire (dark)
  - `<button type="button" data-action="enregistrer"><span class="icone" aria-hidden="true">✓</span></button>`
  - Fix any of the following:   Element does not have inner text that is visible to screen readers   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Element has no title attribute   
- `tr[data-i="6"] > .bib-actions > button[data-action="enregistrer"]` — Paramètres : annuaire (dark)
  - `<button type="button" data-action="enregistrer"><span class="icone" aria-hidden="true">✓</span></button>`
  - Fix any of the following:   Element does not have inner text that is visible to screen readers   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Element has no title attribute   
- `tr[data-i="7"] > .bib-actions > button[data-action="enregistrer"]` — Paramètres : annuaire (dark)
  - `<button type="button" data-action="enregistrer"><span class="icone" aria-hidden="true">✓</span></button>`
  - Fix any of the following:   Element does not have inner text that is visible to screen readers   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Element has no title attribute   
- … 8 autre(s) : voir rapport.json

## aria-required-children — critical — 12 nœud(s), 2 sélecteur(s), 5 écran(s)
Certain ARIA roles must contain particular children (https://dequeuniversity.com/rules/axe/4.14/aria-required-children?application=playwright)

Écrans : Planning (Gantt chantiers), Planning (charge par service), Planning (pose semaine), Planning (atelier jour), Planning (livraisons)

- `.onglets` — Planning (livraisons) (dark)
  - `<div class="onglets ligne" role="tablist">`
  - Fix any of the following:   Element has children which are not allowed: button
- `.vp-corps` — Planning (pose semaine) (dark)
  - `<div class="vp-corps" tabindex="0" role="listbox" aria-label="Planning : barres des tâches (flèches pour choisir, Entrée pour ouvrir)">`
  - Fix any of the following:   Required ARIA children role not present: group, option

## color-contrast — serious — 5 nœud(s), 2 sélecteur(s), 5 écran(s)
Elements must meet minimum color contrast ratio thresholds (https://dequeuniversity.com/rules/axe/4.14/color-contrast?application=playwright)

Écrans : Document : facture, Document : commande fournisseur, Planning (Gantt chantiers), Document : ordre, Mouvement de stock

- `li[draggable="true"] > .mt` — Mouvement de stock (light)
  - `<span class="mt">0,00</span>`
  - Fix any of the following:   Element has insufficient color contrast of 4.49 (foreground color: #5d6678, background color: #d6e4fa, font size: 10.6pt (14.08px), font weight: normal). Expected contrast ratio of 4.5:1
- `span[data-nb-jalons=""]` — Planning (Gantt chantiers) (dark)
  - `<span class="badge-onglet" data-nb-jalons="" aria-hidden="true">99+</span>`
  - Fix any of the following:   Element has insufficient color contrast of 2.41 (foreground color: #ffffff, background color: #6ea8ff, font size: 7.5pt (10px), font weight: normal). Expected contrast ratio of 4.5:1

## target-size — serious — 58 nœud(s), 29 sélecteur(s), 5 écran(s)
All touch targets must be 24px large, or leave sufficient space (https://dequeuniversity.com/rules/axe/4.14/target-size?application=playwright)

Écrans : Rentabilité, Bibliothèque, Bibliothèque (autre vue), Plan comptable, Ventilation

- `.rattachement-code` — Rentabilité (dark)
  - `<input class="rattachement-code" value="" placeholder="Code" autocomplete="off" title="Code (double-clic ou F4 : choisir dans la liste)">`
  - Fix any of the following:   Target has insufficient size (113px by 23.4px, should be at least 24px by 24px)   Target has insufficient space to its closest neighbors. Safe clickable space has a diameter of 23.4px instead of at least 24px.
- `input[data-cocher="1"]` — Rentabilité (dark)
  - `<input type="checkbox" data-cocher="1" title="Sélectionner">`
  - Fix any of the following:   Target has insufficient size (13px by 13px, should be at least 24px by 24px)   Target has insufficient space to its closest neighbors. Safe clickable space has a diameter of 23px instead of at least 24px.
- `input[data-cocher="11"]` — Rentabilité (dark)
  - `<input type="checkbox" data-cocher="11" title="Sélectionner">`
  - Fix any of the following:   Target has insufficient size (13px by 13px, should be at least 24px by 24px)   Target has insufficient space to its closest neighbors. Safe clickable space has a diameter of 17px instead of at least 24px.
- `button[data-basculer="5"]` — Rentabilité (dark)
  - `<button type="button" class="rentabilite-bascule" data-basculer="5" title="Déplier"><span class="icone" aria-hidden="true">▸</span></button>`
  - Fix any of the following:   Target has insufficient size (19.6px by 17.5px, should be at least 24px by 24px)   Target has insufficient space to its closest neighbors. Safe clickable space has a diameter of 17px instead of at least 24px.
- `input[data-cocher="12"]` — Rentabilité (dark)
  - `<input type="checkbox" data-cocher="12" title="Sélectionner">`
  - Fix any of the following:   Target has insufficient size (13px by 13px, should be at least 24px by 24px)   Target has insufficient space to its closest neighbors. Safe clickable space has a diameter of 22.6px instead of at least 24px.
- `input[data-cocher="13"]` — Rentabilité (dark)
  - `<input type="checkbox" data-cocher="13" title="Sélectionner">`
  - Fix any of the following:   Target has insufficient size (13px by 13px, should be at least 24px by 24px)   Target has insufficient space to its closest neighbors. Safe clickable space has a diameter of 17px instead of at least 24px.
- `button[data-basculer="7"]` — Rentabilité (dark)
  - `<button type="button" class="rentabilite-bascule" data-basculer="7" title="Déplier"><span class="icone" aria-hidden="true">▸</span></button>`
  - Fix any of the following:   Target has insufficient size (19.6px by 17.5px, should be at least 24px by 24px)   Target has insufficient space to its closest neighbors. Safe clickable space has a diameter of 17px instead of at least 24px.
- `input[data-cocher="20"]` — Rentabilité (dark)
  - `<input type="checkbox" data-cocher="20" title="Sélectionner">`
  - Fix any of the following:   Target has insufficient size (13px by 13px, should be at least 24px by 24px)   Target has insufficient space to its closest neighbors. Safe clickable space has a diameter of 17px instead of at least 24px.
- … 21 autre(s) : voir rapport.json

## label-content-name-mismatch — serious — 18 nœud(s), 7 sélecteur(s), 3 écran(s)
Elements must have their visible text as part of their accessible name (https://dequeuniversity.com/rules/axe/4.14/label-content-name-mismatch?application=playwright)

Écrans : Planning (Gantt chantiers), Planning (charge par service), Planning (atelier jour)

- `#vp1-chantier_1-1` — Planning (Gantt chantiers) (dark)
  - `<div class="vp-barre " data-cle="1" data-ligne="0" id="vp1-chantier_1-1" role="option" aria-selected="false" aria-label="CH-2026-001 Maison M..." style="left:325.63636363636...">`
  - Fix any of the following:   Text inside the element is not included in the accessible name
- `button[data-onglet="alertes"]` — Planning (atelier jour) (dark)
  - `<button type="button" data-onglet="alertes" class="onglet-icone" title="Alertes : 1 alerte à examiner" aria-label="Alertes (1)" role="tab" aria-selected="false" tabindex="-1" aria-controls="panneau-1"`
  - Fix any of the following:   Text inside the element is not included in the accessible name
- `button[data-onglet="jalons"]` — Planning (Gantt chantiers) (dark)
  - `<button type="button" data-onglet="jalons" class="onglet-icone" title="Jalons : 121 jalons sur la période" aria-label="Jalons (99+)" role="tab" aria-selected="false" tabindex="-1" aria-controls="panne`
  - Fix any of the following:   Text inside the element is not included in the accessible name
- `#vp1-srv_6-2` — Planning (charge par service) (dark)
  - `<div class="vp-barre  etat-termi..." data-cle="2" data-ligne="6" id="vp1-srv_6-2" role="option" aria-selected="false" aria-label="INT-ATELIER Atelier ..." style="left:144px;width:48p...">`
  - Fix any of the following:   Text inside the element is not included in the accessible name
- `#vp1-srv_6-1` — Planning (charge par service) (dark)
  - `<div class="vp-barre " data-cle="1" data-ligne="6" id="vp1-srv_6-1" role="option" aria-selected="false" aria-label="CH-2026-001 Maison M..." style="left:148.36363636363...">`
  - Fix any of the following:   Text inside the element is not included in the accessible name
- `#vp1-SALARIE_9-2_SALARIE_9` — Planning (atelier jour) (dark)
  - `<div class="vp-barre  etat-termi..." data-cle="2/SALARIE:9" data-ligne="2" id="vp1-SALARIE_9-2_SALA..." role="option" aria-selected="false" aria-label="INT-ATELIER Atelier ..." style="left:144px;width`
  - Fix any of the following:   Text inside the element is not included in the accessible name
- `#vp1-SALARIE_9-1_SALARIE_9` — Planning (atelier jour) (dark)
  - `<div class="vp-barre " data-cle="1/SALARIE:9" data-ligne="2" id="vp1-SALARIE_9-1_SALA..." role="option" aria-selected="false" aria-label="CH-2026-001 Maison M..." style="left:148.36363636363...">`
  - Fix any of the following:   Text inside the element is not included in the accessible name
