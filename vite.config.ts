import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: './',
  resolve: {
    alias: {
      'onnxruntime-common': path.resolve(
        __dirname,
        'node_modules/onnxruntime-web/node_modules/onnxruntime-common/dist/esm/index.js'
      )
    }
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: [],
      manifest: {
        name: 'OmniDoc - Offline Multi-PDF AI Analyzer',
        short_name: 'OmniDoc AI',
        description: 'Synthesize, compare, and chat with multiple PDF documents 100% offline using in-browser local AI',
        theme_color: '#4f46e5',
        background_color: '#0f172a',
        display: 'standalone',
        icons: [
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      },
      workbox: {
        // Precache all local scripts, styles, wasm runtimes, cmaps, and fonts (up to 50MB)
        globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm,mjs,bcmap,pfb,ttf}'],
        maximumFileSizeToCacheInBytes: 50 * 1024 * 1024,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [
          {
            // Cache-first for all local app and worker assets
            urlPattern: ({ request }) =>
              request.destination === 'document' ||
              request.destination === 'script' ||
              request.destination === 'style' ||
              request.destination === 'worker' ||
              request.destination === 'font',
            handler: 'CacheFirst',
            options: {
              cacheName: 'omnidoc-app-cache',
              expiration: {
                maxEntries: 120,
                maxAgeSeconds: 30 * 24 * 60 * 60 // 30 days
              }
            }
          },
          {
            // Cache-first for Hugging Face and GitHub model weights & configs (including LFS/XetHub redirects)
            urlPattern: /^https?:\/\/(?:huggingface\.co|cdn-lfs.*\.huggingface\.co|.*\.hf\.co|raw\.githubusercontent\.com)/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'omnidoc-model-weights-cache',
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 90 * 24 * 60 * 60 // 90 days
              },
              cacheableResponse: {
                statuses: [0, 200]
              }
            }
          }
        ]
      }
    })
  ],
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless'
    }
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless'
    }
  },
  worker: {
    format: 'es'
  },
  optimizeDeps: {
    exclude: ['@mlc-ai/web-llm', '@huggingface/transformers']
  }
});
