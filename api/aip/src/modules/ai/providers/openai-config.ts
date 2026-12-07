import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { createOpenAIClient } from './openai.js';

// 加载本地 AI 加密配置，已有部署环境变量优先，不读取供应商密钥回退。
export function loadAIEnvironment() {
  config({ path: fileURLToPath(new URL('../../../../.env.openai.local', import.meta.url)), quiet: true, override: false });
}

// 使用指定通道密钥创建 OpenAI 客户端，不继承其他通道的密钥。
export function configuredOpenAIClient(model?: string, apiKey?: string) {
  loadAIEnvironment();
  return createOpenAIClient({ ...process.env, ...(model ? { OPENAI_MODEL: model } : {}), OPENAI_API_KEY:apiKey??'' });
}
