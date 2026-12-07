import { clientLanguage } from './client-language';

// 顺序：简中、繁中、英文、日文、韩文。花括号为动态内容。
const messages = {
  headline: ['让每一次相遇，都有回响', '讓每一次相遇，都有回響', 'Find your spark', '出会いのひとつひとつが、心に響く', '모든 만남이 마음에 울림을 남기도록'],
  characterName: ['角色名称', '角色名稱', 'Character name', 'キャラクター名', '캐릭터 이름'],
  searchPlaceholder: ['搜索角色', '搜尋角色', 'Search characters', 'キャラクターを検索', '캐릭터 검색'],
  search: ['搜索', '搜尋', 'Search', '検索', '검색'],
  featured: ['心动推荐', '心動推薦', 'Featured', 'おすすめ', '추천'],
  explore: ['发现心动', '發現心動', 'Discover characters', 'キャラクターを見つける', '캐릭터 둘러보기'],
  filters: ['角色筛选', '角色篩選', 'Character filters', '絞り込み', '캐릭터 필터'],
  recommended: ['为你推荐', '為你推薦', 'For you', 'あなたにおすすめ', '맞춤 추천'],
  men: ['男生', '男生', 'Men', '男性', '남성'],
  women: ['女生', '女生', 'Women', '女性', '여성'],
  favorites: ['我的收藏', '我的收藏', 'Favorites', 'お気に入り', '내 즐겨찾기'],
  favorite: ['收藏{name}', '收藏{name}', 'Add {name} to favorites', '{name}をお気に入りに追加', '{name} 즐겨찾기 추가'],
  unfavorite: ['取消收藏{name}', '取消收藏{name}', 'Remove {name} from favorites', '{name}をお気に入りから削除', '{name} 즐겨찾기 해제'],
  signInFavorites: ['登录后查看收藏', '登入後查看收藏', 'Sign in to see favorites', 'ログインしてお気に入りを見る', '로그인하고 즐겨찾기 보기'],
  noFavorites: ['还没有收藏的角色', '還沒有收藏的角色', 'No favorites yet', 'お気に入りはまだありません', '아직 즐겨찾기가 없습니다'],
  privateCompanion: ['私人伴侣', '私人伴侶', 'Private companion', 'プライベートパートナー', '개인 파트너'],
  viewChat: ['查看对话', '查看對話', 'View chat', '会話を見る', '대화 보기'],
  view: ['查看{name}的资料', '查看{name}的資料', 'View {name}’s profile', '{name}のプロフィールを見る', '{name} 프로필 보기'],
  age: ['{age}岁', '{age}歲', 'Age {age}', '{age}歳', '{age}세'],
  chat: ['和 TA 聊聊', '和 TA 聊聊', 'Start chat', '話してみる', '대화하기'],
  signInChat: ['登录后聊天', '登入後聊天', 'Sign in to chat', 'ログインして話す', '로그인하고 대화하기'],
  retry: ['重试', '重試', 'Try again', '再試行', '다시 시도'],
  loading: ['正在加载角色…', '正在載入角色…', 'Loading characters…', '読み込み中…', '캐릭터 불러오는 중…'],
  loadFailed: ['角色加载失败，请稍后重试。', '角色載入失敗，請稍後重試。', 'Could not load characters. Please try again.', 'キャラクターを読み込めませんでした。もう一度お試しください。', '캐릭터를 불러오지 못했습니다. 다시 시도해 주세요.'],
  noMatch: ['没有找到符合条件的角色', '找不到符合條件的角色', 'No matching characters', '条件に一致するキャラクターがいません', '조건에 맞는 캐릭터가 없습니다'],
  empty: ['暂时没有上架角色', '目前沒有上架角色', 'No characters yet', '公開中のキャラクターはまだいません', '아직 공개된 캐릭터가 없습니다'],
  more: ['加载更多', '載入更多', 'Load more', 'もっと見る', '더 보기'],
  profile: ['角色资料', '角色資料', 'Character profile', 'プロフィール', '캐릭터 프로필'],
  close: ['关闭', '關閉', 'Close', '閉じる', '닫기'],
  setup: ['完善用户信息', '完善使用者資料', 'Complete your profile', 'プロフィールを設定', '프로필 완성하기'],
  editProfile: ['编辑个人资料', '編輯個人資料', 'Edit profile', 'プロフィールを編集', '프로필 편집'],
  changeAvatar: ['更换头像', '更換頭像', 'Change avatar', 'アバターを変更', '프로필 사진 변경'],
  cropAvatar: ['裁剪头像', '裁剪頭像', 'Crop avatar', 'アバターを切り抜く', '프로필 사진 자르기'],
  cropPreview: ['正方形头像预览', '正方形頭像預覽', 'Square avatar preview', '正方形アバターのプレビュー', '정사각형 프로필 미리보기'],
  cropHorizontal: ['左右调整', '左右調整', 'Adjust horizontally', '左右に調整', '좌우 조정'],
  cropVertical: ['上下调整', '上下調整', 'Adjust vertically', '上下に調整', '상하 조정'],
  applyCrop: ['使用此裁剪', '使用此裁剪', 'Apply crop', 'この範囲を使用', '이 영역 사용'],
  avatarUnreadable: ['图片无法处理，请换一张', '圖片無法處理，請換一張', 'Could not process this image. Pick another.', '画像を処理できませんでした。別の画像を選んでください。', '이미지를 처리할 수 없습니다. 다른 사진을 선택해 주세요.'],
  profileSaved: ['资料已保存', '資料已儲存', 'Profile saved', 'プロフィールを保存しました', '프로필을 저장했습니다'],
  cancelEdit: ['取消', '取消', 'Cancel', 'キャンセル', '취소'],
  nickname: ['昵称', '暱稱', 'Nickname', 'ニックネーム', '닉네임'],
  enterNickname: ['输入昵称', '輸入暱稱', 'Enter a nickname', 'ニックネームを入力', '닉네임 입력'],
  random: ['随机一个', '隨機產生', 'Suggest one', 'おまかせ', '무작위 추천'],
  gender: ['性别', '性別', 'Gender', '性別', '성별'],
  woman: ['女', '女', 'Female', '女性', '여성'],
  man: ['男', '男', 'Male', '男性', '남성'],
  later: ['稍后填写', '稍後填寫', 'Later', 'あとで', '나중에'],
  saving: ['保存中…', '儲存中…', 'Saving…', '保存中…', '저장 중…'],
  save: ['保存', '儲存', 'Save', '保存', '저장'],
  saveFailed: ['保存失败，请稍后再试。', '儲存失敗，請稍後再試。', 'Could not save. Please try again.', '保存できませんでした。もう一度お試しください。', '저장하지 못했습니다. 다시 시도해 주세요.'],
} as const;

const regions: Partial<Record<string, readonly [string, string, string, string, string]>> = {
  CN: ['中国', '中國', 'China', '中国', '중국'],
  JP: ['日本', '日本', 'Japan', '日本', '일본'],
  KR: ['韩国', '韓國', 'South Korea', '韓国', '한국'],
  southeast_asia: ['东南亚', '東南亞', 'Southeast Asia', '東南アジア', '동남아시아'],
  europe: ['欧洲', '歐洲', 'Europe', 'ヨーロッパ', '유럽'],
  north_america: ['北美', '北美', 'North America', '北米', '북미'],
  other: ['其他地区', '其他地區', 'Other regions', 'その他の地域', '기타 지역'],
  fictional: ['架空背景', '架空背景', 'Fictional setting', '架空の世界', '가상의 세계'],
};
const localeIndex = { 'zh-CN': 0, 'zh-TW': 1, en: 2, ja: 3, ko: 4 } as const;

/** 读取发现广场文案并插入角色名称、年龄等动态内容。 */
export function discoveryText(key: keyof typeof messages, params: Record<string, string | number> = {}) {
  return messages[key][localeIndex[clientLanguage.value]].replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match));
}

/** 显示角色资料中已配置的地区。 */
export function discoveryRegion(code: string | null) {
  return code && Object.prototype.hasOwnProperty.call(regions, code) ? regions[code]?.[localeIndex[clientLanguage.value]] : undefined;
}
