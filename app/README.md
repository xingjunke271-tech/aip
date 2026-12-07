# App 预留工程

采用 Capacitor 8，复用 `../webs/client/dist`。当前仅准备配置，不生成原生工程，不宣称已完成 Android / iOS 构建。

开始 App 阶段后：

1. 确定正式包名，修改 `capacitor.config.ts` 的 `appId`。
2. 在 `webs/client/.env` 设置 `VITE_API_BASE_URL=https://你的API域名`，后端允许实际 App origin（当前 CORS 仅允许本地 Web）。不要携带任何服务端密钥。
3. 执行以下命令生成 Android 工程（需要 Android Studio / SDK）：

```powershell
pnpm --dir app add @capacitor/android@^8
pnpm --dir webs/client build
pnpm --dir app exec cap add android
pnpm app:sync
pnpm --dir app exec cap open android
```

iOS 在配置好 Xcode 的 macOS 上使用相应的 `@capacitor/ios` 和 `cap add ios` 流程。

原生工程目前被根 `.gitignore` 忽略；开始添加原生定制时，移除相关忽略项并将原生工程纳入版本管理。Web 页面改变后重新构建并同步。
