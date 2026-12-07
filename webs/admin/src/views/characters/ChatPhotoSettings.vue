<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import type { ChatPhotoSettings } from '@aip/contracts';
import { adminRequest } from '../../api/admin-api';
import AdminButton from '../../components/admin/AdminButton.vue';
import AdminToolbar from '../../components/admin/AdminToolbar.vue';

const props=defineProps<{canWrite:boolean;refreshKey:number}>();
const settingsPath='/assets/photo-settings';
const settings=ref<ChatPhotoSettings>();
const loading=ref(false);
const saving=ref(false);
const loadError=ref('');
const formError=ref('');
let revision=0;

// 读取当前发布版本，刷新失败时保留页面上的编辑内容。
async function load(interaction = false){
  if(saving.value)return;
  const sequence=++revision;
  loading.value=true;
  loadError.value='';
  try{
    const {data}=await adminRequest<{data:ChatPhotoSettings}>(settingsPath);
    if(sequence!==revision)return;
    settings.value=data;
    formError.value='';
  }catch(cause){
    if(sequence!==revision)return;
    const message=cause instanceof Error?cause.message:'拍照配置加载失败';
    if(interaction)ElMessage.error(message);
    else loadError.value=message;
  }
  finally{if(sequence===revision)loading.value=false;}
}
watch(()=>props.refreshKey,(_current,previous)=>{void load(previous!==undefined);},{immediate:true});
onUnmounted(()=>{revision++;});

// 增加预设草稿，使用局域网也可用的随机标识。
function addPreset(){
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]!&15)|64;
  bytes[8]=(bytes[8]!&63)|128;
  const id=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
  settings.value?.presets.push({id,name:'',description:'',prompt:''});
}

// 按已加载版本发布，校验失败保留当前表单。
async function save(){
  const value=settings.value;
  if(!value||!props.canWrite||loading.value||saving.value)return;
  formError.value='';
  if(!Number.isInteger(value.cost)||value.cost<1||value.cost>100000||value.presets.some(item=>!item.name.trim()||!item.description.trim()||!item.prompt.trim())){
    formError.value='请填写有效的心动券消耗及每个预设的名称、描述和提示词';
    return;
  }
  const sequence=revision;
  saving.value=true;
  try{
    const {data}=await adminRequest<{data:ChatPhotoSettings}>(settingsPath,value);
    if(sequence!==revision)return;
    settings.value=data;
    ElMessage.success('拍照配置已发布');
  }catch(cause){if(sequence===revision)ElMessage.error(cause instanceof Error?cause.message:'拍照配置保存失败');}
  finally{if(sequence===revision)saving.value=false;}
}
</script>

<template>
  <el-card shadow="never">
    <template #header><h1 class="photo-page-title">拍照配置</h1></template>
    <AdminToolbar>
      <AdminButton :loading="loading" :disabled="saving" @click="load(true)">重新加载</AdminButton>
      <AdminButton v-if="canWrite" type="primary" :loading="saving" :disabled="!settings||loading" @click="save">发布配置</AdminButton>
    </AdminToolbar>
    <el-alert v-if="loadError" :title="loadError" type="error" :closable="false" show-icon />
    <el-form v-if="settings" label-position="top" :disabled="loading||saving||!canWrite" @submit.prevent="save">
      <el-form-item label="每张照片消耗的心动券" required>
        <el-input-number v-model="settings.cost" :min="1" :max="100000" :precision="0" />
      </el-form-item>
      <el-divider />
      <div class="preset-heading">
        <h2>拍照预设</h2>
        <AdminButton v-if="canWrite" :disabled="loading||saving||settings.presets.length>=30" @click="addPreset">新增预设</AdminButton>
      </div>
      <el-empty v-if="!settings.presets.length" description="暂无拍照预设" :image-size="60" />
      <div v-else class="preset-grid">
        <fieldset v-for="(preset,index) in settings.presets" :key="preset.id" class="preset-fields">
          <legend>{{ preset.name||'新预设' }}</legend>
          <el-form-item label="预设名称" required><el-input v-model="preset.name" maxlength="60" /></el-form-item>
          <el-form-item label="给用户看的画面描述" required><el-input v-model="preset.description" type="textarea" :rows="2" maxlength="200" /></el-form-item>
          <el-form-item label="生图提示词" required><el-input v-model="preset.prompt" type="textarea" :rows="4" maxlength="2000" /></el-form-item>
          <AdminButton v-if="canWrite" :disabled="loading||saving" link type="danger" @click="settings.presets.splice(index,1)">移除预设</AdminButton>
        </fieldset>
      </div>
      <p v-if="formError" class="el-form-item__error form-error" role="alert">{{ formError }}</p>
    </el-form>
  </el-card>
</template>

<style scoped>
.photo-page-title{margin:0;font-size:20px}
.preset-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}
.preset-heading h2{margin:0;font-size:16px}
.preset-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:16px}
.preset-fields{min-width:0;margin:0;padding:12px 16px;border:1px solid var(--el-border-color);border-radius:8px}
.preset-fields legend{max-width:100%;padding-inline:4px;overflow-wrap:anywhere}
.form-error{position:static}
</style>
