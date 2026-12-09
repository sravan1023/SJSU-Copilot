import process from 'node:process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(command === 'build' ? (process.env.VITE_APP_VERSION || 'dev') : 'dev'),
  },
  // The Typst compiler worker is an ES module with code-split imports.
  worker: {
    format: 'es',
  },
  // BlockNote 0.57 is ESM-only with a deep ProseMirror/Tiptap chain. Without
  // this, Vite's dev pre-bundler serves a stale cache and the browser gets
  // 504 (Outdated Optimize Dep) on @blocknote/*, which cascades into the
  // lazy NotesPage chunk failing to import.
  optimizeDeps: {
    include: [
      '@blocknote/core',
      '@blocknote/react',
      '@blocknote/shadcn',
      // Loaded lazily by the PDF importers (Degree Progress and Resume).
      // Without pre-bundling, the first resume upload can hit a stale
      // optimizer hash and fail with 504 "Outdated Optimize Dep".
      'pdfjs-dist',
      // Loaded with the lazy campus map page.
      'maplibre-gl',
    ],
  },
}))
