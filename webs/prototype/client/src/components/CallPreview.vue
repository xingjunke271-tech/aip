<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { account, canUseCharacterAction, characterCover, notify, orders, messages, spendCoins, type DemoCharacter } from "../prototype/state";
import { mediaTicketCosts, mediaTicketPrice } from "../prototype/mediaTicketConfig";
import UiIcon from "@client/components/UiIcon.vue";

const props = defineProps<{ character: DemoCharacter }>();
const phase = ref<"ready" | "calling" | "connected" | "ended">("ready");
const seconds = ref(0);
const muted = ref(false);
const speaker = ref(true);
const buying = ref(false);
const reserved = ref(0);
const groups = ref(0);
const charged = ref(0);
const returned = ref(0);
const rate = ref(mediaTicketCosts.call);
const endReason = ref("");
let startedAt = 0;
let ringing: ReturnType<typeof setTimeout> | undefined;
let ticker: ReturnType<typeof setInterval> | undefined;
const clock = computed(() => `${Math.floor(seconds.value / 60).toString().padStart(2, "0")}:${(seconds.value % 60).toString().padStart(2, "0")}`);
const remaining = computed(() => groups.value * 600 - seconds.value);
const lowBalance = computed(() => phase.value === "connected" && remaining.value <= 60);

// 清理通话演示定时器。
function clearTimers() {
  clearTimeout(ringing);
  clearInterval(ticker);
}
// 在剩余一分钟内尝试锁定下一组心动券。
function renew() {
  if (phase.value !== "connected") return;
  const elapsed = Math.floor((Date.now() - startedAt) / 1000);
  if (elapsed >= groups.value * 600) {
    finish("心动券不足，通话已结束", groups.value * 600);
    return;
  }
  if (elapsed >= groups.value * 600 - 60 && account.mediaTickets >= rate.value) {
    account.mediaTickets -= rate.value;
    reserved.value += rate.value;
    groups.value += 1;
  }
}
// 发起本地通话演示，预留心动券后展示呼叫与接通状态。
function start() {
  if (phase.value === "calling" || phase.value === "connected") return;
  if (!canUseCharacterAction(props.character, "call")) return;
  rate.value = mediaTicketCosts.call;
  if (account.mediaTickets < rate.value) {
    buying.value = true;
    return;
  }
  clearTimers();
  seconds.value = 0;
  charged.value = 0;
  returned.value = 0;
  muted.value = false;
  endReason.value = "";
  account.mediaTickets -= rate.value;
  reserved.value = rate.value;
  groups.value = 1;
  phase.value = "calling";
  ringing = setTimeout(() => {
    phase.value = "connected";
    startedAt = Date.now();
    ticker = setInterval(() => {
      seconds.value = Math.min(Math.floor((Date.now() - startedAt) / 1000), groups.value * 600);
      if (!canUseCharacterAction(props.character, "call")) {
        finish("通话已结束");
        return;
      }
      renew();
    }, 250);
  }, 1600);
}
// 按整场时长结算演示通话，退回未使用的预留券。
function finish(reason = "通话已结束", elapsed?: number) {
  if (phase.value !== "calling" && phase.value !== "connected") return;
  const connected = phase.value === "connected";
  clearTimers();
  seconds.value = phase.value === "calling" ? 0 : Math.min(elapsed ?? Math.floor((Date.now() - startedAt) / 1000), groups.value * 600);
  charged.value = Math.min(reserved.value, Math.ceil(seconds.value * rate.value / 600));
  returned.value = reserved.value - charged.value;
  phase.value = "ended";
  endReason.value = reason;
  account.mediaTickets += returned.value;
  reserved.value = 0;
  buying.value = false;
  (messages[props.character.id] ?? (messages[props.character.id] = [])).push({
    id: Date.now(),
    createdAt: Date.now(),
    role: "user",
    text: connected ? "语音通话" : "已取消通话",
    call: {
      seconds: seconds.value,
      connected,
      playbackText: connected ? "是我，" + props.character.name + "。今天过得怎么样？不用着急，慢慢说，我在听。能听到你的声音，很开心。下次我们再聊。" : "",
    },
  });
}
// 在通话内确认购买心动券，到账后自动检查续时。
function buyTickets() {
  const spent = spendCoins(20 * mediaTicketPrice);
  if (!spent) return;
  account.mediaTickets += 20;
  orders.unshift({ id: Date.now(), title: "购买心动券 · 20 张", amount: `${20 * mediaTicketPrice} 星币`, status: "已到账 · 永久有效" });
  buying.value = false;
  renew();
  notify("已获得 20 张心动券");
}
watch(() => account.mediaTickets, renew);
onBeforeUnmount(() => {
  finish();
  clearTimers();
});
</script>

<template>
  <div class="call-scene" :class="phase">
    <div class="call-portrait"><img :src="characterCover(character.id)" :alt="character.name" /></div>
    <h3>{{ character.name }}</h3>
    <p class="call-status" aria-live="polite">{{ phase === 'calling' ? '正在呼叫…' : phase === 'connected' ? '通话中' : phase === 'ended' ? endReason : '听听彼此的声音' }}</p>
    <strong v-if="phase === 'connected' || phase === 'ended'" class="call-clock">{{ clock }}</strong>
    <div v-if="phase === 'connected'" class="call-wave" :class="{ quiet: muted }" aria-hidden="true"><i v-for="n in 9" :key="n" :style="{ animationDelay: `${n * .13}s` }" /></div>
    <p v-if="phase === 'ready'" class="call-price">{{ mediaTicketCosts.call }} 张心动券 / 10 分钟 · 按时长计费<br />可用 {{ account.mediaTickets }} 张</p>
    <p v-if="phase === 'ended'" class="call-price">消耗 {{ charged }} 张心动券<span v-if="returned"> · 退回 {{ returned }} 张</span></p>
    <div v-if="lowBalance" class="call-warning" role="status">心动券不足，{{ remaining }} 秒后结束<button class="text-button" @click="buying = true">补充心动券</button></div>
    <div v-if="(phase === 'ready' || phase === 'ended') && account.mediaTickets < mediaTicketCosts.call" class="call-warning" role="status">
      心动券不足<button class="text-button" @click="buying = true">去购买</button>
    </div>
    <div v-if="buying" class="call-purchase">
      <strong>购买 20 张心动券</strong><p>{{ 20 * mediaTicketPrice }} 星币 · 余额 {{ account.coins }}</p>
      <button class="button primary" @click="buyTickets">确认购买</button><button class="text-button" @click="buying = false">取消</button>
    </div>
    <div v-if="phase === 'connected' || phase === 'calling'" class="call-controls">
      <button :disabled="phase !== 'connected'" :aria-pressed="muted" @click="muted = !muted"><span :class="{ selected: muted }"><UiIcon name="mic" :size="24" /></span>{{ muted ? '已静音' : '静音' }}</button>
      <button class="hang-up" @click="finish(phase === 'calling' ? '已取消呼叫' : '通话已结束')"><span><UiIcon name="phone" :size="26" /></span>挂断</button>
      <button :disabled="phase !== 'connected'" :aria-pressed="speaker" @click="speaker = !speaker"><span :class="{ selected: speaker }"><UiIcon name="speaker" :size="22" /></span>{{ speaker ? '免提已开' : '免提' }}</button>
    </div>
    <button v-else class="button primary full-width" :disabled="account.mediaTickets < mediaTicketCosts.call" @click="start"><UiIcon name="phone" :size="18" />{{ phase === 'ended' ? '再次呼叫' : '发起语音通话' }}</button>
  </div>
</template>

<style scoped>
.call-scene { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 14px; padding: 22px 8px 4px; background: radial-gradient(ellipse at 50% 25%, #77549426, transparent 65%); }
.call-portrait { width: 110px; height: 110px; padding: 5px; border: 1px solid #ad8aca55; border-radius: 50%; box-shadow: 0 0 45px #ac78cf20; }
.call-portrait img { width: 100%; height: 100%; object-fit: cover; object-position: center 25%; border-radius: 50%; }
.calling .call-portrait { animation: ring 1.8s infinite; }
.call-scene h3 { font-size: 23px; margin: 5px 0 0; }
.call-status, .call-price { color: var(--muted); font-size: 12px; line-height: 1.9; margin: 0; }
.call-clock { font-size: 32px; font-weight: 400; letter-spacing: 3px; font-variant-numeric: tabular-nums; }
.call-wave { height: 36px; display: flex; align-items: center; gap: 5px; margin: 8px 0; }
.call-wave i { width: 3px; height: 8px; background: #be9ddd; border-radius: 4px; animation: wave 1s ease-in-out infinite alternate; }
.call-wave.quiet i { animation-play-state: paused; opacity: .3; }
.call-controls { display: flex; justify-content: space-around; width: 100%; margin: 22px 0 8px; }
.call-controls button { display: grid; justify-items: center; gap: 10px; color: #baacc7; font-size: 11px; }
.call-controls button > span { display: grid; place-items: center; width: 52px; height: 52px; border-radius: 50%; background: #ffffff0c; border: 1px solid #ffffff12; }
.call-controls .selected { background: #b998d030; color: #e1c7f5; }
.call-controls .hang-up > span { background: #c94d6c; color: white; border: 0; }
.hang-up svg { transform: rotate(135deg); }
.call-controls button:disabled { opacity: .35; }
.call-warning, .call-purchase { width: 100%; padding: 12px; border-radius: 10px; background: #ffffff08; font-size: 12px; }
.call-warning { color: #e6bf98; }
.call-warning button { margin-left: 8px; }
.call-purchase p { color: var(--muted); margin: 8px 0; }
.call-purchase > button { margin: 4px 8px; }
@keyframes ring { 50% { box-shadow: 0 0 0 12px #b18ac80c, 0 0 45px #ac78cf30; } }
@keyframes wave { to { height: 28px; } }
@media (prefers-reduced-motion: reduce) { .calling .call-portrait, .call-wave i { animation: none; } }
</style>
