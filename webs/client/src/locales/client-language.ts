import { ref, watch } from 'vue';
import type { ClientLocale } from '@aip/contracts';

const storageKey = 'aip.client.language';
export const clientLanguages = [
  { value: 'zh-CN', label: '简体中文' }, { value: 'zh-TW', label: '繁體中文' },
  { value: 'en', label: 'English' }, { value: 'ja', label: '日本語' }, { value: 'ko', label: '한국어' },
] as const;

const labels = {
  'zh-CN': ['发现', '心动排行榜', '对话', '角色市场', '个人中心', '我的', '语言', '导航菜单', '暂未开放'],
  'zh-TW': ['發現', '心動排行榜', '對話', '角色市場', '個人中心', '我的', '語言', '導覽選單', '尚未開放'],
  en: ['Discover', 'Rankings', 'Chats', 'Marketplace', 'Account', 'Me', 'Language', 'Navigation', 'Coming soon'],
  ja: ['見つける', 'ランキング', 'チャット', 'キャラクター市場', 'アカウント', 'マイページ', '言語', 'メニュー', '準備中'],
  ko: ['둘러보기', '순위', '대화', '캐릭터 마켓', '내 계정', '내 정보', '언어', '메뉴', '준비 중'],
} as const;
const indexes = { discover: 0, rankings: 1, chat: 2, market: 3, account: 4, me: 5, language: 6, menu: 7, unavailable: 8 } as const;

// 优先读取本地选择，否则在浏览器语言列表中匹配首个支持项。
function initialLanguage(): ClientLocale {
  try {
    const saved = clientLanguages.find(option => option.value === localStorage.getItem(storageKey));
    if (saved) return saved.value;
  } catch { /* 浏览器可能限制本地存储。 */ }
  for (const locale of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const tag = locale.toLowerCase();
    const primary = tag.split('-')[0];
    if (primary === 'zh') return /(?:^|-)(hant|tw|hk|mo)(?:-|$)/.test(tag) ? 'zh-TW' : 'zh-CN';
    if (primary === 'en' || primary === 'ja' || primary === 'ko') return primary;
  }
  return 'zh-CN';
}

export const clientLanguage = ref<ClientLocale>(initialLanguage());
watch(clientLanguage, value => { document.documentElement.lang = value; }, { immediate: true });

/** 设置客户端语言，并在当前浏览器记住选择。 */
export function setClientLanguage(value: ClientLocale) {
  if(!clientLanguages.some(option=>option.value===value))return;
  clientLanguage.value = value;
  try { localStorage.setItem(storageKey, value); } catch { /* 仍允许本次切换。 */ }
}

/** 读取当前语言的导航文案。 */
export function navigationLabel(key: string) {
  return Object.prototype.hasOwnProperty.call(indexes, key)
    ? labels[clientLanguage.value][indexes[key as keyof typeof indexes]]
    : undefined;
}
