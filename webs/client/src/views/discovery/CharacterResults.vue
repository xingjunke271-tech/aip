<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import type { DiscoveryFilter, PublicCharacter } from '@aip/contracts';
import { discoveryText as t } from '../../locales/discovery';
import { clientLanguage } from '../../locales/client-language';
import { clientAccount, discoverCharacters, setCharacterFavorite } from '../../api/client-api';
import UiIcon from '../../components/UiIcon.vue';
import { showClientAuth } from '../../state/client-auth-dialog';
import { showClientToast } from '../../state/client-toast';
import CharacterProfileDialog from './CharacterProfileDialog.vue';

const props = defineProps<{ filter: DiscoveryFilter; keyword?: string }>();
const characters = ref<PublicCharacter[]>([]);
const favoritesNeedLogin = computed(() => props.filter === 'favorites' && !clientAccount.value);
const emptyLabel = computed(() => {
  if (props.filter === 'favorites') return 'noFavorites';
  if (props.filter === 'recommended' && !clientAccount.value?.gender) return 'empty';
  return 'noMatch';
});
const favoritePending = ref(new Set<string>());
const nextPage = ref<number | null>(null);
const failedPage = ref(1);
const loading = ref(false);
const error = ref('');
const detail = ref<PublicCharacter | null>(null);
const detailOpen = ref(false);
let sequence = 0;
let disposed = false;
let loadedPages = 0;
let coverRefresh: Promise<void> | undefined;

// 按当前语言与条件读取指定页，分页和切回标签页时的封面刷新共用。
function readPage(page: number) {
  return discoverCharacters(new URLSearchParams({ keyword: props.keyword ?? '', filter: props.filter, language: clientLanguage.value, page: String(page) }));
}

// 分页加载当前分类角色，避免切换后旧请求覆盖新列表。
async function load(page = 1) {
  const request = ++sequence;
  loading.value = true;
  error.value = '';
  if (page === 1) { characters.value = []; nextPage.value = null; loadedPages = 0; }
  if (favoritesNeedLogin.value) { loading.value = false; return; }
  try {
    const result = await readPage(page);
    if (request !== sequence) return;
    characters.value = page === 1 ? result.data : [...characters.value, ...result.data];
    nextPage.value = result.pagination.nextPage;
    loadedPages = page;
  } catch (failure) {
    if (request !== sequence) return;
    failedPage.value = page;
    error.value = failure instanceof Error ? failure.message : t('loadFailed');
  } finally { if (request === sequence) loading.value = false; }
}

// 标签页重新可见时更新已加载角色的封面，保留分页、详情和当前阅读位置。
function refreshVisibleCovers() {
  if (document.hidden || loading.value || !loadedPages || coverRefresh) return;
  const snapshot = sequence;
  coverRefresh = (async () => {
    for (let page = 1; page <= loadedPages; page++) {
      const { data } = await readPage(page);
      if (snapshot !== sequence) return;
      const covers = new Map(data.map(item => [item.id, item.coverUrl]));
      for (const item of characters.value) {
        const cover = covers.get(item.id);
        if (cover !== undefined) item.coverUrl = cover;
      }
    }
  })().catch(() => { /* 自动刷新失败时保留已显示的角色。 */ })
    .finally(() => { coverRefresh = undefined; });
}

// 保存收藏状态，取消收藏后重新读取收藏列表的分页。
async function toggleFavorite(character: PublicCharacter) {
  const userId = clientAccount.value?.id;
  if (!userId) { showClientAuth('login'); return; }
  if (favoritePending.value.has(character.id)) return;
  favoritePending.value.add(character.id);
  try {
    const { data } = await setCharacterFavorite(character.id, !character.favorited);
    if (disposed || clientAccount.value?.id !== userId) return;
    character.favorited = data.favorited;
    const current = characters.value.find(item => item.id === character.id);
    if (current) current.favorited = data.favorited;
    if (props.filter === 'favorites') await load();
  } catch (failure) {
    if (!disposed) showClientToast(failure instanceof Error ? failure.message : t('saveFailed'), 'error');
  } finally { favoritePending.value.delete(character.id); }
}

// 打开公开角色资料。
function openDetail(character: PublicCharacter) {
  detail.value = character;
  detailOpen.value = true;
}

watch([() => clientAccount.value?.id, () => clientAccount.value?.gender, clientLanguage, () => props.filter, () => props.keyword], () => {
  detailOpen.value = false;
  void load();
}, { immediate: true });
onMounted(() => {
  document.addEventListener('visibilitychange', refreshVisibleCovers);
});
onUnmounted(() => {
  disposed = true;
  sequence++;
  document.removeEventListener('visibilitychange', refreshVisibleCovers);
});
</script>

<template>
  <section>
    <div v-if="characters.length" class="client-character-grid">
      <article v-for="character in characters" :key="character.id" class="client-character">
        <button type="button" class="client-character-cover" :aria-label="t('view', { name: character.name })"
          :aria-describedby="character.signature?.trim() ? 'signature-' + character.id : undefined"
          @click="openDetail(character)">
          <img v-if="character.coverUrl" :src="character.coverUrl" alt="" loading="lazy" @error="character.coverUrl = null" />
          <span v-else>{{ character.name.slice(0, 1) }}</span>
          <span v-if="character.signature?.trim()" class="client-character-caption">
            <span :id="'signature-' + character.id" class="client-signature-text">{{ character.signature }}</span>
          </span>
        </button>
        <button type="button" class="client-character-favorite" :disabled="favoritePending.has(character.id)"
          :aria-pressed="character.favorited" :aria-label="t(character.favorited ? 'unfavorite' : 'favorite', { name: character.name })"
          @click="toggleFavorite(character)">
          <UiIcon name="heart" :size="18" />
        </button>
        <div class="client-character-body">
          <h2><button type="button" @click="openDetail(character)">{{ character.name }}</button></h2>
          <p class="client-muted">{{ [character.occupation, t('age', { age: character.age })].filter(Boolean).join(' · ') }}</p>
          <p v-if="!character.canChat" class="client-muted">{{ t('privateCompanion') }}</p>
          <RouterLink :to="{ name: 'chat', params: { id: character.id } }" class="client-character-action">{{ t(character.canChat ? 'chat' : 'viewChat') }} <span aria-hidden="true">→</span></RouterLink>
        </div>
      </article>
    </div>
    <div v-if="favoritesNeedLogin" class="client-discovery-state"><button type="button" @click="showClientAuth('login')">{{ t('signInFavorites') }}</button></div>
    <div v-else-if="error" class="client-discovery-state" role="alert"><p>{{ error }}</p><button @click="load(failedPage)">{{ t('retry') }}</button></div>
    <p v-else-if="loading" class="client-discovery-state" role="status">{{ t('loading') }}</p>
    <p v-else-if="!characters.length" class="client-discovery-state">{{ t(emptyLabel) }}</p>
    <div v-else-if="nextPage" class="client-discovery-state"><button @click="load(nextPage)">{{ t('more') }}</button></div>
    <CharacterProfileDialog v-model="detailOpen" :character="detail" :signed-in="!!clientAccount" />
  </section>
</template>

<style scoped>
.client-character { position: relative; }
.client-character-cover { position: relative; }
.client-character .client-character-favorite {
  position: absolute; inset: 8px 8px auto auto; display: grid; place-items: center;
  width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%;
  background: #17131dcc; color: #f3eaff;
}
.client-character .client-character-favorite:hover { background: #2d2239; }
.client-character-favorite[aria-pressed=true] { color: #dec9ff; }
.client-character-favorite[aria-pressed=true] svg { fill: currentColor; }
.client-character-caption {
  position: absolute; inset: auto 0 0; padding: 26px 12px 10px;
  background: linear-gradient(180deg, transparent, #16101cce 52%, #16101cf0);
  color: #fff; font-size: 13px; line-height: 1.5; text-align: start;
}
.client-signature-text {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
  max-height: 3em; overflow: hidden; overflow-wrap: anywhere;
}
@media (min-width: 701px) and (hover: hover) and (pointer: fine) {
  .client-character-cover img { transition: transform .32s ease; }
  .client-character:hover .client-character-cover img { transform: scale(1.07); }
}

@media (prefers-reduced-motion: reduce) {
  .client-character-cover img { transition: none; }
}

@media (max-width: 700px) {
  .client-character-caption { padding: 22px 10px 8px; font-size: 12px; }
}
</style>
