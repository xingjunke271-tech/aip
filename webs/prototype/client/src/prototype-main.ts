import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router';
import '@client/styles/style.css';

createApp(App).use(router).mount('#app');
