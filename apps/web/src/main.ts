import { createApp } from 'vue'
import { createRouter, createWebHistory, RouterView } from 'vue-router'
import HomeView from './views/HomeView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [{ path: '/', component: HomeView }],
})

createApp(RouterView).use(router).mount('#app')
