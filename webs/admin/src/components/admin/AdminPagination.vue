<script setup lang="ts">
import { computed } from 'vue';
const props=withDefaults(defineProps<{showSizes?:boolean;variant?:'table'|'cards';currentPage:number;pageSize?:number;total:number;pageSizes?:number[];layout?:string;disabled?:boolean}>(),{showSizes:true,pageSize:20,variant:'table',layout:'total, sizes, prev, pager, next',disabled:false});
const emit=defineEmits<{'update:currentPage':[value:number];'update:pageSize':[value:number];'current-change':[value:number];'size-change':[value:number]}>();
const sizes=computed(()=>props.pageSizes??(props.variant==='cards'?[12,24,48,96]:[10,20,50,100]));
const paginationLayout=computed(()=>props.showSizes?(props.layout.includes('sizes')?props.layout:'sizes, '+props.layout):props.layout.split(',').map(item=>item.trim()).filter(item=>item!=='sizes').join(', '));
</script>
<template><el-pagination :current-page="currentPage" :page-size="pageSize" :total="total" :page-sizes="sizes" :layout="paginationLayout" :disabled="disabled" class="admin-pagination" @update:current-page="emit('update:currentPage',$event)" @update:page-size="emit('update:pageSize',$event)" @current-change="emit('current-change',$event)" @size-change="emit('size-change',$event)" /></template>
<style scoped>
.admin-pagination{--el-pagination-button-bg-color:#fff;--el-pagination-hover-color:var(--el-color-primary);margin-top:24px;display:flex;justify-content:flex-end;justify-content:safe flex-end;max-width:100%;overflow-x:auto}
.admin-pagination :deep(.el-pager li.is-active){background:var(--el-color-primary);color:#fff;border-radius:4px}
</style>
