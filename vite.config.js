import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// COOP/COEP bật cross-origin isolation -> cho phép SharedArrayBuffer,
// để các worker dùng chung 1 RandomX cache (256MB) thay vì mỗi worker 1 bản.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

export default defineConfig({
  plugins: [react()],
  server: { headers: isolation },
  preview: { headers: isolation },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['randomx.js'] },
})
