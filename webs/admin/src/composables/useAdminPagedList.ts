import {onUnmounted,ref,shallowRef,watch} from 'vue';
import {ElMessage} from 'element-plus';
import {adminRequest} from '../api/admin-api';
// 为后台用户服务列表统一分页、首屏错误和失效响应处理。
export function useAdminPagedList<T>(path:string,filters:Record<string,string>,refreshKey:()=>number){
  const rows=shallowRef<T[]>([]);const total=ref(0);const page=ref(1);const pageSize=ref(20);const loading=ref(false);const error=ref('');const summary=shallowRef<Record<string,number>>({});let sequence=0;
  // 按当前查询加载一页，交互失败使用消息提示，首屏失败保留页内状态。
  async function reload(reset=false){if(reset)page.value=1;const initial=sequence===0;const request=++sequence;loading.value=true;error.value='';try{const query=new URLSearchParams({...filters,page:String(page.value),pageSize:String(pageSize.value)});const result=await adminRequest<{data:T[];pagination:{total:number};summary?:Record<string,number>}>(path+'?'+query);if(request!==sequence)return;rows.value=result.data;total.value=result.pagination.total;summary.value=result.summary??{};}catch(e){if(request===sequence){const message=e instanceof Error?e.message:'列表加载失败';if(initial)error.value=message;else ElMessage.error(message);}}finally{if(request===sequence)loading.value=false;}}
  watch(refreshKey,()=>{void reload();},{immediate:true});onUnmounted(()=>{sequence++;});return {rows,total,page,pageSize,loading,error,summary,reload};
}
