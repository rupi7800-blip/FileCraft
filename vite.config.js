import { cpSync } from 'node:fs'
import { defineConfig } from 'vite'

// Caratteri e tabelle che il lettore PDF carica al bisogno.
const risorsePdf = {
  name: 'risorse-pdf',
  buildStart() {
    for (const d of ['cmaps', 'standard_fonts', 'wasm']) cpSync(`node_modules/pdfjs-dist/${d}`, `public/pdfjs/${d}`, { recursive: true })
  }
}

export default defineConfig({
  base: './',
  plugins: [risorsePdf],
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 }
})
