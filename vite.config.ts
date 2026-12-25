import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// "preview" mode builds one self-contained page that runs the real API in the
// browser with sample data, so the app can be tried without a server.
export default defineConfig(({ mode }) => ({
  root: 'web',
  plugins: [react(), ...(mode === 'preview' ? [viteSingleFile()] : [])],
  build: { outDir: mode === 'preview' ? '../dist-preview' : '../dist', emptyOutDir: true },
  server: { host: true, proxy: { '/api': 'http://localhost:3000' } },
}))
