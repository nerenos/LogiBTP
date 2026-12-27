import { texte, texteHtml, pluriel, icone, iconeHtml } from '@logibtp/socle/dictionnaire';
import { urlDocument } from '../codes.js';
import { PageBase } from '@logibtp/navigation';
import { echapper, formatDate, formatNombre, ouvrirDialogue, activerDates } from '@logibtp/socle/ui';
import { D, Dz } from '@logibtp/socle';
import { api } from '../api.js';
import { transformerDocument } from '../documents/transformation.js';

// Comparatif des offres d'un lot de consultation (Sous-traitance, lot 5 ; aussi pour les demandes de prix d'achat) :
// une rangée par ligne de prix rapprochée (code, sinon libellé), une colonne par offre (PU, montant), offre la moins
// chère de chaque ligne en évidence, totaux et écart au moins-disant. ✓ Retenir (lot 9, A24d) : l'offre choisie est
// transformée (fenêtre de transformation commune : commande), les autres offres en cours du lot passent « Non retenue ».

const f = (v) => formatNombre(v, 2);

export class PageComparatifConsultation extends PageBase {
  icone = icone('sous_traitance_btp_comparatif');

  async ouvrir() {
    const id = Number(new URLSearchParams(location.search).get('id'));
    this.titre = texte('sous_traitance_btp.routes.comparatif');
    this.conteneur.innerHTML = `<div class="page-parametres"><div class="entete-page"><h1 class="page-titre">${iconeHtml('sous_traitance_btp_comparatif')} ${texteHtml('sous_traitance_btp.routes.comparatif')}</h1></div><div data-corps><p class="aide">${texteHtml('sous_traitance_btp.paiements.chargement')}</p></div></div>`;
    const corps = this.conteneur.querySelector('[data-corps]');
    if (!id) { corps.innerHTML = `<p class="aide">${texteHtml('sous_traitance_btp.comparatif.sans_lot')}</p>`; return; }
    let c;
    try { c = await api.comparatifConsultation(id); } catch (e) { corps.innerHTML = `<p class="erreur">${echapper(e.message)}</p>`; return; }
    this.titre = texte('sous_traitance_btp.comparatif.titre', { code: c.code });
    const docs = c.documents;
    // Moins-disant de chaque ligne : plus petit montant non nul parmi les offres qui la portent.
    const meilleure = (l) => {
      const m = docs.map((d) => l.offres[d.id]).filter((o) => o && !Dz(o.montant).isZero());
      return m.length < 2 ? null : m.reduce((a, b) => (Dz(b.montant).lt(Dz(a.montant)) ? b : a));
    };
    const totaux = docs.map((d) => c.lignes.reduce((t, l) => t.plus(Dz(l.offres[d.id]?.montant)), D(0)));
    const min = totaux.filter((t) => !t.isZero()).reduce((a, b) => (b.lt(a) ? b : a), totaux.find((t) => !t.isZero()) ?? D(0));
    corps.innerHTML = `<p class="aide">${texteHtml('sous_traitance_btp.comparatif.aide', { code: c.code, offres: pluriel('sous_traitance_btp.comparatif.offres', docs.length), lignes: pluriel('sous_traitance_btp.comparatif.lignes', c.lignes.length) })}</p>
      <div class="tableau-defilant"><table class="tableau-compact"><thead><tr><th>${texteHtml('commun.code')}</th><th>${texteHtml('commun.libelle')}</th>
        ${docs.map((d) => `<th colspan="2" class="nombre"><a href="${urlDocument(d.id)}" title="${texteHtml('sous_traitance_btp.comparatif.ouvrir')}">${echapper(d.numero ?? `#${d.id}`)}</a><br>
          <small>${d.tiers ? echapper(d.tiers) : texteHtml('sous_traitance_btp.comparatif.sans_fournisseur')} · ${echapper(d.statut)}${d.livraison ? ` · ${texteHtml('sous_traitance_btp.comparatif.livraison', { date: formatDate(d.livraison) })}` : d.delai === null || d.delai === undefined ? '' : ` · ${texteHtml('sous_traitance_btp.comparatif.delai', { jours: d.delai })}`}</small>
          ${!d.terminal ? `<br><button type="button" data-retenir="${d.id}" title="${texteHtml(`sous_traitance_btp.comparatif.${d.valide ? 'retenir_titre' : 'retenir_brouillon'}`)}">${iconeHtml('sous_traitance_btp_retenir')} ${texteHtml('sous_traitance_btp.comparatif.retenir')}</button>` : ''}</th>`).join('')}</tr>
        <tr><th></th><th></th>${docs.map(() => `<th class="nombre">${texteHtml('sous_traitance_btp.comparatif.qte_pu')}</th><th class="nombre">${texteHtml('sous_traitance_btp.paiements.montant')}</th>`).join('')}</tr></thead><tbody>
      ${c.lignes.map((l) => {
        const best = meilleure(l);
        return `<tr><td>${echapper(l.code ?? '')}</td><td>${echapper(l.libelle)}</td>${docs.map((d) => {
          const o = l.offres[d.id];
          if (!o) return '<td class="aide">—</td><td></td>';
          const gras = best === o ? ' style="font-weight:600"' : '';
          return `<td class="nombre"${gras}>${f(o.qte)}${o.unite ? ` ${echapper(o.unite)}` : ''} × ${f(o.pu)}</td><td class="nombre"${gras}>${f(o.montant)}</td>`;
        }).join('')}</tr>`;
      }).join('')}</tbody>
      <tfoot><tr><th colspan="2">${texteHtml('sous_traitance_btp.comparatif.total_lignes')}</th>${totaux.map((t) => `<th></th><th class="nombre"${t.equals(min) && !t.isZero() ? ' style="font-weight:700"' : ''}>${f(t.toString())}</th>`).join('')}</tr>
        <tr><th colspan="2">${texteHtml('sous_traitance_btp.comparatif.ecart')}</th>${totaux.map((t) => `<th></th><th class="nombre">${t.isZero() || min.isZero() ? '' : `${f(t.minus(min).toString())}${t.equals(min) ? '' : ` (+${formatNombre(t.minus(min).div(min).times(100).toDecimalPlaces(1).toString(), 1)} %)`}`}</th>`).join('')}</tr>
        <tr><th colspan="2">${texteHtml('sous_traitance_btp.comparatif.total_document')}</th>${docs.map((d) => `<th></th><th class="nombre">${f(d.total_ht)}</th>`).join('')}</tr></tfoot></table></div>`;
    corps.querySelectorAll('[data-retenir]').forEach((bouton) => bouton.addEventListener('click', () => this.retenir(docs.find((d) => d.id === Number(bouton.dataset.retenir)), docs)));
  }

  /**
   * Offre retenue (B1226B-M22, Q9) : motif du choix et livraison promise, puis transformation (commande). Le serveur valide
   * l'offre encore en brouillon, crée la commande à valider et passe les autres offres « Non retenue », tout ou rien.
   * Saisie gardée après un refus ou un abandon : la fenêtre se rouvre avec elle.
   */
  async retenir(offre, docs) {
    const autres = docs.filter((d) => d.id !== offre.id && !d.terminal).length;
    this.saisies ??= new Map();
    const saisie = await demanderRetenue(offre, autres, this.saisies.get(offre.id));
    if (!saisie) return;
    this.saisies.set(offre.id, saisie);
    try {
      const cree = await transformerDocument({
        entId: offre.id, typeCode: offre.type_code, numero: offre.numero, message: (m, n) => this.app.message(m, n),
        executer: (transformation) => api.retenirConsultation(offre.id, demandeRetenue(offre, saisie, transformation)),
      });
      if (!cree) return;
      this.saisies.delete(offre.id);
      this.app.message(texte('sous_traitance_btp.comparatif.cree', { document: `${cree.libelle} ${cree.ent_numero ?? ''}`, non_retenues: pluriel('sous_traitance_btp.comparatif.non_retenues', cree.non_retenues) }), 'succes');
      this.app.publier?.('enregistre', { ids: docs.map((d) => d.id) });
      this.app.naviguer(urlDocument(cree.ent_id), { nouvelleFenetre: true });
      await this.ouvrir();
    } catch (e) { this.app.erreur(e); }
  }
}

/** Corps envoyé au serveur ; livraison : seulement si elle change, les lignes de l'offre gardent sinon chacune la leur. */
export const demandeRetenue = (offre, saisie, transformation) => ({
  transformation, motif: saisie.motif || null, livraison: saisie.livraison && saisie.livraison !== (offre.livraison ?? '') ? saisie.livraison : null,
});

/** Fenêtre « Retenir » : { motif, livraison }, ou null si l'utilisateur abandonne. */
function demanderRetenue(offre, autres, saisie = null) {
  const cle = 'sous_traitance_btp.comparatif';
  return ouvrirDialogue({
    titre: `${icone('sous_traitance_btp_retenir')} ${texte(`${cle}.retenue`)}`, focus: '[data-motif]',
    html: `<p class="dialogue-message">${texteHtml(`${cle}.confirmer`, { numero: offre.numero ?? '', tiers: offre.tiers ?? texte(`${cle}.sans_fournisseur_court`), autres: autres ? pluriel(`${cle}.autres`, autres) : '' })}</p>
      ${offre.valide ? '' : `<p class="aide">${texteHtml(`${cle}.retenir_brouillon`)}</p>`}
      <div class="grille-champs"><label class="large">${texteHtml(`${cle}.motif`)} <input data-motif maxlength="300" value="${echapper(saisie?.motif ?? '')}"></label>
      <label>${texteHtml(`${cle}.livraison_promise`)} <input type="date" data-livraison value="${echapper(saisie?.livraison ?? offre.livraison ?? '')}"></label></div>`,
    boutons: [{ libelle: texte('commun.annuler'), valeur: null }, {
      libelle: texte(`${cle}.retenir`), principal: true,
      valeur: (d) => ({ motif: d.querySelector('[data-motif]').value.trim(), livraison: d.querySelector('[data-livraison]').value }),
    }],
    construire: (d) => activerDates(d),
  });
}
