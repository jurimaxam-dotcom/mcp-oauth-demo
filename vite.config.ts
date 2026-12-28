import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The host shows the panel in a sandbox without network access, so everything goes into one HTML file.
export default defineConfig({
  root: 'panel',
  plugins: [viteSingleFile()],
  build: { outDir: '../dist/panel', emptyOutDir: true },
});
