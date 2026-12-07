<script setup lang="ts">
import { clientLanguage } from '../../locales/client-language';
import { ref } from 'vue';

const props=defineProps<{anchor?:HTMLElement}>();
type Point={x:number;y:number};
const flights=ref<{id:number;icon:string;from:Point;to:Point}[]>([]);
const gains=ref<{id:number;label:string;at:Point}[]>([]);
let sequence=0;

// 读取当前聊天标题中的目标位置，兼容桌面及手机布局。
function position(selector:string):Point|undefined {
  const rect=props.anchor?.querySelector(selector)?.getBoundingClientRect();
  if (!rect?.width || !rect.height) return;
  return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};
}

// 从成功送出的礼物位置飞向当前角色头像。
function playGift(icon:string,origin?:Point) {
  const to=position('.chat-heading-avatar');
  if (!to) return;
  flights.value.push({id:++sequence,icon,from:origin??{x:window.innerWidth/2,y:window.innerHeight*.75},to});
}

// 在好感度旁显示服务端确认的实际增加值。
function playAffinity(delta:number) {
  const at=position('.chat-affinity-value')??position('.chat-heading-avatar');
  if (!at || delta<=0) return;
  gains.value.push({id:++sequence,label:'+'+delta.toLocaleString(clientLanguage.value,{maximumFractionDigits:1}),at});
}

// 离开会话时立即清理动画，避免残留到其他页面。
function clear() { flights.value=[];gains.value=[]; }

defineExpose({playGift,playAffinity,clear});
</script>

<template>
  <Teleport to="body">
    <div class="chat-reward-effects" aria-hidden="true">
      <span v-for="flight in flights" :key="flight.id" class="gift-flight"
        :style="{left:flight.from.x+'px',top:flight.from.y+'px','--flight-x':flight.to.x-flight.from.x+'px','--flight-y':flight.to.y-flight.from.y+'px','--arc-x':(flight.to.x-flight.from.x)*.5+42+'px','--arc-y':(flight.to.y-flight.from.y)*.5-56+'px'}"
        @animationend="flights=flights.filter(item=>item.id!==flight.id)">{{flight.icon}}</span>
      <span v-for="flight in flights" :key="'ring-'+flight.id" class="gift-arrival"
        :style="{left:flight.to.x+'px',top:flight.to.y+'px'}" @animationend="flights=flights.filter(item=>item.id!==flight.id)" />
      <span v-for="gain in gains" :key="gain.id" class="affinity-gain"
        :style="{left:gain.at.x+'px',top:gain.at.y+'px'}"
        @animationend="gains=gains.filter(item=>item.id!==gain.id)">{{gain.label}}</span>
    </div>
  </Teleport>
</template>

<style scoped>
.chat-reward-effects { position:fixed;inset:0;z-index:10000;pointer-events:none;overflow:hidden; }
.gift-flight { position:absolute;font-size:38px;line-height:1;filter:drop-shadow(0 4px 12px #d59fea99);animation:gift-fly 850ms cubic-bezier(.22,.61,.36,1) both;will-change:transform,opacity; }
.gift-arrival { position:absolute;width:52px;height:52px;border:2px solid #eac1ff;border-radius:50%;box-shadow:0 0 18px #d6a4f788;animation:gift-arrive 300ms 600ms ease-out both; }
.affinity-gain { position:absolute;font-size:19px;font-weight:700;line-height:1;color:#f2c3ef;text-shadow:0 2px 10px #c77ce577;white-space:nowrap;animation:affinity-rise 1200ms ease-out both; }
@keyframes gift-fly {
  0% { opacity:0;transform:translate(-50%,-50%) scale(.65) rotate(-12deg); }
  15% { opacity:1; }
  55% { opacity:1;transform:translate(calc(-50% + var(--arc-x)),calc(-50% + var(--arc-y))) scale(1.15) rotate(10deg); }
  85% { opacity:1; }
  100% { opacity:0;transform:translate(calc(-50% + var(--flight-x)),calc(-50% + var(--flight-y))) scale(.3) rotate(0); }
}
@keyframes gift-arrive {
  0% { opacity:0;transform:translate(-50%,-50%) scale(.7); }
  25% { opacity:.9; }
  100% { opacity:0;transform:translate(-50%,-50%) scale(1.5); }
}
@keyframes affinity-rise {
  0% { opacity:0;transform:translate(-50%,-15%) scale(.8); }
  20% { opacity:1;transform:translate(-50%,-85%) scale(1.12); }
  65% { opacity:1; }
  100% { opacity:0;transform:translate(-50%,-240%) scale(1); }
}
@media(prefers-reduced-motion:reduce) {
  .gift-flight { left:0!important;top:0!important;animation:none;display:none; }
  .gift-arrival { animation:gift-arrive 180ms ease-out both; }
  .affinity-gain { animation:affinity-rise 250ms ease-out both; }
}
</style>
