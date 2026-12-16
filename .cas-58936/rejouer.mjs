// Rejoue le cas 58936 : JS depuis l'entrée, JS depuis le résultat client, comparés aux résultats enregistrés.
import fs from 'node:fs';
import { calculerDocument } from '../client/src/calcul/index.js';

const cas = JSON.parse(fs.readFileSync(new URL('./cas.json', import.meta.url), 'utf8'))[0];
const E = cas.cas_document_entree, RC = cas.cas_resultat_client, RS = cas.cas_resultat_serveur;
const clone = (o) => JSON.parse(JSON.stringify(o));

const a = calculerDocument(clone(E));
const entreeB = { ...clone(E), document: clone(RC.document), lignes: clone(RC.lignes), metres: clone(RC.metres),
  variables: clone(RC.variables), ventilations: clone(RC.ventilations), ventilations_lignes: clone(RC.ventilations_lignes) };
const b = calculerDocument(entreeB);
const c = calculerDocument(clone({ ...entreeB, lignes: b.lignes, metres: b.metres, document: b.document }));
fs.writeFileSync(new URL('./js_depuis_client.json', import.meta.url), JSON.stringify(b));

const CIBLES = (process.argv[2] ?? '1571720,1571723,1571742,1571749,1571790').split(',').map(Number);
const CH = ['lig_tyl_id','lig_parent_id','lig_qte','lig_qte_base','lig_qte_vendue','lig_qte_totale','lig_qte_type','lig_qte_source','lig_mtr_id',
  'lig_precision_qte','lig_precision_pv','lig_pa','lig_pr','lig_pv','lig_pv_fixe','lig_pv_affiche_fixe','lig_coef_fg','lig_coef_benef',
  'lig_is_ecart_arrondi','lig_type_prix','lig_montant_pa','lig_montant_pr','lig_montant_pv','lig_proprietes'];
const cle = (l) => (l.lig_is_ecart_arrondi ? `ecart:${l.lig_parent_id}` : String(l.lig_id));
const idx = (ls) => new Map(ls.map((l) => [cle(l), l]));
const sources = { entree: idx(E.lignes), jsEntree: idx(a.lignes), jsClient: idx(b.lignes), jsClient2: idx(c.lignes), client: idx(RC.lignes), serveur: idx(RS.lignes) };
const v = (x) => (x === undefined ? '∅' : x === null ? 'null' : typeof x === 'object' ? JSON.stringify(x) : String(x));

const toutes = RC.lignes;
const montrer = new Set();
for (const id of CIBLES) {
  const l = toutes.find((x) => x.lig_id === id); if (!l) continue;
  montrer.add(cle(l));
  const p = l.lig_parent_id;
  if (p) { montrer.add(String(p)); toutes.filter((x) => x.lig_parent_id === p).forEach((x) => montrer.add(cle(x))); }
  toutes.filter((x) => x.lig_parent_id === id).forEach((x) => montrer.add(cle(x)));
}
for (const k of montrer) {
  console.log(`\n=== ${k} ${CIBLES.includes(Number(k)) ? '(CIBLE)' : ''}`);
  console.log(['champ', ...Object.keys(sources)].join('\t'));
  for (const ch of CH) {
    const vals = Object.values(sources).map((s) => v(s.get(k)?.[ch]));
    const d = new Set(vals.slice(1).filter((x) => x !== '∅')).size > 1 ? '  <<' : '';
    console.log([ch, ...vals].join('\t') + d);
  }
}
