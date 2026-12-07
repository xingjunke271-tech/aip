<script setup lang="ts">
import AdminButton from '../../components/admin/AdminButton.vue';
import { computed, onUnmounted, reactive, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import type { CharacterTranslations } from '@aip/contracts';
import { generateAITask } from '../../api/ai-api';
const props=defineProps<{occupation:string;signature:string;description:string;modelValue:CharacterTranslations|null}>();
const emit=defineEmits<{'update:modelValue':[value:CharacterTranslations|null]}>();
const languages=[{id:'zh-TW',name:'繁体中文'},{id:'en',name:'English'},{id:'ja',name:'日本語'},{id:'ko',name:'한국어'}] as const;
type Language=typeof languages[number]['id'];
const opened=ref(false);const selected=ref<Language[]>(languages.map(item=>item.id));const busy=ref(false);const error=ref('');
const results=reactive<CharacterTranslations['locales']>({});
const original=computed(()=>({occupation:props.occupation.trim(),signature:props.signature.trim(),description:props.description.trim()}));
const source=ref(original.value);
const controller=new AbortController();
const hasResults=computed(()=>Object.keys(results).length>0);
const hasSource=computed(()=>Object.values(original.value).some(Boolean));

// 判断原稿是否一致，兼容尚无设定译文的角色草稿。
function matchesSource(saved:CharacterTranslations['source']){
  const current=original.value;
  return saved.occupation===current.occupation&&saved.signature===current.signature
    &&(saved.description===undefined||saved.description===current.description);
}

// 打开译文编辑，加载随角色草稿保存的已有结果。
function show(){
  if(busy.value)return;
  if(!hasSource.value){ElMessage.warning('请先填写职业、角色签名或角色设定');return;}
  source.value=original.value;
  for(const {id} of languages)delete results[id];
  if(props.modelValue&&matchesSource(props.modelValue.source)){
    for(const {id} of languages){
      const translation=props.modelValue.locales[id];
      if(translation)results[id]={...translation,description:translation.description??''};
    }
  }
  error.value='';
  opened.value=true;
}

// 按语言提交翻译任务，并保留各语言已经完成的译文。
async function generate(){
  if(busy.value||!selected.value.length||!hasSource.value)return;
  busy.value=true;
  error.value='';
  const fields=original.value;
  if(!matchesSource(source.value)){
    for(const {id} of languages)delete results[id];
  }
  source.value=fields;
  const failures:string[]=[];
  try{
    for(const language of languages.filter(item=>selected.value.includes(item.id))){
      try{
        const result=await generateAITask({kind:'character-translation',languages:[language.id],fields},controller.signal);
        if(!matchesSource(fields)){error.value='原稿已变更，请重新生成';return;}
        const data=JSON.parse(result.text) as CharacterTranslations['locales'];
        const value=data?.[language.id];
        if(typeof value?.occupation!=='string'||typeof value.signature!=='string'||typeof value.description!=='string'){
          throw new Error('译文格式不完整');
        }
        results[language.id]=value;
      }catch(e){
        if(controller.signal.aborted)return;
        if(!matchesSource(fields)){error.value='原稿已变更，请重新生成';return;}
        failures.push(`${language.name}（${e instanceof Error?e.message:'生成失败'}）`);
      }
    }
    error.value=failures.join('、');
  }finally{busy.value=false;}
}
// 将编辑后的译文应用到角色表单，随保存草稿持久化。
function apply(){
  if(!matchesSource(source.value)){error.value='原稿已变更，请重新生成';return;}
  emit('update:modelValue',{source:{...source.value},locales:JSON.parse(JSON.stringify(results))});
  opened.value=false;
  ElMessage.success('译文已应用，请保存角色草稿');
}
// 原稿变化时移除已应用的过期译文，避免错配。
watch(original,()=>{if(props.modelValue&&!matchesSource(props.modelValue.source))emit('update:modelValue',null);});
onUnmounted(()=>controller.abort());
</script>
<template>
  <AdminButton link type="primary" :disabled="busy" @click="show">{{modelValue?'编辑译文':'生成译文'}}</AdminButton>
  <el-dialog v-model="opened" title="角色译文" width="min(1000px,96vw)" append-to-body :close-on-click-modal="false">
    <el-form label-position="top"><el-form-item label="目标语言"><el-checkbox-group v-model="selected" :disabled="busy"><el-checkbox v-for="language in languages" :key="language.id" :value="language.id">{{language.name}}</el-checkbox></el-checkbox-group></el-form-item></el-form>
    <div class="translation-source">
      <p><strong>职业</strong>{{occupation||'—'}}</p>
      <p><strong>角色签名</strong>{{signature||'—'}}</p>
      <p><strong>角色设定</strong><span class="translation-description">{{description||'—'}}</span></p>
    </div>
    <el-alert v-if="error" :title="error" type="error" :closable="false" class="translation-error" />
    <div class="translation-grid">
      <article v-for="language in languages.filter(item=>selected.includes(item.id)||results[item.id])" :key="language.id">
        <h4>{{language.name}}</h4>
        <el-form v-if="results[language.id]" label-position="top">
          <el-form-item label="职业"><el-input v-model="results[language.id]!.occupation" :disabled="busy" maxlength="300" /></el-form-item>
          <el-form-item label="角色签名"><el-input v-model="results[language.id]!.signature" :disabled="busy" type="textarea" :rows="3" maxlength="600" show-word-limit /></el-form-item>
          <el-form-item label="角色设定"><el-input v-model="results[language.id]!.description" :disabled="busy" type="textarea" :rows="8" maxlength="64000" show-word-limit /></el-form-item>
        </el-form>
        <p v-else class="translation-empty">尚未生成译文</p>
      </article>
    </div>
    <template #footer><span class="translation-hint">译文随角色草稿保存</span><AdminButton @click="opened=false">关闭</AdminButton><AdminButton :loading="busy" :disabled="busy||!selected.length||!hasSource" @click="generate">生成所选译文</AdminButton><AdminButton type="primary" :disabled="busy||!hasResults" @click="apply">应用译文</AdminButton></template>
  </el-dialog>
</template>
<style scoped>.translation-source{padding:8px 16px;background:var(--el-fill-color-light);border-radius:8px;font-size:13px}.translation-source p{display:flex;gap:16px;line-height:1.7;white-space:pre-wrap}.translation-source strong{min-width:60px;flex-shrink:0}.translation-description{min-width:0;max-height:12rem;overflow:auto;overflow-wrap:anywhere}.translation-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px}.translation-error{margin-top:16px}.translation-empty,.translation-hint{font-size:12px;color:var(--el-text-color-secondary)}.translation-hint{margin-right:16px}@media(max-width:767px){.translation-grid{grid-template-columns:1fr}.translation-hint{display:block;margin:0 0 12px}}</style>
