// Entête d'une copie (T1223c, Q16) : « Copie de <numéro> », lien vers la pièce d'origine (ent_copie_de_id).
import { texte } from '@logibtp/socle/dictionnaire';
import { echapper } from '@logibtp/socle/ui';

export function copieDeHtml(id, numero) {
  if (!id) return '';
  const libelle = numero ? texte('document_btp.page.copie_de.numero', { numero }) : texte('document_btp.page.copie_de.sans_numero');
  return `<button type="button" class="lien" data-copie-de="${echapper(String(id))}">${echapper(libelle)}</button>`;
}

/**
 * Zone de l'entête de la page document : numéro de l'origine lu une fois par pièce (page.copieCle) ; origine illisible
 * (droit, suppression) : lien sans numéro. Masquée hors d'une copie.
 */
export async function rendreCopieDe(page, { zone, lire, ouvrir }) {
  if (!zone) return;
  const id = page.editeur?.saisie.document.ent_copie_de_id ?? null;
  if (!id) {
    zone.hidden = true;
    zone.replaceChildren();
    page.copieCle = null;
    return;
  }
  if (page.copieCle === id) return;
  page.copieCle = id;
  const origine = await lire(id).catch(() => null);
  if (page.copieCle !== id) return;
  zone.innerHTML = copieDeHtml(id, origine?.document?.ent_numero ?? origine?.ent_numero);
  zone.hidden = false;
  zone.querySelector('[data-copie-de]')?.addEventListener('click', (e) => ouvrir(id, e));
}
