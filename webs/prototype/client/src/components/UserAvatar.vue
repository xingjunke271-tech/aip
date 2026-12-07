<script setup lang="ts">
import { account } from "../prototype/state";
</script>
<template>
  <span class="user-avatar"
    ><img v-if="account.avatar" :src="account.avatar" alt="我的头像" /><template
      v-else
      >{{ Array.from(account.nickname)[0] }}</template
    ></span
  >
</template>
<style scoped>
.user-avatar {
  overflow: hidden;
  flex-shrink: 0;
}
img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
