import { clientLanguage } from './client-language';
import translations from './client-copy.json';

const indexes={ 'zh-TW':0,en:1,ja:2,ko:3 } as const;
const messages:Record<string,readonly string[]>=translations;

/** 按统一语言读取客户端界面文案，替换占位值，保留未收录的业务内容。 */
export function clientText(source:string,...values:unknown[]):string {
  const text=clientLanguage.value==='zh-CN'?source:messages[source]?.[indexes[clientLanguage.value]]??source;
  return text.replace(/\{(\d+)\}/g,(token,index:string)=>Number(index)<values.length?String(values[Number(index)]??''):token);
}
