import { fileResourcePath, type createStorageRegistry } from '../file/storage.js';

// 读取已发布的对应语言设定，缺少译文时使用原稿。
export function publishedCharacterDescriptionSql(languageSql:string){
  return `coalesce(nullif(c.published_data->'translations'->'locales'->(nullif(${languageSql},'zh-CN'))->>'description',''),c.published_data->>'description')`;
}

// 生成草稿与发布快照的内容比较，忽略保存时间和版本等非业务字段。
export function characterHasDraftSql(alias:''|'c'=''){
  const prefix=alias?alias+'.':'';
  const fields={name:'name',gender:'gender',age:'age',occupation:'occupation',description:'description',publicDescription:'public_description',signature:'signature',translations:'translations',countryRegion:'country_region',tags:'tags',coverFileId:'cover_file_id',photoReferenceFileId:'photo_reference_file_id',sortOrder:'sort_order',media:'media',voiceFileId:'voice_file_id',voiceReferenceText:'voice_reference_text'};
  const defaults:Record<string,string>={publicDescription:"''",signature:"''",translations:"'null'::jsonb",countryRegion:'null',tags:"'[]'::jsonb",coverFileId:'null',sortOrder:'0',media:"'[]'::jsonb",voiceFileId:'null',voiceReferenceText:"''"};
  const current=Object.entries(fields).map(([key,column])=>"'"+key+"',"+(defaults[key]?'coalesce('+prefix+column+','+defaults[key]+')':prefix+column)).join(',');
  const baseline=JSON.stringify({publicDescription:'',signature:'',translations:null,countryRegion:null,tags:[],coverFileId:null,photoReferenceFileId:null,sortOrder:0,media:[],voiceFileId:null,voiceReferenceText:''});
  return '('+prefix+'published_data is null or jsonb_build_object('+current+") is distinct from ('"+baseline+"'::jsonb||"+prefix+'published_data))';
}
export interface PublishedCoverFile {
  id:string;
  provider:string;
  location:string;
  object_key:string;
}

export const publishedCoverJoin = `left join uploaded_files cf on cf.id=case
  when c.published_data->>'coverFileId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  then (c.published_data->>'coverFileId')::uuid end
  and cf.status='ready' and cf.deleted_at is null and cf.mime_type like 'image/%'`;
export const publishedCoverFileSql = `case when cf.id is not null then
  jsonb_build_object('id',cf.id,'provider',cf.provider,'location',cf.location,'object_key',cf.object_key) end`;

// 为已发布封面返回可直读的 CDN 地址或带文件版本的本地地址。
export function publishedCharacterCoverUrl(characterId:string,file:PublishedCoverFile|null,
  storage:ReturnType<typeof createStorageRegistry>,resourceDomain:string) {
  if(!file||storage.adapters.get(file.provider)?.location!==file.location)return null;
  if(file.provider==='local')return '/api/v1/discovery/characters/'+characterId+'/cover?v='+encodeURIComponent(file.id);
  return resourceDomain ? resourceDomain+fileResourcePath(file) : null;
}


