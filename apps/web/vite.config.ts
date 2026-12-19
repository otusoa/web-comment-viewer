import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import app from '../../package.json' with { type: 'json' }

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(app.version) },
  plugins: [
    vue(),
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
