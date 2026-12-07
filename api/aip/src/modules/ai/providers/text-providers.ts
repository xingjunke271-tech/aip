export const textProviders = {
  openai: { name: 'OpenAI', models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-5-mini', 'gpt-5'], endpoint: 'https://api.openai.com/v1' },
  deepseek: { name: 'DeepSeek', models: ['deepseek-flash', 'deepseek-v4-pro'], endpoint: 'https://api.deepseek.com' },
} as const;

export type TextProvider = keyof typeof textProviders;

// 校验模型标识属于已完成适配的供应商。
export function supportsTextModel(provider: TextProvider, model: string) {
  return (textProviders[provider].models as readonly string[]).includes(model);
}
