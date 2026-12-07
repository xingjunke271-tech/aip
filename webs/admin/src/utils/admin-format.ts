// 格式化后台日期时间，缺失或无效时间显示占位符。
export function adminDate(value:string|null|undefined){if(!value)return '—';const date=new Date(value);return Number.isNaN(date.getTime())?'—':date.toLocaleString('zh-CN',{hour12:false});}
