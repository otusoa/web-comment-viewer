import 'xp.css/dist/XP.css'
import { createApp } from 'vue'
import { createRouter, createWebHistory, RouterView } from 'vue-router'
import HomeView from './views/HomeView.vue'
import PlayerView from './views/PlayerView.vue'
import VenueEntry from './views/VenueEntry.vue'
import PostView from './views/PostView.vue'
import PlaceholderView from './views/PlaceholderView.vue'
import './styles/theme.scss'
import './styles/icons.scss'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: HomeView },
    { path: '/admin', component: () => import('./views/AdminView.vue') },
    { path: '/admin/login', component: () => import('./views/AdminView.vue') },
    {
      path: '/rooms/1',
      component: VenueEntry,
      children: [
        { path: '', redirect: '/' },
        { path: 'player', component: PlayerView },
        { path: 'post', component: PostView },
      ],
    },
    { path: '/how', component: PlaceholderView, props: { title: '使い方' } },
    { path: '/license', component: PlaceholderView, props: { title: 'ライセンス' } },
  ],
})

createApp(RouterView).use(router).mount('#app')
