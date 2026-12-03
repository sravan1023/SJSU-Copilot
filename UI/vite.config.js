import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // BlockNote 0.57 is ESM-only with a deep ProseMirror/Tiptap chain. Without
  // this, Vite's dev pre-bundler serves a stale cache and the browser gets
  // 504 (Outdated Optimize Dep) on @blocknote/*, which cascades into the
  // lazy NotesPage chunk failing to import.
  optimizeDeps: {
    include: [
      '@blocknote/core',
      '@blocknote/react',
      '@blocknote/shadcn',
    ],
  },
})
