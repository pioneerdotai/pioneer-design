import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import Icons from 'unplugin-icons/vite'
import IconsResolver from 'unplugin-icons/resolver'
import Components from 'unplugin-vue-components/vite'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { tanstackStart } from '@tanstack/vue-start/plugin/vite'
import { openPencil } from '@open-pencil/core/node/vite'
import { nitro } from 'nitro/vite'

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1', port: 3720, strictPort: true,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '**/.git/**', '**/credential.json', '**/.data/**'] },
  },
  resolve: { dedupe: ['yjs', '@open-pencil/scene-graph'], alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // The FIG worker loads this CommonJS module outside Vite's initial dependency scan.
  optimizeDeps: { include: ['postcss-value-parser'] },
  ssr: { external: ['@electric-sql/pglite'] },
  plugins: [
    tanstackStart(),
    nitro({
      serverDir: 'src/server', preset: 'node-server', features: { websocket: true },
      traceDeps: ['@electric-sql/pglite*', '@open-pencil/core*', '@open-pencil/scene-graph*', '@open-pencil/canvaskit*', 'css-tree*'],
    }),
    vue(),
    tailwindcss(),
    Icons({ compiler: 'vue3' }),
    Components({ dirs: [], dts: false, resolvers: [IconsResolver({ prefix: 'icon' })] }),
    openPencil({ inject: false }),
  ],
})
