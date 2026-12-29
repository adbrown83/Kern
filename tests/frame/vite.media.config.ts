// Isolated media picker browser fixture, not an application entry point.
import {defineConfig} from 'vite';
export default defineConfig({
  base:'/build/media-picker-test/',publicDir:false,
  build:{outDir:'public/build/media-picker-test',manifest:'manifest.json',emptyOutDir:true,rolldownOptions:{input:'tests/frame/media-picker-harness.tsx'}},
});
