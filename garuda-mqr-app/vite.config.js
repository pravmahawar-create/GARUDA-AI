import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

const panel = process.env.VITE_APP_PANEL || 'operator'

const panelInputs = {
  operator: resolve(__dirname, 'index.html'),
  manager: resolve(__dirname, 'manager.html'),
  admin: resolve(__dirname, 'admin.html'),
  payin: resolve(__dirname, 'pay.html')
}

const outDirs = {
  operator: 'dist',
  manager: 'dist-manager',
  admin: 'dist-admin',
  payin: 'dist-payin'
}

export default defineConfig(({ mode }) => {
  const isProd = mode === 'production'
  const selectedInput = panelInputs[panel] || panelInputs.operator
  const selectedOutDir = outDirs[panel] || outDirs.operator

  return {
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      port: 5174,
      proxy: {
        '/api/mqr': {
          target: 'http://127.0.0.1:3099',
          changeOrigin: true
        }
      }
    },
    esbuild: isProd
      ? {
          drop: ['console', 'debugger'],
          legalComments: 'none'
        }
      : undefined,
    build: {
      outDir: selectedOutDir,
      emptyOutDir: true,
      sourcemap: false,
      minify: 'esbuild',
      rollupOptions: {
        input: selectedInput,
        output: {
          entryFileNames: 'assets/[hash].js',
          chunkFileNames: 'assets/[hash].js',
          assetFileNames: 'assets/[hash][extname]'
        }
      }
    }
  }
})
