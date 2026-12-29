import { defineConfig } from 'vite';

// Build the one same-origin private editor entry; no public Gutenberg assets
// or externally fetched fonts. Laravel's @vite reads the Vite manifest.
export default defineConfig({
  base: '/build/',
  publicDir: false,
  build: {
    outDir: 'public/build',
    manifest: 'manifest.json',
    emptyOutDir: true,
    rolldownOptions: { input: 'resources/js/kern/main.tsx' },
  },
});
