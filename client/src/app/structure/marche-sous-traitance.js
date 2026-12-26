import { texte, texteHtml } from '@logibtp/socle/dictionnaire';
import { aujourdhui } from '@logibtp/socle';
import { echapper, formatNombre, creerCombo, alerter, ouvrirModale } from '@logibtp/socle/ui';
import { TYPE_FICHE } from '../codes.js';

// Validation d'une commande de sous-traitance (ANALYSE-MODULE-SOUS-TRAITANCE.md ST2, ST4, ST5, ST14) : le marché de
// sous-traitance est obligatoire. Avant la validation, l'utilisateur rattache la commande comme avenant d'un marché de
// ce sous-traitant sur le chantier (un marché par axe de facturation) ou crée un nouveau marché : marché de vente lié
// (facultatif), nature reprise du marché de vente (publique ou privée), garantie selon la nature, montant agréé.

const ouverts = (liste) => liste.filter((x) => !['SOLDE', 'RESILIE'].includes(x.statut));
const garantie = (valeur, cle = valeur) => ({ valeur, libelle: texte(`sous_traitance_btp.garanties.${cle}`) });
const GARANTIES = {
  U: [garantie('PAIEMENT_DIRECT'), garantie('AUCUNE', 'AUCUNE_SEUIL')],
  P: [garantie('CAUTION'), garantie('DELEGATION'), garantie('AUCUNE')],
};

/**
 * Ouvre le dialogue ; résout { ent_marche_id, cree } ou null (abandon). refs : référentiels de la structure ; doc :
 * entête de la commande (sous-traitant et chantier obligatoires) ; creerMarche(valeurs) → { id } ;
 * codePrevisionnel(type, valeurs) → code prévisionnel (texte indicatif ; code vide = calculé par le chrono).
 */
export async function proposerMarcheSousTraitance({ refs, doc, totalHt, nomTiers = '', retenue = 0, creerMarche, codePrevisionnel = async () => '' }) {
  // Une seule source (B1226A-M37, Q4) : le marché reprend la retenue et le paiement direct de la commande ; la facture
  // ne prendra que ceux du marché.
  const paiementDirect = (doc.ent_intervenants ?? []).some((i) => Number(i.per_id) === Number(doc.ent_tiers_id) && i.paiement_direct);
  const chantier = (refs.chantiers ?? []).find((c) => c.id === doc.ent_chantier_id);
  if (!chantier || !doc.ent_tiers_id) {
    await alerter(texte('sous_traitance_btp.marche.incomplete'));
    return Promise.resolve(null);
  }
  const marches = refs.marches ?? [];
  const axes = ouverts(marches).filter((m) => m.sens === 'ST' && m.cha_id === chantier.id && m.tiers_id === doc.ent_tiers_id);
  const ventes = ouverts(marches).filter((m) => (m.sens ?? 'V') === 'V' && m.cha_id === chantier.id);
  const comboAxe = axes.length ? creerCombo({ vide: false, valeur: axes[0].id, options: axes.map((m) => ({ valeur: m.id, libelle: `${m.code} – ${m.libelle}`, detail: formatNombre(Number(m.montant_ht ?? 0), 2) })) }) : null;
  // Marché de vente repris de la commande client sous-traitée, sinon le seul du chantier.
  const venteDoc = ventes.find((m) => m.id === doc.ent_marche_id);
  const comboVente = creerCombo({ valeur: venteDoc?.id ?? (ventes.length === 1 ? ventes[0].id : ''), options: ventes.map((m) => ({ valeur: m.id, libelle: `${m.code} – ${m.libelle}` })) });
  const nature = () => ventes.find((m) => m.id === Number(comboVente.valeurCombo))?.nature ?? 'P';
  let comboGarantie;

  const dlg = document.createElement('dialog');
  dlg.className = 'dialogue-structure';
  dlg.innerHTML = `<form method="dialog">
    <h3>${texteHtml('sous_traitance_btp.marche.titre', { numero: doc.ent_numero ?? '' })}</h3>
    <p class="aide">${texteHtml('sous_traitance_btp.marche.aide', { tiers: nomTiers, chantier: `${chantier.code} – ${chantier.libelle}` })}${totalHt !== null ? ` ${texteHtml('sous_traitance_btp.marche.montant', { montant: formatNombre(Number(totalHt), 2) })}` : ''}</p>
    <fieldset><legend>${texteHtml('sous_traitance_btp.marche.marche')}</legend>
      <label><input type="radio" name="choix" value="avenant" ${axes.length ? 'checked' : 'disabled'}> ${texteHtml('sous_traitance_btp.marche.avenant')} ${axes.length ? '<span data-axe></span>' : texteHtml('sous_traitance_btp.marche.aucun')}</label>
      <label><input type="radio" name="choix" value="creer" ${axes.length ? '' : 'checked'}> ${texteHtml('sous_traitance_btp.marche.nouveau')}</label>
      <div data-creer class="grille-champs">
        <label>${texteHtml('commun.code')} <input data-code class="code-previsionnel" title="${texteHtml('sous_traitance_btp.marche.code_titre')}"></label>
        <label class="large">${texteHtml('commun.libelle')} <input data-libelle required value="${echapper(doc.ent_objet ?? '')}"></label>
        <label class="large">${texteHtml('sous_traitance_btp.marche.vente')} <span data-vente></span></label>
        <label>${texteHtml('sous_traitance_btp.marche.nature')} <input data-nature readonly></label>
        <label>${texteHtml('sous_traitance_btp.marche.garantie')} <span data-garantie></span></label>
        <label>${texteHtml('sous_traitance_btp.marche.agree')} <input data-agree inputmode="decimal" size="12"></label>
        <label>${texteHtml('sous_traitance_btp.marche.retenue')} <input data-retenue inputmode="decimal" size="6" value="${echapper(formatNombre(retenue ?? 0, 2))}"></label>
        <label><input type="checkbox" data-auto checked> ${texteHtml('sous_traitance_btp.marche.autoliquidation')}</label>
      </div>
    </fieldset>
    <p class="connexion-erreur" data-erreur hidden></p>
    <p class="ligne"><button value="ok" class="principal">${texteHtml('sous_traitance_btp.marche.valider')}</button> <button value="annuler" formnovalidate>${texteHtml('commun.annuler')}</button></p>
  </form>`;
  const $ = (s) => dlg.querySelector(s);
  codePrevisionnel(TYPE_FICHE.MARCHE, { cha_id: chantier.id, sens: 'ST' }).then((c) => { if (c) $('[data-code]').placeholder = c; });
  if (comboAxe) $('[data-axe]').append(comboAxe);
  $('[data-vente]').append(comboVente);
  const majNature = () => {
    const n = nature();
    $('[data-nature]').value = n === 'U' ? texte('sous_traitance_btp.marche.public') : texte('sous_traitance_btp.marche.prive');
    // Paiement direct demandé sur la commande : paiement direct (public) ou délégation de paiement (privé).
    const defaut = paiementDirect ? (n === 'U' ? 'PAIEMENT_DIRECT' : 'DELEGATION') : GARANTIES[n][0].valeur;
    const g = creerCombo({ vide: false, valeur: defaut, options: GARANTIES[n] });
    if (comboGarantie) comboGarantie.replaceWith(g); else $('[data-garantie]').append(g);
    comboGarantie = g;
  };
  comboVente.addEventListener('change', majNature);
  majNature();
  const majChoix = () => { $('[data-creer]').hidden = dlg.querySelector('input[name="choix"]:checked')?.value !== 'creer'; };
  dlg.querySelectorAll('input[name="choix"]').forEach((r) => r.addEventListener('change', majChoix));
  majChoix();
  document.body.append(dlg);
  return new Promise((resoudre) => {
    dlg.querySelector('form').addEventListener('submit', async (e) => {
      if (e.submitter?.value !== 'ok') return;
      e.preventDefault();
      const choix = dlg.querySelector('input[name="choix"]:checked')?.value;
      try {
        if (choix === 'avenant') { dlg.close(); resoudre({ ent_marche_id: Number(comboAxe.valeurCombo), cree: false }); return; }
        const agree = $('[data-agree]').value.trim();
        const taux = $('[data-retenue]').value.trim();
        const m = await creerMarche({
          sens: 'ST', code: $('[data-code]').value.trim() || null, libelle: $('[data-libelle]').value.trim(), cha_id: chantier.id, tiers_id: doc.ent_tiers_id,
          marche_vente_id: comboVente.valeurCombo ? Number(comboVente.valeurCombo) : null, nature: nature(), garantie: comboGarantie.valeurCombo,
          montant_agree: agree ? Number(agree.replace(/\s/g, '').replace(',', '.')) : null, autoliquidation: $('[data-auto]').checked,
          retenue_pct: taux ? Number(taux.replace(/\s/g, '').replace(',', '.')) : 0,
          date: aujourdhui(), statut: 'EN_COURS', depassement_autorise: false,
        });
        dlg.close();
        resoudre({ ent_marche_id: Number(m.id), cree: true });
      } catch (x) { $('[data-erreur]').textContent = x.message; $('[data-erreur]').hidden = false; }
    });
    dlg.addEventListener('close', () => { dlg.remove(); resoudre(null); });
    ouvrirModale(dlg, () => dlg.close());
  });
}
