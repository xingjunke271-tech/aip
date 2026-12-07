import { z } from 'zod';
import options from '@aip/contracts/character-options.json' with { type: 'json' };

const translatedFields=z.object({occupation:z.string().trim().max(300),signature:z.string().trim().max(600),description:z.string().trim().max(64000).optional()}).strict();
const translationsSchema=z.object({
  source:z.object({occupation:z.string().trim().max(80),signature:z.string().trim().max(200),description:z.string().trim().max(16000).optional()}).strict(),
  locales:z.object({'zh-TW':translatedFields.optional(),en:translatedFields.optional(),ja:translatedFields.optional(),ko:translatedFields.optional()}).strict(),
}).strict().refine(value=>value.source.description!==undefined||Object.values(value.locales).every(locale=>!locale?.description),{message:'缺少角色设定原稿'});
export const characterDraftSchema = z.object({
  name: z.string().trim().min(1).max(40), gender: z.enum(['男', '女']), age: z.number().int().min(18).max(100),
  occupation: z.string().trim().min(1).max(80), description: z.string().trim().min(1).max(16000),
  publicDescription: z.string().trim().max(200).optional(),
  signature:z.string().trim().max(200).default(''),translations:translationsSchema.nullable().default(null),
  countryRegion: z.enum(options.countryRegions.map((item) => item.value)).nullable().default(null),
  tags: z.array(z.string().trim().min(1).max(20)).max(10).refine((items) => new Set(items).size === items.length),
  coverFileId: z.uuid().nullable(), sortOrder: z.number().int().min(0).max(999999),
  photoReferenceFileId: z.uuid().nullable().optional(),
  media: z.array(z.object({ fileId: z.uuid(), kind: z.enum(['image', 'video']) }).strict()).max(20).refine((items) => new Set(items.map((item) => item.fileId)).size === items.length).default([]),
  voiceFileId: z.uuid().nullable().default(null), voiceReferenceText: z.string().trim().max(2000).default(''),
}).strict().refine(draft=>{
  const source=draft.translations?.source;
  return !source||(source.occupation===draft.occupation&&source.signature===draft.signature&&(source.description===undefined||source.description===draft.description));
},{message:'原稿已变更，请重新生成或更新译文'});
export type CharacterDraft = z.infer<typeof characterDraftSchema>;
export const characterIdSchema = z.object({ id: z.uuid() });
export const characterVersionSchema = z.object({ version: z.number().int().min(1) }).strict();
export const characterListSchema = z.object({
  keyword: z.string().trim().max(80).default(''), status: z.enum(['', 'draft', 'published', 'offline']).default(''),
  gender: z.enum(['', '男', '女']).default(''), page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
