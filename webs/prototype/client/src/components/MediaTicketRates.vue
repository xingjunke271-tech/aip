<script setup lang="ts">
import {
  mediaTicketCosts,
  mediaTicketUses,
} from "../prototype/mediaTicketConfig";
import UiIcon from "@client/components/UiIcon.vue";
</script>

<template>
  <div class="media-ticket-rates" aria-label="心动券消耗说明">
    <div v-for="use in mediaTicketUses" :key="use.id" class="media-ticket-rate">
      <UiIcon :name="use.icon" :size="18" />
      <span>{{ use.id === "call" ? "通话 / 10 分钟" : use.unit }}</span>
      <strong>{{ mediaTicketCosts[use.id] }} <small>张</small></strong>
    </div>
  </div>
</template>

<style scoped>
.media-ticket-rates {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin: 16px 0;
}
.media-ticket-rate {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  font-size: 12px;
}
.media-ticket-rate > svg {
  color: var(--purple);
  flex-shrink: 0;
}
.media-ticket-rate strong {
  margin-left: auto;
  white-space: nowrap;
}
.media-ticket-rate small {
  color: var(--muted);
  font-size: 11px;
  font-weight: 400;
}
@media (max-width: 380px) {
  .media-ticket-rate {
    padding: 9px 7px;
    gap: 5px;
  }
}
</style>
