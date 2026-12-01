# Audit axe de l'application — 2026-11-30

Écrans : 80 passages (clair + sombre).

## button-name — critical — 2 nœud(s), 1 sélecteur(s), 1 écran(s)
Buttons must have discernible text (https://dequeuniversity.com/rules/axe/4.14/button-name?application=playwright)

Écrans : Atelier

- `button[type="submit"]` — Atelier (dark)
  - `<button type="submit"><span class="icone" aria-hidden="true">🔍</span></button>`
  - Fix any of the following:   Element does not have inner text that is visible to screen readers   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Element has no title attribute   

## label — critical — 14 nœud(s), 5 sélecteur(s), 7 écran(s)
Form elements must have labels (https://dequeuniversity.com/rules/axe/4.14/label?application=playwright)

Écrans : Stock, Magasin, Approvisionnement, Lot de stock, CRM : nouvelle note, CRM : demandes, CRM : demande

- `span[data-lieu=""] > .combo[role="combobox"][aria-haspopup="listbox"]` — Stock (dark)
  - `<input type="text" autocomplete="off" class="combo" role="combobox" aria-expanded="false" aria-haspopup="listbox">`
  - Fix any of the following:   Element does not have an implicit (wrapped) <label>   Element does not have an explicit <label>   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Elem
- `span[data-lieu=""] > .combo[type="text"][autocomplete="off"]` — Magasin (dark)
  - `<input type="text" autocomplete="off" class="combo" role="combobox" aria-expanded="false" aria-haspopup="listbox">`
  - Fix any of the following:   Element does not have an implicit (wrapped) <label>   Element does not have an explicit <label>   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Elem
- `.combo` — CRM : demande (dark)
  - `<input type="text" autocomplete="off" class="combo" role="combobox" aria-expanded="false" aria-haspopup="listbox">`
  - Fix any of the following:   Element does not have an implicit (wrapped) <label>   Element does not have an explicit <label>   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Elem
- `input[type="file"]` — Lot de stock (dark)
  - `<input type="file" data-fichier="">`
  - Fix any of the following:   Element does not have an implicit (wrapped) <label>   Element does not have an explicit <label>   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Elem
- `.crm-ajout-lien > .combo[role="combobox"][aria-haspopup="listbox"]` — CRM : nouvelle note (dark)
  - `<input type="text" autocomplete="off" class="combo" role="combobox" aria-expanded="false" aria-haspopup="listbox">`
  - Fix any of the following:   Element does not have an implicit (wrapped) <label>   Element does not have an explicit <label>   aria-label attribute does not exist or is empty   aria-labelledby attribute does not exist, references elements that do not exist or references elements that are empty   Elem

## aria-required-attr — critical — 16 nœud(s), 3 sélecteur(s), 3 écran(s)
Required ARIA attributes must be provided (https://dequeuniversity.com/rules/axe/4.14/aria-required-attr?application=playwright)

Écrans : CRM : plan, GED, GED : coffre

- `div[data-sep="visu"]` — GED : coffre (dark)
  - `<div class="ged-sep" data-sep="visu" role="separator" aria-orientation="vertical" tabindex="0"></div>`
  - Fix any of the following:   Required ARIA attribute not present: aria-valuenow
- `.ged-sep-h` — GED : coffre (dark)
  - `<div class="ged-sep ged-sep-h" data-sep="dock" role="separator" aria-orientation="horizontal" tabindex="0"></div>`
  - Fix any of the following:   Required ARIA attribute not present: aria-valuenow
- `div[data-sep="arbre"]` — GED : coffre (dark)
  - `<div class="ged-sep" data-sep="arbre" role="separator" aria-orientation="vertical" tabindex="0"></div>`
  - Fix any of the following:   Required ARIA attribute not present: aria-valuenow

## color-contrast — serious — 2 nœud(s), 1 sélecteur(s), 2 écran(s)
Elements must meet minimum color contrast ratio thresholds (https://dequeuniversity.com/rules/axe/4.14/color-contrast?application=playwright)

Écrans : Document : ordre, Mouvement de stock

- `li[draggable="true"] > .mt` — Mouvement de stock (light)
  - `<span class="mt">0,00</span>`
  - Fix any of the following:   Element has insufficient color contrast of 4.49 (foreground color: #5d6678, background color: #d6e4fa, font size: 10.6pt (14.08px), font weight: normal). Expected contrast ratio of 4.5:1
