import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    chunkSizeWarningLimit: 1500,
    // also run on older iPhones (Safari 15 is the first with WebGL 2, which Three.js needs)
    target: ['es2020', 'safari15'],
  },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
