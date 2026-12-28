/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base: './' — сайт работает и локально, и на GitHub Pages в подпапке /carnet/.
export default defineConfig({
  base: './',
  plugins: [react()],
  test: {
    environment: 'node',
    testTimeout: 30000,
    // Адреса-заглушки: настоящие сервисы в тестах не вызываются
    env: { VITE_SERVER_URL: 'http://server.test', VITE_SUPABASE_URL: 'http://db.test', VITE_SUPABASE_ANON_KEY: 'test' },
    coverage: {
      provider: 'v8',
      reporter: ['text'],
      all: true,
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**'],
      thresholds: { lines: 90, statements: 90 }, // меньше 90 % — проверка не пройдена
    },
  },
});
