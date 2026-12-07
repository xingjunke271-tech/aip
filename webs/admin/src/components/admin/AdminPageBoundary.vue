<script setup lang="ts">
import { onErrorCaptured, ref } from 'vue';
import { ElMessage } from 'element-plus';
import AdminButton from './AdminButton.vue';
const failed=ref(false);const revision=ref(0);
// 将业务内容渲染异常限制在当前页面，保留外层菜单与导航。
onErrorCaptured((error)=>{console.error('后台页面渲染异常',error);failed.value=true;ElMessage.error('当前页面显示异常，请重试或切换其他页面');return false;});
// 重新创建当前页面内容，不重置登录身份或浏览器历史。
function retry(){revision.value++;failed.value=false;}
</script>
<template><el-result v-if="failed" icon="error" title="页面显示异常" sub-title="可以重新加载此页，或从菜单进入其他页面"><template #extra><AdminButton type="primary" @click="retry">重新加载</AdminButton></template></el-result><div v-else :key="revision" class="admin-page-content"><slot /></div></template>
<style scoped>.admin-page-content{min-width:0}</style>
