<script setup lang="ts">
import type { TagProps } from 'element-plus';
defineProps<{label:string;type?:TagProps['type'];size?:TagProps['size'];error?:string}>();
</script>
<template>
  <el-tooltip :disabled="!error" placement="top" :show-after="150" popper-class="admin-status-reason">
    <template #content><span class="status-reason">{{error}}</span></template>
    <el-tag :type="type" :size="size" :tabindex="error ? 0 : undefined" :class="{'has-error':!!error}">{{label}}</el-tag>
  </el-tooltip>
</template>
<style scoped>
.has-error{cursor:help}.status-reason{display:block;max-width:min(360px,calc(100vw - 48px));white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.7}
</style>
