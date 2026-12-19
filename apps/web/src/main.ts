import 'xp.css/dist/XP.css'
import { createApp } from 'vue'
import { createRouter, createWebHistory, RouterView } from 'vue-router'
import HomeView from './views/HomeView.vue'
import PlayerView from './views/PlayerView.vue'
import PostView from './views/PostView.vue'
import PlaceholderView from './views/PlaceholderView.vue'
import './styles/theme.scss'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: HomeView },
    { path: '/rooms/1/player', component: PlayerView },
    { path: '/rooms/1/post', component: PostView },
    { path: '/how', component: PlaceholderView, props: { title: '使い方' } },
    { path: '/license', component: PlaceholderView, props: { title: 'ライセンス' } },
  ],
})

createApp(RouterView).use(router).mount('#app')
