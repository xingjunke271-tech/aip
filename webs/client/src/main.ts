import { createApp } from 'vue';
import ClientApp from './ClientApp.vue';
import { clientRouter } from './router/client-router';
import './styles/style.css';
import './styles/client.css';
import './styles/ui.css';

createApp(ClientApp).use(clientRouter).mount('#app');

