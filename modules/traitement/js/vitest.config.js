import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// Dictionnaire du socle et du module posé avant chaque fichier de test (module Personnalisation).
// Alias : les tests lisent le socle de ce dépôt même quand `node_modules/@logibtp` pointe ailleurs (worktree).
const socle = (f) => fileURLToPath(new URL(`../../../socle/js/${f}`, import.meta.url));
export default defineConfig({
  resolve: {
    alias: [
      { find: /^@logibtp\/socle\/ui$/, replacement: socle('src/ui/index.js') },
      { find: /^@logibtp\/socle\/dictionnaire$/, replacement: socle('src/dictionnaire/index.js') },
      { find: /^@logibtp\/socle\/diffusion$/, replacement: socle('src/diffusion.js') },
      { find: /^@logibtp\/socle$/, replacement: socle('src/calcul/index.js') },
    ],
  },
  test: { setupFiles: ['./test/preparation.js'] },
});
