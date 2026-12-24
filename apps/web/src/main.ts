import 'xp.css/dist/XP.css'
import { createHead } from '@unhead/vue/client'
import { createApp, ref } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import { routes, handleHotUpdate } from 'vue-router/auto-routes'
import './styles/theme.scss'
import './styles/icons.scss'

const router = createRouter({ history: createWebHistory(), routes })
if (import.meta.hot) handleHotUpdate(router)

const root = document.querySelector<HTMLElement>('#app')!
const status = Number(root.dataset.errorStatus) || undefined
const navigationFailed = ref(false)
router.onError(error => {
  console.error(error)
  navigationFailed.value = true
})
router.afterEach((_to, _from, failure) => {
  if (!failure) navigationFailed.value = false
})
const app = createApp(App, { status, navigationFailed }).use(createHead())
if (!status) app.use(router)
app.mount(root)
