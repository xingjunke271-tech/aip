<script setup lang="ts">
import { authText as t } from '../locales/auth';
import UiIcon from './UiIcon.vue';

defineProps<{ label: string }>();
defineEmits<{ open: [] }>();
</script>

<template>
  <button type="button" class="sidebar-membership" :aria-label="t('compareMembership')" :title="label" aria-haspopup="dialog" @click="$emit('open')">
    <span><UiIcon name="crown" :size="18" /><span class="sidebar-membership-copy">{{ label }}</span></span>
    <span class="sidebar-membership-description sidebar-membership-copy">{{ t('membershipIntro') }}</span>
    <span class="sidebar-membership-action sidebar-membership-copy">{{ t('compareMembership') }}<UiIcon name="arrow" :size="15" /></span>
  </button>
</template>
