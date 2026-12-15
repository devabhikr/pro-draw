import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  // Relative paths so the build works from any folder (GitHub Pages serves it at /pro-draw/).
  base: './',
  plugins: [react()],
  // Two pages: the drawing editor and the quiz video maker.
  build: { rollupOptions: { input: { main: fileURLToPath(new URL('./index.html', import.meta.url)), quiz: fileURLToPath(new URL('./quiz.html', import.meta.url)) } } },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
} as never);
