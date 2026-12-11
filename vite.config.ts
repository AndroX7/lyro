import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { liveLinks } from './live.ts'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), liveLinks(loadEnv(mode, import.meta.dirname, 'VITE_SUPABASE_'))],
  // ffmpeg.wasm starts its own worker: Vite must not pre-bundle it
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] },
  build: {
    rolldownOptions: {
      // index.html: landing page (/), editor.html: the editor (/editor),
      // obs.html: the OBS Browser Source player for Supabase live links, docs.html: the user guide,
      // control.html: the slide switcher for owners and operators (/control/<id>)
      input: { landing: 'index.html', main: 'editor.html', obs: 'obs.html', docs: 'docs.html', control: 'control.html' },
    },
  },
}))
