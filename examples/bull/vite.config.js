import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// The leg solver is shared with the engine two directories above the example.
const local = relative => fileURLToPath(new URL(relative, import.meta.url));
export default defineConfig({
  resolve: { dedupe: ['three'] },
  server: { fs: { allow: [local('./'), local('../../src/retarget/plant_chain.js')] } }
});
