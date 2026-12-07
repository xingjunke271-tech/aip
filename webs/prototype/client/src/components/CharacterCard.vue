<script setup lang="ts">
import type { DemoCharacter } from "../prototype/state";
import {
  portrait,
  openDialog,
  toggleFavorite,
  canChat,
} from "../prototype/state";
import UiIcon from "@client/components/UiIcon.vue";
defineProps<{ character: DemoCharacter }>();
</script>
<template>
  <article class="character-tile">
    <button
      class="character-main"
      :aria-label="`查看${character.name}的角色资料`"
      @click="openDialog('detail', character.id)"
    >
      <div class="character-picture">
        <img
          :src="portrait(character.id)"
          :alt="`${character.name}的角色插画`"
          loading="lazy"
        />
        <span
          class="character-status"
          :class="{ private: character.progress === 100 }"
          ><UiIcon
            :name="character.progress === 100 ? 'lock' : 'spark'"
            :size="12"
          />{{
            character.access === "owned"
              ? "我的私人角色"
              : character.access === "shared"
                ? "共享中"
                : character.progress === 100
                  ? "他人的私人伴侣"
                  : "等待与你相遇"
          }}</span
        >
        <div class="portrait-caption">
          <span>{{ character.english }}</span>
          <h3>
            {{ character.name }} <small>{{ character.age }}</small>
          </h3>
          <p>{{ character.occupation }}</p>
        </div>
      </div>
      <div class="character-bottom">
        <p>“{{ character.quote }}”</p>
        <div class="card-bottom-line">
          <span><i class="tiny-dot" /> AI 虚拟角色</span
          ><UiIcon name="arrow" :size="17" />
        </div>
      </div>
    </button>
    <RouterLink
      v-if="canChat(character)"
      :to="`/chat/${character.id}`"
      class="button primary card-chat"
      ><UiIcon name="chat" :size="17" />{{
        character.gender === "女" ? "和她聊聊" : "和他聊聊"
      }}</RouterLink
    >
    <button
      v-if="character.access === 'locked'"
      class="button secondary private-purchase"
      @click="openDialog('purchase-request', character.id)"
    >
      申请购买
    </button>
    <button
      class="favorite-button"
      :class="{ selected: character.favorite }"
      :aria-label="`${character.favorite ? '取消收藏' : '收藏'}${character.name}`"
      :aria-pressed="character.favorite"
      @click="toggleFavorite(character)"
    >
      <UiIcon name="heart" :size="17" />
    </button>
  </article>
</template>

<style scoped>
.character-picture {
  aspect-ratio: 1;
}
.portrait-caption {
  left: 12px;
  bottom: 10px;
}
.portrait-caption h3 {
  font-size: 21px;
  margin-top: 2px;
}
.character-bottom {
  padding: 10px 12px 8px;
}
.character-bottom > p {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 11px;
  line-height: 1.5;
  min-height: 33px;
  margin: 6px 0;
}
.card-bottom-line {
  padding-top: 5px;
}
.private-purchase,
.card-chat {
  width: calc(100% - 24px);
  margin: 0 12px 10px;
  padding: 7px 10px;
  min-height: 36px;
  font-size: 12px;
}
@media (max-width: 600px) {
  .character-picture {
    aspect-ratio: 4 / 4.3;
  }
  .character-bottom {
    padding: 8px 10px 6px;
  }
  .portrait-caption {
    left: 10px;
    bottom: 9px;
  }
  .portrait-caption h3 {
    font-size: 20px;
  }
  .private-purchase,
  .card-chat {
    width: calc(100% - 20px);
    margin: 0 10px 10px;
  }
}
</style>
