<script setup lang="ts">
import type {ButtonProps} from 'element-plus';
defineOptions({inheritAttrs:false});
defineProps<{type?:ButtonProps['type'];link?:boolean}>();
</script>
<template><el-button v-bind="$attrs" :type="type" :link="link" size="default" class="admin-button"><slot /></el-button></template>
<style scoped>
.admin-button{font-size:13px;border-radius:4px}.admin-button.is-link{font-size:12px}
</style>
