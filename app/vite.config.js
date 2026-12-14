import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { resolve } from 'node:path'

export default defineConfig({
  base: './',
  plugins: [react()],
  build: { rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), marca: resolve(import.meta.dirname, 'marca.html') } } },
  server: { fs: { allow: ['..'] } },
  test: { environment: 'jsdom', include: ['tests-ui/**/*.test.{js,jsx}'], setupFiles: ['tests-ui/preparar.js'], testTimeout: 120000, hookTimeout: 240000, fileParallelism: false },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
})
