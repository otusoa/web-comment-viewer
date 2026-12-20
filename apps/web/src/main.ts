import 'xp.css/dist/XP.css'
import { createHead } from '@unhead/vue/client'
import { createApp } from 'vue'
import { createRouter, createWebHistory, RouterView } from 'vue-router'
import { routes, handleHotUpdate } from 'vue-router/auto-routes'
import './styles/theme.scss'
import './styles/icons.scss'

const router = createRouter({ history: createWebHistory(), routes })
if (import.meta.hot) handleHotUpdate(router)

createApp(RouterView).use(router).use(createHead()).mount('#app')
