import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { pairingPlugin } from './server/pairing'
import { youtubeImportPlugin } from './server/youtube-import'

const tlsCert = process.env.ADAPTIVEVIDEO_TLS_CERT
const tlsKey = process.env.ADAPTIVEVIDEO_TLS_KEY
if (Boolean(tlsCert) !== Boolean(tlsKey)) {
  throw new Error('Set both ADAPTIVEVIDEO_TLS_CERT and ADAPTIVEVIDEO_TLS_KEY to enable HTTPS.')
}
const https = tlsCert && tlsKey ? { cert: readFileSync(tlsCert), key: readFileSync(tlsKey) } : undefined

export default defineConfig({
  server: { https },
  preview: { https },
  worker: { rollupOptions: { output: { inlineDynamicImports: true } } },
  plugins: [
    react(),
    tailwindcss(),
    pairingPlugin(),
    youtubeImportPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'AdaptiveVideo Workout Studio',
        short_name: 'AdaptiveVideo',
        description: 'Workout videos that adapt to your tempo.',
        start_url: '.',
        display: 'standalone',
        background_color: '#e9e4d6',
        theme_color: '#e9e4d6',
        icons: [
          { src: 'shoe-stamp.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{html,js,css,png,svg,webp,woff2,task,wasm,mp4}'],
        maximumFileSizeToCacheInBytes: 20 * 1024 * 1024,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
})
