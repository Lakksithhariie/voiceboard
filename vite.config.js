import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { brotliCompressSync, constants } from 'node:zlib'

// Excalidraw loads its fonts at runtime. Serve them ourselves, not from a CDN.
const fonts = { name: 'excalidraw-fonts', closeBundle: () => cpSync('node_modules/@excalidraw/excalidraw/dist/prod/fonts', 'dist/fonts', { recursive: true }) }

// Compressed copies next to the big files, so nothing is compressed per request.
const squeeze = { name: 'squeeze', closeBundle: { order: 'post', sequential: true, handler() {
  for (const f of readdirSync('dist', { recursive: true })) if (/\.(js|css|wasm|onnx|html)$/.test(f)) { const raw = readFileSync(`dist/${f}`); if (raw.length > 1400) writeFileSync(`dist/${f}.br`, brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } })) }
} } }

export default defineConfig({
  plugins: [react(), fonts, squeeze],
  // The PDF reader's worker ends in .mjs, which some servers do not know as a script.
  build: { chunkSizeWarningLimit: 6000, rollupOptions: { output: { assetFileNames: (a) => (a.names?.[0]?.endsWith('.mjs') ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]') } } },
  server: { proxy: { '/api': { target: 'http://127.0.0.1:8820', ws: true } } },
})
