<script setup lang="ts">
import { computed, ref } from 'vue';
import { Monitor, Setting, FolderOpened, User, MagicStick, Service, Wallet, ArrowDown, ArrowRight } from '@element-plus/icons-vue';
const props = defineProps<{ menu: { id: string; title: string; permission: string }[]; page: string }>();
const emit = defineEmits<{ navigate: [id: string] }>();
const systemMenu = computed(() => props.menu.filter((item) => ['admins', 'roles', 'audit'].includes(item.id)));
const resourceMenu = computed(() => props.menu.filter((item) => item.id === 'files'));
const characterMenu = computed(() => props.menu.filter((item) => ['characters', 'assets', 'photo-settings'].includes(item.id)));
const userMenu=computed(()=>props.menu.filter(item=>['users','feedback'].includes(item.id)));
const usersOpen=ref(true);
const commerceMenu=computed(()=>props.menu.filter(item=>['recharge','membership','membership-benefits','orders'].includes(item.id)));
const commerceOpen=ref(true);
const aiMenu = computed(() => props.menu.filter((item) => ['models','tasks'].includes(item.id)));
const aiOpen = ref(true);
const charactersOpen = ref(true);
const systemOpen = ref(true);
const resourcesOpen = ref(true);
</script>
<template>
      <nav class="grouped-navigation" aria-label="后台导航">
        <button class="nav-group-title" :class="{ selected: page === 'overview' }" @click="emit('navigate', 'overview')"><el-icon><Monitor /></el-icon><span>工作台</span><el-icon class="nav-arrow"><ArrowRight /></el-icon></button>
        <section v-if="aiMenu.length" class="nav-group"><button class="nav-group-title" :class="{ selected: aiMenu.some(item => item.id === page) }" :aria-expanded="aiOpen" @click="aiOpen = !aiOpen"><el-icon><MagicStick /></el-icon><span>模型服务</span><el-icon class="nav-arrow"><component :is="aiOpen ? ArrowDown : ArrowRight" /></el-icon></button><div v-show="aiOpen" class="nav-subitems"><button v-for="item in aiMenu" :key="item.id" :class="{active:page===item.id}" @click="emit('navigate',item.id)">{{item.title}}</button></div></section>
        <section v-if="systemMenu.length" class="nav-group">
          <button class="nav-group-title" :class="{ selected: systemMenu.some(item => item.id === page) }" :aria-expanded="systemOpen" @click="systemOpen = !systemOpen"><el-icon><Setting /></el-icon><span>系统管理</span><el-icon class="nav-arrow"><component :is="systemOpen ? ArrowDown : ArrowRight" /></el-icon></button>
          <div v-show="systemOpen" class="nav-subitems"><button v-for="item in systemMenu" :key="item.id" :class="{ active: page === item.id }" :aria-current="page === item.id ? 'page' : undefined" @click="emit('navigate', item.id)">{{ item.title === '角色与权限' ? '角色权限' : item.title }}</button></div>
        </section>
        <section v-if="characterMenu.length" class="nav-group">
          <button class="nav-group-title" :class="{ selected: characterMenu.some(item => item.id === page) }" :aria-expanded="charactersOpen" @click="charactersOpen = !charactersOpen"><el-icon><User /></el-icon><span>角色运营</span><el-icon class="nav-arrow"><component :is="charactersOpen ? ArrowDown : ArrowRight" /></el-icon></button>
          <div v-show="charactersOpen" class="nav-subitems"><button v-for="item in characterMenu" :key="item.id" :class="{ active: page === item.id }" @click="emit('navigate', item.id)">{{ item.title }}</button></div>
        </section>
        <section v-if="resourceMenu.length" class="nav-group">
          <button class="nav-group-title" :class="{ selected: page === 'files' }" :aria-expanded="resourcesOpen" @click="resourcesOpen = !resourcesOpen"><el-icon><FolderOpened /></el-icon><span>资源管理</span><el-icon class="nav-arrow"><component :is="resourcesOpen ? ArrowDown : ArrowRight" /></el-icon></button>
          <div v-show="resourcesOpen" class="nav-subitems"><button v-for="item in resourceMenu" :key="item.id" :class="{ active: page === item.id }" @click="emit('navigate', item.id)">{{ item.title }}</button></div>
        </section>
        <section v-if="userMenu.length" class="nav-group"><button class="nav-group-title" :class="{selected:userMenu.some(item=>item.id===page)}" :aria-expanded="usersOpen" @click="usersOpen=!usersOpen"><el-icon><Service /></el-icon><span>用户服务</span><el-icon class="nav-arrow"><component :is="usersOpen?ArrowDown:ArrowRight" /></el-icon></button><div v-show="usersOpen" class="nav-subitems"><button v-for="item in userMenu" :key="item.id" :class="{active:page===item.id}" @click="emit('navigate',item.id)">{{item.title}}</button></div></section>
        <section v-if="commerceMenu.length" class="nav-group">
          <button class="nav-group-title" :class="{selected:commerceMenu.some(item=>item.id===page)}" :aria-expanded="commerceOpen" @click="commerceOpen=!commerceOpen">
            <el-icon><Wallet /></el-icon><span>商品订单</span><el-icon class="nav-arrow"><component :is="commerceOpen?ArrowDown:ArrowRight" /></el-icon>
          </button>
          <div v-show="commerceOpen" class="nav-subitems"><button v-for="item in commerceMenu" :key="item.id" :class="{active:page===item.id}" :aria-current="page===item.id?'page':undefined" @click="emit('navigate',item.id)">{{ item.title }}</button></div>
        </section>
      </nav>
</template>
