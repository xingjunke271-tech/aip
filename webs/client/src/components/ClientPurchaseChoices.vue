<script setup lang="ts">
import { useId } from 'vue';

defineProps<{ label: string; options: readonly { id: string; title: string; detail: string }[]; disabled?: boolean }>();
const selected = defineModel<string>({ required:true });
const name = useId();
</script>

<template>
  <fieldset class="purchase-choices" :class="{ 'packs-four':options.length===4 }" :aria-label="label" :disabled="disabled">
    <label v-for="option in options" :key="option.id" class="purchase-choice">
      <input v-model="selected" type="radio" :name="name" :value="option.id">
      <span><strong>{{ option.title }}</strong><small>{{ option.detail }}</small></span>
    </label>
  </fieldset>
</template>

<style scoped>
.purchase-choices { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%, 112px),1fr)); gap:8px; padding:0; margin:0; border:0; min-width:0; }
.purchase-choices.packs-four { grid-template-columns:repeat(4,minmax(0,1fr)); }
.purchase-choice { position:relative; min-width:0; cursor:pointer; }
.purchase-choice input { position:absolute; width:1px; height:1px; opacity:0; }
.purchase-choice span { display:grid; place-content:center; gap:3px; min-height:67px; padding:8px; border:1px solid var(--ui-control-border); border-radius:10px; background:var(--ui-panel-raised); text-align:center; overflow-wrap:anywhere; }
.purchase-choice small { color:var(--muted); }
.purchase-choice input:checked + span { border-color:var(--purple); background:#30253d; }
.purchase-choice input:focus-visible + span { outline:2px solid var(--purple); outline-offset:2px; }
.purchase-choice input:disabled + span { opacity:.6; cursor:default; }
@media (max-width:480px) {
  .purchase-choices { grid-template-columns:repeat(auto-fit,minmax(min(100%, 84px),1fr)); }
  .purchase-choices.packs-four { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .purchase-choice span { padding:8px 4px; }
}
</style>
