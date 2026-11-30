/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base: './' — сайт работает и локально, и на GitHub Pages в подпапке /carnet/.
export default defineConfig({
  base: './',
  plugins: [react()],
  test: { environment: 'node' },
});
