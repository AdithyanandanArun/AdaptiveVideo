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
        background_color: '#121211',
        theme_color: '#121211',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{html,js,css,png,webp,woff2,task,wasm,mp4}'],
        maximumFileSizeToCacheInBytes: 20 * 1024 * 1024,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
})
