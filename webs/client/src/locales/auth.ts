import { clientLanguage } from './client-language';

// 顺序：简中、繁中、英文、日文、韩文。
const messages = {
  home: ['AIP 首页','AIP 首頁','AIP home','AIP ホーム','AIP 홈'],
  tagline: ['让心动成为日常','讓心動成為日常','A spark every day','ときめきを日常に','설렘이 일상이 되도록'],
  feedbackLink: ['问题反馈','問題回饋','Feedback','問題を報告','문제 신고'],
  changePassword: ['修改密码','修改密碼','Edit Password','パスワードを変更','비밀번호 변경'],
  currentPassword: ['当前密码','目前的密碼','Current password','現在のパスワード','현재 비밀번호'],
  newPassword: ['新密码','新密碼','New password','新しいパスワード','새 비밀번호'],
  confirmPassword: ['确认新密码','確認新密碼','Confirm new password','新しいパスワードを確認','새 비밀번호 확인'],
  passwordUnchanged: ['新密码须与当前密码不同','新密碼須與目前的密碼不同','Choose a different password.','現在と異なるパスワードを入力してください。','현재 비밀번호와 다른 비밀번호를 입력해 주세요.'],
  passwordMismatch: ['两次输入的新密码不一致','兩次輸入的新密碼不一致','The new passwords do not match.','新しいパスワードが一致していません。','새 비밀번호가 일치하지 않습니다.'],
  passwordChanged: ['密码已修改','密碼已修改','Password changed.','パスワードを変更しました。','비밀번호가 변경되었습니다.'],
  savePassword: ['保存密码','儲存密碼','Save password','パスワードを保存','비밀번호 저장'],
  membershipIntro: ['让陪伴，更进一步','讓陪伴，更進一步','Get more from every chat','会話をもっと楽しもう','대화를 더 풍성하게'],
  compareMembership: ['对比会员权益','比較會員權益','Compare plans','会員特典を比較','멤버십 혜택 비교'],
  membershipTrial: ['PLUS 体验','PLUS 體驗','PLUS trial','PLUS 体験版','PLUS 체험판'],
  openMenu: ['打开导航菜单','開啟導覽選單','Open navigation menu','ナビゲーションを開く','탐색 메뉴 열기'],
  notFound: ['页面未找到','找不到頁面','Page not found','ページが見つかりません','페이지를 찾을 수 없습니다'],
  newFeedback: ['提交反馈','提交意見回饋','Send feedback','フィードバックを送る','피드백 보내기'],
  login: ['登录','登入','Sign in','ログイン','로그인'],
  register: ['注册','註冊','Sign up','新規登録','가입'],
  welcome: ['欢迎回来','歡迎回來','Welcome back','おかえりなさい','다시 오신 것을 환영해요'],
  create: ['创建账号','建立帳號','Create account','アカウント作成','계정 만들기'],
  recover: ['找回密码','找回密碼','Reset password','パスワードの再設定','비밀번호 재설정'],
  recoverUnavailable: ['邮箱找回密码暂未开放。','電子郵件密碼重設功能尚未開放。','Password reset by email is not available yet.','メールでのパスワード再設定はまだ利用できません。','이메일을 통한 비밀번호 재설정은 아직 지원하지 않습니다.'],
  back: ['返回登录','返回登入','Back to sign in','ログインに戻る','로그인으로 돌아가기'],
  email: ['邮箱','電子郵件','Email','メールアドレス','이메일'],
  password: ['密码','密碼','Password','パスワード','비밀번호'],
  rule: ['至少 8 位，包含字母和数字。','至少 8 個字元，包含字母和數字。','At least 8 characters, including letters and numbers.','英字と数字を含む8文字以上。','영문자와 숫자를 포함해 8자 이상 입력하세요.'],
  forgot: ['忘记密码？','忘記密碼？','Forgot password?','パスワードをお忘れですか？','비밀번호를 잊으셨나요?'],
  submitting: ['提交中…','送出中…','Submitting…','送信中…','제출 중…'],
  or: ['或','或','or','または','또는'],
  google: ['使用 Google 登录','使用 Google 登入','Sign in with Google','Google でログイン','Google로 로그인'],
  unavailable: ['暂未开放','尚未開放','Coming soon','準備中','준비 중'],
  consent: ['注册即表示你同意《用户协议》和《隐私政策》，并确认已年满 18 岁。','註冊即表示你同意《使用者條款》和《隱私權政策》，並確認已年滿 18 歲。','By signing up, you agree to the Terms of Service and Privacy Policy and confirm that you are at least 18.','登録すると、利用規約とプライバシーポリシーに同意し、18歳以上であることを確認したものとみなされます。','가입하면 이용약관 및 개인정보 처리방침에 동의하고 만 18세 이상임을 확인하는 것으로 간주됩니다.'],
  haveAccount: ['已有账号？','已有帳號？','Already have an account?','アカウントをお持ちですか？','이미 계정이 있나요?'],
  noAccount: ['还没有账号？','還沒有帳號？','New here?','はじめてですか？','아직 계정이 없나요?'],
  toLogin: ['去登录','前往登入','Sign in','ログイン','로그인'],
  toRegister: ['去注册','前往註冊','Sign up','新規登録','가입'],
  emailMissing: ['请输入邮箱。','請輸入電子郵件。','Enter your email address.','メールアドレスを入力してください。','이메일을 입력해 주세요.'],
  emailInvalid: ['请输入有效的邮箱地址。','請輸入有效的電子郵件地址。','Enter a valid email address.','有効なメールアドレスを入力してください。','올바른 이메일 주소를 입력해 주세요.'],
  passwordMissing: ['请输入密码。','請輸入密碼。','Enter your password.','パスワードを入力してください。','비밀번호를 입력해 주세요.'],
  failed: ['操作失败，请稍后再试。','操作失敗，請稍後再試。','Something went wrong. Try again later.','問題が発生しました。しばらくしてからお試しください。','문제가 발생했습니다. 잠시 후 다시 시도해 주세요.'],
  network: ['连接失败，请稍后再试。','連線失敗，請稍後再試。','Could not connect. Try again later.','接続できませんでした。しばらくしてからお試しください。','연결하지 못했습니다. 잠시 후 다시 시도해 주세요.'],
  showPassword: ['显示密码','顯示密碼','Show password','パスワードを表示','비밀번호 표시'],
  hidePassword: ['隐藏密码','隱藏密碼','Hide password','パスワードを非表示','비밀번호 숨기기'],
  suggestions: ['邮箱地址建议','電子郵件地址建議','Email suggestions','メールアドレスの候補','이메일 주소 제안'],
  close: ['关闭','關閉','Close','閉じる','닫기'],
} as const;
const index = { 'zh-CN': 0, 'zh-TW': 1, en: 2, ja: 3, ko: 4 } as const;

/** 读取当前语言的应用外壳和认证文案。 */
export function authText(key: keyof typeof messages) {
  return messages[key][index[clientLanguage.value]];
}
