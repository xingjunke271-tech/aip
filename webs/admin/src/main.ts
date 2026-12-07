import { createApp, h } from 'vue';
import { RouterView } from 'vue-router';
import { router } from './router/admin-router';
import ElementPlus from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import 'element-plus/dist/index.css';
import './styles/style.css';
const app=createApp({render:()=>h(RouterView)}).use(ElementPlus,{locale:zhCn}).use(router);
void router.isReady().then(()=>app.mount('#app'));
