<script setup lang="ts" generic="T">
defineOptions({inheritAttrs:false});
withDefaults(defineProps<{data:T[];loading?:boolean;emptyText?:string;rowKey?:string|((row:T)=>string)}>(),{loading:false,emptyText:'暂无数据',rowKey:'id'});
</script>
<template><el-table v-bind="$attrs" v-loading="loading" :data="data" :row-key="rowKey" :empty-text="emptyText" size="default" class="admin-table"><slot /></el-table></template>
<style scoped>
.admin-table{width:100%;font-size:13px;--el-table-header-bg-color:#f8f8f9;--el-table-border-color:#f0f0f2;--el-table-row-hover-bg-color:#fafbff;--el-table-header-text-color:#565d69;--el-table-text-color:#555c66}.admin-table :deep(th.el-table__cell){padding:12px 0;font-weight:600}.admin-table :deep(td.el-table__cell){padding:16px 0}.admin-table :deep(.cell){padding:0 16px}.admin-table :deep(.el-table__empty-text){font-size:13px;color:var(--el-text-color-secondary)}@media(max-width:767px){.admin-table :deep(.cell){padding:0 12px}.admin-table :deep(td.el-table__cell){padding:14px 0}}
</style>
