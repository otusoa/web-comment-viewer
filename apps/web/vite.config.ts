import vue from '@vitejs/plugin-vue'
import VueRouter from 'vue-router/vite'
import Icons from 'unplugin-icons/vite'
import { defineConfig } from 'vite'
import { resolve } from 'node:path'
import { generateLicenses } from './scripts/generate-licenses.ts'
import app from '../../package.json' with { type: 'json' }

const entryPaths = new Set<string>()

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(app.version) },
  plugins: [
    {
      name: 'generate-licenses',
      apply: (_, env) => !env.isPreview,
      configResolved(config) {
        generateLicenses(resolve(config.root, '../..'))
      },
    },
    VueRouter({
      caseSensitive: false,
      dts: 'src/typed-router.d.ts',
      beforeWriteFiles(root) {
        entryPaths.clear()
        for (const route of root) {
          const path = route.fullPath.replace(/^\/|\/$/g, '')
          if (path && !route.isPassThrough && !path.includes(':')) entryPaths.add(path)
        }
      },
    }),
    vue(),
    Icons({ compiler: 'vue3', autoInstall: false }),
    {
      name: 'spa-entry-pages',
      apply: 'build',
      enforce: 'post',
      generateBundle(_, bundle) {
        const entry = bundle['index.html']
        if (entry?.type !== 'asset') this.error('画面のHTMLを生成できませんでした')
        // Vue Router の画面だけに入口を用意し、API と WebSocket は Nitro に任せる。
        for (const path of entryPaths) {
          this.emitFile({ type: 'asset', fileName: `${path}/index.html`, source: entry.source })
        }
      },
    },
    {
      name: 'fix-xp-progress-selectors',
      enforce: 'pre',
      transform(css, id) {
        if (!id.endsWith('/xp.css/dist/XP.css')) return
        // XP.css 0.2.6 の疑似要素の後ろに重複した :not([value]) を取り除く。
        return css.replace(/(progress:not\(\[value\]\):(?:before|after)):not\(\[value\]\)/g, '$1')
      },
    },
  ],
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
})
