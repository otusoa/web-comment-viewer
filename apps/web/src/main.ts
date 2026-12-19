import { createApp } from 'vue'
import { createRouter, createWebHistory, RouterView } from 'vue-router'
import HomeView from './views/HomeView.vue'
import PlaceholderView from './views/PlaceholderView.vue'
import './styles/theme.scss'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: HomeView },
    { path: '/rooms/1/player', component: PlaceholderView, props: { title: 'プレイヤー' } },
    { path: '/rooms/1/post', component: PlaceholderView, props: { title: 'コメント投稿' } },
    { path: '/how', component: PlaceholderView, props: { title: '使い方' } },
  ],
})

createApp(RouterView).use(router).mount('#app')
