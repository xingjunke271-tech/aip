<script setup lang="ts" generic="Value extends string">
import { ref,watch } from 'vue';
import UiIcon from './UiIcon.vue';

const props=withDefaults(defineProps<{
  options:readonly {value:Value;label:string;icon?:string}[];
  label:string;
  variant?:'framed'|'plain';
  size?:'small'|'medium';
}>(),{variant:'framed',size:'medium'});
const active=defineModel<Value>({required:true});
const control=ref<HTMLElement|null>(null);
const indicator=ref<{width:string;height:string;transform:string}>();

// 根据选项的实际位置和尺寸对齐选中背景。
function updateIndicator() {
  const selected=control.value?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
  indicator.value=selected ? {
    width:selected.offsetWidth+'px',
    height:selected.offsetHeight+'px',
    transform:`translate(${selected.offsetLeft}px, ${selected.offsetTop}px)`,
  } : undefined;
}

watch([control,()=>props.options],([element],_previous,onCleanup)=>{
  updateIndicator();
  if(!element)return;
  const observer=new ResizeObserver(updateIndicator);
  observer.observe(element);
  for(const button of element.querySelectorAll('button'))observer.observe(button);
  onCleanup(()=>observer.disconnect());
},{flush:'post'});
watch(active,updateIndicator,{flush:'post'});

// 将方向键和首尾定位键用于同一组选项的选择与焦点。
function navigate(event:KeyboardEvent,index:number) {
  const length=props.options.length;
  let target:number;
  switch(event.key){
    case 'ArrowRight': target=(index+1)%length; break;
    case 'ArrowLeft': target=(index+length-1)%length; break;
    case 'Home': target=0; break;
    case 'End': target=length-1; break;
    default: return;
  }
  const option=props.options[target];
  if(!option)return;
  event.preventDefault();
  active.value=option.value;
  control.value?.querySelectorAll('button')[target]?.focus();
}
</script>

<template>
  <div ref="control" class="client-segmented" :class="['segmented-'+variant,'segmented-'+size]" role="group" :aria-label="label">
    <span v-if="indicator" class="segmented-indicator" :style="indicator" aria-hidden="true"></span>
    <button v-for="(option,index) in options" :key="option.value" type="button" class="segmented-option"
      :aria-pressed="active===option.value" :tabindex="active===option.value?0:-1"
      @click="active=option.value" @keydown="navigate($event,index)">
      <UiIcon v-if="option.icon" :name="option.icon" :size="size==='small'?16:18" />
      {{ option.label }}
    </button>
  </div>
</template>

<style scoped>
.client-segmented {
  position:relative; display:flex; align-items:stretch; gap:6px; width:fit-content; max-width:100%;
  --segmented-radius:var(--ui-radius,12px);
  --segmented-fill:color-mix(in srgb,var(--purple) 24%,var(--ui-control-bg,var(--surface)));
}
.segmented-framed {
  padding:4px; border:1px solid var(--border); border-radius:var(--segmented-radius);
  background:var(--ui-panel-raised,var(--surface));
}
.segmented-plain {
  --segmented-fill:color-mix(in srgb,var(--purple) 14%,var(--surface));
  --segmented-stroke:color-mix(in srgb,var(--purple) 36%,var(--border));
}
.segmented-indicator {
  position:absolute; inset:0 auto auto 0; z-index:0; pointer-events:none;
  border:1px solid var(--segmented-stroke,transparent); border-radius:calc(var(--segmented-radius) - 4px);
  background:var(--segmented-fill);
  transition:transform .24s ease, width .24s ease, height .24s ease;
}
.segmented-option {
  position:relative; z-index:1; display:flex; flex:1 1 auto; align-items:center; justify-content:center; gap:8px;
  min-width:0; min-height:44px; padding:9px clamp(8px,2vw,20px);
  border:0; border-radius:calc(var(--segmented-radius) - 4px); background:transparent;
  color:var(--muted); font:inherit; line-height:1.35; overflow-wrap:anywhere; cursor:pointer;
}
.segmented-option svg { flex:none; }
.segmented-small .segmented-option { min-height:34px; padding:6px clamp(8px,2vw,16px); font-size:13px; }
.segmented-option:is(:hover,[aria-pressed=true]) { color:var(--text); }
.segmented-option:focus-visible { outline:1px solid var(--purple); outline-offset:1px; }
@media (prefers-reduced-motion: reduce) { .segmented-indicator { transition:none; } }
</style>
