<script setup lang="ts">
import AdminActions from './AdminActions.vue';
</script>
<template><div class="admin-toolbar"><AdminActions><slot /></AdminActions><div v-if="$slots.aside" class="admin-toolbar-aside"><slot name="aside" /></div></div></template>
<style scoped>
.admin-toolbar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:20px}.admin-toolbar-aside{font-size:12px;color:var(--el-text-color-secondary)}
</style>
