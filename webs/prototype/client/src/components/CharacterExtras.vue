<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";
import {
  account,
  canUseCharacterAction,
  characterActions,
  characterCover,
  getUnlockedProgress,
  notify,
  openDialog,
  type DemoCharacter,
} from "../prototype/state";
import type { CharacterAction } from "../prototype/characterProgress";
import UiIcon from "@client/components/UiIcon.vue";
import CallPreview from "./CallPreview.vue";
import {
  mediaTicketCosts,
  mediaTicketUses,
} from "../prototype/mediaTicketConfig";
const props = defineProps<{
  character: DemoCharacter;
  kind: Extract<
    CharacterAction,
    "voice" | "video" | "call" | "cover" | "advanced"
  >;
}>();
// 通知外层关闭当前角色功能弹窗。
const emit = defineEmits<{ close: [] }>();
const preview = ref("");
const error = ref("");

// 校验本地图片并预览私人角色的新封面。
function selectCover(event: Event) {
  if (!canUseCharacterAction(props.character, "cover")) return;
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 8 * 1024 * 1024
  ) {
    error.value = "请选择不超过 8 MB 的 PNG、JPG 或 WebP 图片。";
    input.value = "";
    return;
  }
  if (preview.value) URL.revokeObjectURL(preview.value);
  preview.value = URL.createObjectURL(file);
  error.value = "";
}
// 保存当前持有人的封面修改，保留默认立绘和相册内容。
function saveCover() {
  if (!preview.value || !canUseCharacterAction(props.character, "cover"))
    return;
  if (props.character.cover) URL.revokeObjectURL(props.character.cover);
  props.character.cover = preview.value;
  preview.value = "";
  notify("角色封面已更新");
  emit("close");
}
// 恢复私人角色的默认封面。
function resetCover() {
  if (!canUseCharacterAction(props.character, "cover")) return;
  if (props.character.cover) URL.revokeObjectURL(props.character.cover);
  delete props.character.cover;
  notify("已恢复默认封面");
  emit("close");
}
onBeforeUnmount(() => {
  if (preview.value) URL.revokeObjectURL(preview.value);
});
</script>
<template>
  <p v-if="!canUseCharacterAction(character, kind)" class="notice">
    当前好感度或角色权限不满足使用条件。
  </p>
  <template v-else-if="kind === 'cover'">
    <p class="muted">{{ character.name }} · 私人角色封面</p>
    <img
      class="cover-preview"
      :src="preview || characterCover(character.id)"
      :alt="`${character.name}的封面预览`"
    />
    <label class="form-label"
      >选择封面图片<input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        @change="selectCover"
    /></label>
    <p v-if="error" class="notice" role="alert">{{ error }}</p>
    <button
      class="button primary full-width"
      :disabled="!preview"
      @click="saveCover"
    >
      保存封面
    </button>
    <button v-if="character.cover" class="text-button" @click="resetCover">
      恢复默认封面
    </button>
    <p class="tiny muted">
      更换封面不会改变已保存的照片。
    </p>
  </template>
  <CallPreview v-else-if="kind === 'call'" :character="character" />
  <div v-else class="unlocked-feature">
    <span class="item-illustration"
      ><UiIcon :name="characterActions[kind].icon" :size="38"
    /></span>
    <h3>{{ characterActions[kind].label }}已解锁</h3>
    <p>
      好感度 {{ character.progress }} / 100 · 已解锁
      {{ characterActions[kind].at }} 阶段功能（历史最高
      {{ getUnlockedProgress(character) }}）
    </p>
    <template v-if="kind !== 'advanced'">
      <p v-if="kind === 'video'" class="notice">
        让照片动起来。
      </p>
      <p v-if="kind === 'voice'" class="notice">
        用户发送语音免费；AI
        自行选择文字或语音回复，语音回复消耗下列心动券，不再扣聊天条数。券不足时改为文字回复，扣
        1 条聊天额度。
      </p>
      <p class="media-cost">
        {{
          kind === "voice"
            ? "每条 AI 语音回复"
            : mediaTicketUses.find((use) => use.id === kind)?.unit
        }}消耗
        <strong>{{ mediaTicketCosts[kind] }} 张心动券</strong>
      </p>
      <p>
        可用心动券 {{ account.mediaTickets }} 张 · 永久有效 · 与聊天额度独立
      </p>
      <div v-if="account.mediaTickets < mediaTicketCosts[kind]" class="notice">
        心动券不足，可回到聊天继续文字交流。
        <button class="text-button" @click="openDialog('buy-tickets')">
          购买心动券
        </button>
      </div>
    </template>
  </div>
</template>
<style scoped>
.call-avatar {
  width: 88px;
  height: 88px;
  object-fit: cover;
  object-position: center 25%;
  border-radius: 50%;
}

.cover-preview {
  width: 100%;
  height: 250px;
  object-fit: cover;
  object-position: center 25%;
  border-radius: 12px;
  margin: 16px 0;
}
.unlocked-feature {
  display: grid;
  justify-items: center;
  gap: 16px;
  text-align: center;
}
.unlocked-feature > p {
  font-size: 12px;
  color: var(--muted);
}
.text-button {
  margin: 16px 0;
}
.tiny {
  margin-top: 14px;
}
</style>
