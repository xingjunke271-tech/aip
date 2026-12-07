<script setup lang="ts">
import {Search,Refresh} from '@element-plus/icons-vue';
import AdminButton from './AdminButton.vue';
import AdminActions from './AdminActions.vue';
withDefaults(defineProps<{loading?:boolean;resettable?:boolean;refreshable?:boolean}>(),{loading:false,resettable:true,refreshable:false});
const emit=defineEmits<{search:[];reset:[];refresh:[]}>();
</script>
<template>
  <el-form inline label-position="left" label-width="84px" :disabled="loading" class="admin-search-bar" @submit.prevent="emit('search')">
    <slot />
    <el-form-item class="admin-search-actions"><AdminActions><AdminButton type="primary" :icon="Search" native-type="submit" :loading="loading">查询</AdminButton><AdminButton v-if="resettable" :icon="Refresh" :disabled="loading" @click="emit('reset')">重置</AdminButton><AdminButton v-if="refreshable" :icon="Refresh" :disabled="loading" @click="emit('refresh')">刷新</AdminButton><slot name="actions" /></AdminActions></el-form-item>
  </el-form>
</template>
<style scoped>
.admin-search-bar{display:flex;align-items:flex-start;flex-wrap:wrap;gap:16px 20px;margin:0 0 20px}.admin-search-bar :deep(.el-form-item){margin:0;max-width:100%}.admin-search-bar :deep(.el-input),.admin-search-bar :deep(.el-select){width:200px;max-width:100%}.admin-search-bar :deep(.el-form-item__label){font-size:13px;padding-right:12px}.admin-search-actions{margin-left:auto!important}.admin-search-actions :deep(.el-form-item__content){margin-left:0!important}@media(max-width:767px){.admin-search-bar{gap:12px}.admin-search-bar :deep(.el-form-item){display:flex;flex-basis:100%}.admin-search-bar :deep(.el-form-item__content){flex:1;min-width:0}.admin-search-bar :deep(.el-input),.admin-search-bar :deep(.el-select){width:100%}.admin-search-actions :deep(.el-form-item__content){justify-content:flex-end}}
</style>
