<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
import {
  album,
  characters,
  notify,
  openDialog,
  characterCover,
  type DemoPhoto,
} from "../../prototype/state";
import UiIcon from "@client/components/UiIcon.vue";
import ChatPhotoPreview from "../chat/ChatPhotoPreview.vue";
import { chatPhotoFilename } from "../../prototype/chatPhoto";
const tab = ref("私人角色");
const props = defineProps<{ embeddedTab?: "私人角色" | "心动相册" }>();
const activeTab = computed(() => props.embeddedTab ?? tab.value);
const owned = computed(() =>
  characters.filter((c) => c.access === "owned" || c.access === "shared"),
);
const route = useRoute();
const selectedCharacter = ref("");
const albumCharacters = computed(() => [...new Map(album.map(photo => [photo.characterId, photo.name]))]);
const visiblePhotos = computed(() => selectedCharacter.value
  ? album.filter(photo => photo.characterId === selectedCharacter.value)
  : album);
const preview = ref<DemoPhoto | null>(null);
const previewOpen = ref(false);
const dateFormat = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });

watch(() => route.query.character, id => {
  selectedCharacter.value = typeof id === "string" && albumCharacters.value.some(([characterId]) => characterId === id)
    ? id : "";
}, { immediate: true });

// 查看相册原图，保留当前筛选和滚动位置。
function previewPhoto(photo: DemoPhoto) {
  preview.value = photo;
  previewOpen.value = true;
}
</script>
<template>
  <div :class="props.embeddedTab ? 'embedded-collection' : 'page'">
    <div v-if="!props.embeddedTab" class="page-heading">
      <div>
        <p class="eyebrow">YOUR OWN LITTLE WORLD</p>
        <h1>属于你的特别<span class="purple">.</span></h1>
        <p class="muted">珍藏每一次靠近，也珍藏那些有回应的时光。</p>
      </div>
    </div>
    <div v-if="!props.embeddedTab" class="collection-intro">
      <UiIcon name="heart" :size="28" />
      <div>
        <h3>完全攻略，一直是 100</h3>
        <p>
          无论相伴、转让或共享，完全攻略状态始终保留。你的私密记忆不会随角色转移。
          购买需 PLUS 或 PLUS ×5，出售和共享仅限 PLUS ×5。共享角色获得他人心动券实际消耗价值 5% 的可提现星币分红。
        </p>
      </div>
    </div>
    <div v-if="!props.embeddedTab" class="filter-tabs section-tabs">
      <button
        v-for="item in ['私人角色', '心动相册']"
        :key="item"
        :class="{ active: tab === item }"
        @click="tab = item"
      >
        {{ item }}
        <small>{{ item === "私人角色" ? owned.length : album.length }}</small>
      </button>
    </div>
    <div v-if="activeTab === '私人角色'" class="owned-grid">
      <article v-for="c in owned" :key="c.id" class="owned-card">
        <img class="owned-art" :src="characterCover(c.id)" :alt="c.name" />
        <div class="owned-content">
          <span class="pill gold"
            ><UiIcon
              :name="c.access === 'shared' ? 'clock' : 'crown'"
              :size="13"
            />{{
              c.access === "shared"
                ? "共享陪伴"
                : c.listing
                  ? c.listing === "share" ? "共享中 · 5% 分红" : "已挂牌 · 等待交易"
                  : "我的私人角色"
            }}</span
          >
          <h2>
            {{ c.name }} <span>{{ c.english }}</span>
          </h2>
          <p class="muted">{{ c.occupation }}</p>
          <blockquote>“{{ c.quote }}”</blockquote>
          <div class="owned-progress">
            <span>好感度 <strong>100 / 100</strong></span
            ><span><UiIcon name="check" :size="14" /> 全部功能解锁</span>
          </div>
          <div class="owned-actions private-actions">
            <button
              v-if="c.access === 'owned'"
              class="text-button"
              @click="openDialog('cover', c.id)"
            >
              <UiIcon name="image" :size="16" /> 更换人物外观
            </button>
            <button
              v-if="c.listing !== 'sale'"
              class="text-button"
              @click="openDialog('advanced', c.id)"
            >
              <UiIcon name="spark" :size="16" /> 私密模式
            </button>
          </div>
          <div class="progress-track"><i style="width: 100%" /></div>
          <div class="owned-actions">
            <RouterLink
              v-if="c.listing !== 'sale'"
              :to="`/chat/${c.id}`"
              class="button primary"
              >继续陪伴 <UiIcon name="chat" :size="17" /></RouterLink
            ><button
              v-if="c.access === 'owned' && !c.listing"
              class="button secondary"
              @click="openDialog('list', c.id)"
            >
              出售 / 共享</button
            ><button
              v-if="c.listing && c.access === 'owned'"
              class="button secondary"
              @click="
                c.listing = null;
                notify('已关闭发布');
              "
            >
              {{ c.listing === "share" ? "关闭共享" : "撤回挂牌" }}
            </button>
          </div>
        </div>
      </article>
      <RouterLink to="/" class="new-encounter"
        ><UiIcon name="spark" :size="32" />
        <h3>下一次相遇，正在等你</h3>
        <p>从一点心动，到好感度 100 的特别。</p>
        <span>探索更多角色 <UiIcon name="arrow" :size="16" /></span
      ></RouterLink>
    </div>
    <template v-else>
      <label v-if="album.length" class="album-filter">
        <span>按角色筛选</span>
        <select v-model="selectedCharacter">
          <option value="">全部角色</option>
          <option v-for="[id, name] in albumCharacters" :key="id" :value="id">{{ name }}</option>
        </select>
      </label>
      <div v-if="visiblePhotos.length" class="album-grid">
        <article v-for="photo in visiblePhotos" :key="`${photo.characterId}-${photo.id}`">
          <button type="button" class="album-photo" :aria-label="`查看${photo.name}的留影`" @click="previewPhoto(photo)">
            <img :src="photo.image" alt="" loading="lazy" />
          </button>
          <div>
            <span>{{ photo.name }}<small class="photo-date">{{ dateFormat.format(photo.createdAt) }}</small></span>
            <a
              :href="photo.image"
              :download="chatPhotoFilename(photo)"
              class="icon-button album-download"
              :aria-label="`下载${photo.name}的留影`"
              ><UiIcon name="download" :size="18"
            /></a>
          </div>
        </article>
      </div>
      <div v-else class="empty-state">
        <UiIcon name="image" :size="38" />
        <h3>把喜欢的时刻，留在这里</h3>
        <p>在聊天中使用心动券，照片会同时保存到相册。</p>
        <RouterLink to="/chat/lin" class="button primary"
          >去留一张照片 <UiIcon name="arrow" :size="17"
        /></RouterLink>
      </div>
      <ChatPhotoPreview v-model="previewOpen" :photo="preview" />
    </template>
  </div>
</template>

<style scoped>
.album-filter { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; color: var(--muted); }
.album-filter select { min-height: 44px; max-width: 65%; padding: 0 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); color: var(--text); }
.album-photo { display: block; width: 100%; padding: 0; border: 0; background: var(--surface); }
.album-photo img { display: block; width: 100%; aspect-ratio: 3 / 4; object-fit: cover; }
.album-photo:focus-visible { outline: 2px solid var(--purple); outline-offset: -3px; }
.photo-date { display: block; color: var(--muted); }
.album-download { min-width: 44px; min-height: 44px; }
</style>
