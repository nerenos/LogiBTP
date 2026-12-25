// Imports de fichiers JSON sans attribut (`import x from './x.json'`), admis par Vite mais refusés par Node : préchargé
// par les scripts qui lisent les sources du client (`node --import ./scripts/modules-json.mjs …`).
import { registerHooks } from 'node:module';

registerHooks({
  load(url, contexte, suivant) {
    if (!url.endsWith('.json')) return suivant(url, contexte);
    return suivant(url, { ...contexte, importAttributes: { ...contexte.importAttributes, type: 'json' } });
  },
});
