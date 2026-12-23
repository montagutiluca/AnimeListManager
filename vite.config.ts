import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true, cssTarget: ['chrome130', 'edge130', 'firefox130', 'safari18'] },
  server: { host: '127.0.0.1', proxy: { '/api': 'http://127.0.0.1:4777' } },
})
