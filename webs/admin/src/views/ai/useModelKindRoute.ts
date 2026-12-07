import {computed} from 'vue';
import {useRoute,useRouter} from 'vue-router';
import {modelCategories,type ModelKind} from './model-kinds';
const kinds:ModelKind[]=modelCategories.map(category=>category.id);
// 将模型分类写入 URL，让刷新和浏览器前进后退恢复当前分类。
export function useModelKindRoute(){
  const route=useRoute();const router=useRouter();
  return computed<ModelKind>({
    // 从已验证的分类集合读取路由参数，非法或缺失值回到对话分类。
    get(){const value=route.query.kind;return typeof value==='string'&&kinds.includes(value as ModelKind)?value as ModelKind:'chat';},
    // 分类变化作为一次导航，其他查询参数保持不变。
    set(kind){if(kinds.includes(kind))void router.push({path:route.path,query:{...route.query,kind}});},
  });
}
