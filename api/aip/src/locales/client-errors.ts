import type { ClientLocale,ClientErrorResponse } from '@aip/contracts';
import type { FastifyRequest } from 'fastify';

// 顺序：简体、繁体、英文、日文、韩文。
const messages = {
  marketMemberRequired:['角色市场需要付费会员','角色市場需要付費會員','Paid membership is required.','有料会員が必要です。','유료 멤버십이 필요합니다.'],
  marketSellerRequired:['此操作需要有效的 PLUS ×5 会员','此操作需要有效的 PLUS ×5 會員','An active PLUS ×5 membership is required.','有効な PLUS ×5 会員資格が必要です。','유효한 PLUS ×5 멤버십이 필요합니다.'],
  marketUnavailable:['该角色或交易当前不可操作，请刷新后确认','此角色或交易目前無法操作，請重新整理確認','This offer is unavailable. Refresh and try again.','この取引は利用できません。再読み込みしてください。','거래할 수 없습니다. 새로고침 후 다시 시도해 주세요.'],
  marketBalanceLow:['可用于角色交易的星币不足','可用於角色交易的星幣不足','Not enough eligible Stars for this trade.','取引に使えるスターが不足しています。','거래에 사용할 수 있는 스타가 부족합니다.'],
balanceLow:["星币不足。","星幣不足。","Not enough Stars.","スターが不足しています。","스타가 부족해요."],
stockChanged:["礼物库存已变化，请重新确认。","禮物庫存已變更，請重新確認。","Gift inventory changed. Please check again.","ギフトの在庫が変わりました。再確認してください。","선물 수량이 변경됐어요. 다시 확인해 주세요."],
giftLocked:["好感度达到 10% 后可送礼。","好感度達到 10% 後可送禮。","Gifts unlock at 10% Affection.","好感度10%でギフトが解放されます。","호감도 10%부터 선물을 보낼 수 있어요."],
giftLimit:["当前角色暂无法收礼。","目前角色暫時無法收禮。","This character can't receive gifts.","このキャラクターはギフトを受け取れません。","이 캐릭터는 선물을 받을 수 없어요."],
giftDailyLimit:["今天已向该角色送礼 2 次，明天再送吧。","今天已向此角色送禮 2 次，明天再送吧。","You have sent this character 2 gifts today. Try again tomorrow.","本日はこのキャラクターに2回贈りました。また明日贈れます。","오늘 이 캐릭터에게 2번 선물했어요. 내일 다시 보내 주세요."],
giftUnavailable:["当前道具或角色不可用。","目前道具或角色無法使用。","This item or character is unavailable.","このアイテムまたはキャラクターは利用できません。","현재 아이템 또는 캐릭터를 이용할 수 없어요."],
priceChanged:["商品价格已变化，请重新确认。","商品價格已變更，請重新確認。","The price changed. Please confirm again.","価格が変わりました。もう一度確認してください。","가격이 변경됐어요. 다시 확인해 주세요."],
requestConflict:["本次操作已提交，请重新确认。","本次操作已提交，請重新確認。","This request was already submitted. Please check again.","この操作は送信済みです。再確認してください。","이미 제출한 요청이에요. 다시 확인해 주세요."],
  checkoutUnavailable: ['暂无法支付','暫時無法付款','Checkout is unavailable.','現在お支払いいただけません。','현재 결제할 수 없습니다.'],
  offerChanged: ['套餐已更新，请重新选择','方案已更新，請重新選擇','This offer has changed. Please select it again.','プランが更新されました。選び直してください。','상품이 변경되었습니다. 다시 선택해 주세요.'],
  orderConflict: ['订单信息已变更，请重新确认','訂單資訊已變更，請重新確認','Order details have changed. Please confirm again.','注文内容が変更されました。再度ご確認ください。','주문 정보가 변경되었습니다. 다시 확인해 주세요.'],
  chatQuotaEmpty: ['聊天额度不足，可在个人中心补充','聊天額度不足，可在個人中心補充','You are out of chat credits. Visit your account to get more.','チャット残数がありません。マイページで追加できます。','채팅 횟수가 부족합니다. 계정에서 충전할 수 있습니다.'],
  chatBusy: ['请等这轮回复完成后再试','請等這輪回覆完成後再試','Please wait for the reply and try again.','返信を待ってから再度お試しください。','답변을 기다린 뒤 다시 시도해 주세요.'],
  chatPendingLimit: ['消息已发送，等待回复…','訊息已傳送，等待回覆…','Messages sent. Waiting for a reply…','メッセージを送信しました。返信を待っています…','메시지를 보냈어요. 답변을 기다리는 중이에요…'],
  chatUnavailable: ['该角色暂无法聊天','該角色暫時無法聊天','This character is unavailable.','このキャラクターとは現在チャットできません。','이 캐릭터와 현재 대화할 수 없습니다.'],
  privateModeUnavailable: ['当前无法开启私密模式','目前無法開啟私密模式','Private mode is unavailable.','現在プライベートモードを有効にできません。','현재 비공개 모드를 켤 수 없습니다.'],
  companionUnavailable: ['该角色暂无法升级为私人伴侣','該角色暫時無法升級為私人伴侶','This character is unavailable for upgrade.','このキャラクターはアップグレードできません。','이 캐릭터는 업그레이드할 수 없어요.'],
  companionAffinityLow: ['好感度达到 100% 后可升级','好感度達到 100% 後可升級','Upgrade unlocks at 100% affinity.','好感度100%でアップグレードできます。','호감도 100%부터 업그레이드할 수 있어요.'],
  companionTicketsLow: ['心动券不足','心動券不足','Not enough Heart Tickets.','ハートチケットが不足しています。','하트 티켓이 부족해요.'],
  voiceUnavailable: ['当前语音不可用','目前語音無法使用','Voice message is unavailable.','音声メッセージは利用できません。','현재 음성 메시지를 사용할 수 없어요.'],
  photoLocked: ['好感度达到 30% 后可拍照','好感度達到 30% 後可拍照','Photos unlock at 30% affection.','好感度30%で写真が解放されます。','호감도 30%부터 사진을 찍을 수 있어요.'],
  photoUnavailable: ['照片暂不可用，请稍后重试','照片暫不可用，請稍後重試','Photo unavailable. Please try again later.','写真は現在利用できません。','지금은 사진을 이용할 수 없어요.'],
  photoTicketsLow: ['心动券不足','心動券不足','Not enough Heart Tickets.','ハートチケットが不足しています。','하트 티켓이 부족해요.'],
  photoPending: ['请等待照片生成完成后再试','請等待照片生成完成後再試','Please wait for photo generation to finish.','写真の生成が終わるまでお待ちください。','사진이 생성될 때까지 기다려 주세요.'],
  characterPhotoPending: ['该角色已有一张照片正在生成','該角色已有一張照片正在產生','A photo is already being generated for this character.','このキャラクターの写真を生成中です。','이 캐릭터의 사진을 이미 만들고 있어요.'],
  chatMemoryMissing: ['记忆不存在','找不到該則記憶','Memory not found.','思い出が見つかりません。','기억을 찾을 수 없습니다.'],
  chatMemoryChanged: ['记忆已变更，请刷新后再试','記憶已變更，請重新整理後再試','This memory has changed. Refresh and try again.','思い出が更新されました。再読み込みしてお試しください。','기억이 변경되었습니다. 새로고침 후 다시 시도해 주세요.'],
  invalidOrigin: ['请求来源无效','請求來源無效','Invalid request origin.','リクエスト元が無効です。','요청 출처가 유효하지 않습니다.'],
  registerInvalid: ['请填写有效的邮箱和密码，并确认已成年','請填寫有效的電子郵件和密碼，並確認已成年','Enter a valid email and password and confirm that you are at least 18.','有効なメールアドレスとパスワードを入力し、18歳以上であることを確認してください。','유효한 이메일과 비밀번호를 입력하고 만 18세 이상임을 확인해 주세요.'],
  registerLimited: ['注册请求过多，请稍后再试','註冊請求過多，請稍後再試','Too many sign-up requests. Try again later.','登録リクエストが多すぎます。後でもう一度お試しください。','가입 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.'],
  duplicateEmail: ['该邮箱已有账号，请直接登录','此電子郵件已有帳號，請直接登入','This email already has an account. Sign in instead.','このメールアドレスは登録済みです。ログインしてください。','이미 가입된 이메일입니다. 로그인해 주세요.'],
  loginInvalid: ['请输入有效的邮箱和密码','請輸入有效的電子郵件和密碼','Enter a valid email and password.','有効なメールアドレスとパスワードを入力してください。','유효한 이메일과 비밀번호를 입력해 주세요.'],
  loginLimited: ['登录尝试过多，请稍后再试','登入嘗試過多，請稍後再試','Too many sign-in attempts. Try again later.','ログイン試行回数が多すぎます。後でもう一度お試しください。','로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.'],
  invalidCredentials: ['邮箱或密码不正确','電子郵件或密碼不正確','Incorrect email or password.','メールアドレスまたはパスワードが正しくありません。','이메일 또는 비밀번호가 올바르지 않습니다.'],
  currentPasswordInvalid: ['当前密码不正确','目前的密碼不正確','The current password is incorrect.','現在のパスワードが正しくありません。','현재 비밀번호가 올바르지 않습니다.'],
  passwordChangeInvalid: ['新密码须与当前密码不同，且为 8–128 位并包含字母和数字','新密碼須與目前的密碼不同，且為 8–128 個字元並包含英文字母和數字','Use a different password with 8–128 characters, including letters and numbers.','英字と数字を含む8〜128文字の、現在と異なるパスワードを入力してください。','영문자와 숫자를 포함한 8~128자의 다른 비밀번호를 입력해 주세요.'],
  passwordChangeLimited: ['尝试次数过多，请稍后再试','嘗試次數過多，請稍後再試','Too many attempts. Try again later.','試行回数が多すぎます。後でもう一度お試しください。','시도 횟수가 너무 많습니다. 잠시 후 다시 시도해 주세요.'],
  accountUnavailable: ['账号当前无法登录','帳號目前無法登入','This account cannot sign in right now.','現在このアカウントではログインできません。','현재 이 계정으로 로그인할 수 없습니다.'],
  signInRequired: ['请先登录','請先登入','Please sign in first.','先にログインしてください。','먼저 로그인해 주세요.'],
  invalidProfile: ['请填写 1–20 字的昵称并选择性别','請輸入 1–20 個字元的暱稱並選擇性別','Enter a nickname of 1–20 characters and select a gender.','1〜20文字のニックネームを入力し、性別を選択してください。','1~20자의 닉네임을 입력하고 성별을 선택해 주세요.'],
  invalidProfileEdit: ['请检查昵称、性别和头像，头像须为 2 MB 以内的正方形 JPG、PNG 或 WebP','請檢查暱稱、性別和頭像，頭像須為 2 MB 以內的正方形 JPG、PNG 或 WebP','Check your nickname, gender and avatar. Use a square JPG, PNG, or WebP avatar up to 2 MB.','ニックネーム、性別、アバターをご確認ください。アバターには2 MB以下の正方形のJPG、PNG、WebPを使用してください。','닉네임, 성별, 프로필 사진을 확인해 주세요. 사진은 2 MB 이하의 정사각형 JPG, PNG, WebP를 사용해 주세요.'],
  profileEditLimited: ['资料修改太频繁，请稍后再试','資料修改太頻繁，請稍後再試','Too many profile updates. Try again later.','プロフィールの更新が多すぎます。しばらくしてからお試しください。','프로필 수정이 너무 잦습니다. 잠시 후 다시 시도해 주세요.'],
  sessionExpired: ['登录已失效，请重新登录','登入已失效，請重新登入','Your session has expired. Sign in again.','セッションの有効期限が切れました。再度ログインしてください。','세션이 만료되었습니다. 다시 로그인해 주세요.'],
  invalidPage: ['页码无效','頁碼無效','Invalid page number.','ページ番号が無効です。','페이지 번호가 유효하지 않습니다.'],
  feedbackFormRequired: ['请使用反馈表单提交','請使用意見回饋表單提交','Submit through the feedback form.','フィードバックフォームから送信してください。','피드백 양식을 사용해 주세요.'],
  feedbackLimited: ['提交太频繁，请稍后重试','提交太頻繁，請稍後再試','Too many submissions. Try again later.','送信回数が多すぎます。後でもう一度お試しください。','제출 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.'],
  invalidFeedback: ['请检查反馈内容。最多上传 3 张 JPG、PNG 或 WebP 图片，每张不超过 2 MB。','請檢查回饋內容。最多上傳 3 張 JPG、PNG 或 WebP 圖片，每張不超過 2 MB。','Check your feedback. You can attach up to three JPG, PNG, or WebP images, at most 2 MB each.','フィードバックの内容をご確認ください。JPG、PNG、WebP画像を1枚2 MBまで、最大3枚添付できます。','피드백 내용을 확인해 주세요. JPG, PNG 또는 WebP 이미지는 각각 2 MB 이하로 최대 3장까지 첨부할 수 있습니다.'],
  invalidFeedbackQuery: ['反馈查询无效','回饋查詢無效','Invalid feedback query.','フィードバックの検索条件が無効です。','피드백 조회 조건이 유효하지 않습니다.'],
  feedbackMissing: ['反馈不存在','找不到該則回饋','Feedback not found.','フィードバックが見つかりません。','피드백을 찾을 수 없습니다.'],
  feedbackFinished: ['该反馈已结束，无法继续留言','該則回饋已結束，無法繼續留言','This feedback is finished and no longer accepts messages.','このフィードバックは終了しているため、メッセージを送信できません。','종료된 피드백에는 메시지를 보낼 수 없습니다.'],
  invalidReply: ['请填写 1–4000 字的留言','請輸入 1–4000 個字元的留言','Enter a message of 1–4,000 characters.','1〜4,000文字のメッセージを入力してください。','1~4,000자의 메시지를 입력해 주세요.'],
  replyLimited: ['留言太频繁，请稍后重试','留言太頻繁，請稍後再試','Too many messages. Try again later.','メッセージの送信回数が多すぎます。後でもう一度お試しください。','메시지를 너무 자주 보냈습니다. 잠시 후 다시 시도해 주세요.'],
  invalidCharacterFilters: ['角色筛选参数无效','角色篩選參數無效','Invalid character filters.','キャラクターの絞り込み条件が無効です。','캐릭터 필터가 유효하지 않습니다.'],
  invalidCharacterId: ['角色标识无效','角色識別碼無效','Invalid character ID.','キャラクターIDが無効です。','캐릭터 ID가 유효하지 않습니다.'],
  favoriteUnavailable: ['该角色暂无法收藏','該角色暫時無法收藏','This character cannot be favorited.','このキャラクターはお気に入りに追加できません。','이 캐릭터는 즐겨찾기에 추가할 수 없습니다.'],
  favoriteLimited: ['收藏操作太频繁，请稍后重试','收藏操作太頻繁，請稍後重試','Too many favorite updates. Try again later.','お気に入りの操作が多すぎます。後でもう一度お試しください。','즐겨찾기 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.'],
  coverMissing: ['封面不存在','找不到封面','Cover image not found.','カバー画像が見つかりません。','커버 이미지를 찾을 수 없습니다.'],
  coverUnavailable: ['封面暂时不可用','封面暫時無法使用','Cover image temporarily unavailable.','カバー画像は現在利用できません。','현재 커버 이미지를 사용할 수 없습니다.'],
  unavailable: ['服务暂时不可用，请稍后再试','服務暫時無法使用，請稍後再試','Service temporarily unavailable. Try again later.','現在サービスを利用できません。後でもう一度お試しください。','현재 서비스를 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.'],
  invalidRequest: ['请求内容无效','請求內容無效','Invalid request.','リクエストの内容が無効です。','요청 내용이 유효하지 않습니다.'],
} as const;
const indexes: Record<ClientLocale, number> = { 'zh-CN': 0, 'zh-TW': 1, en: 2, ja: 3, ko: 4 };

/** 按客户端的 language 请求头生成错误响应；未识别的语言回退简体中文。 */
export function clientError(request: FastifyRequest, key: keyof typeof messages): ClientErrorResponse {
  const header = request.headers.language;
  const tag = typeof header === 'string' ? header.trim().toLowerCase() : '';
  const index = tag === 'zh-tw' ? indexes['zh-TW'] : tag === 'en' ? indexes.en : tag === 'ja' ? indexes.ja : tag === 'ko' ? indexes.ko : indexes['zh-CN'];
  return { error: { code:key, message: messages[key][index]! }, requestId:request.id };
}
