# 0001 原生 HTTP 桥与 APK 内置首屏兜底资源

## 背景

个别真机（如 Android 17 / WebView 159）WebView 网络进程解析域名失败（`ERROR_HOST_LOOKUP / -2`），远程页面与前端懒加载分包无法加载；同时 WebView 自带的 fetch 网络栈不可用时，接口同步也会失败。

## 决策

1. App 内所有前端 `fetch` 通过 `frontend/native-fetch.js` 转交原生 `HttpURLConnection`：
   - 普通请求：`AndroidBridge.nativeFetchAsync` 后台线程执行，`evaluateJavascript` 回调，不阻塞 WebView JS 线程。
   - 流式请求（`/ai/ask`、`/schedule/refine`、`/schedule/parse`）：`nativeFetchStream` 分块回调，支持取消并断开连接。
   - 仅允许 `https://messageweb.xyz`、`https://www.messageweb.xyz`、`https://api.messageweb.xyz`，并发上限 8。
2. 主站首屏与所有懒加载根级 JS/CSS、自习室外壳由 `tools/sync-android-boot-assets.mjs` 从 `dist/` 同步进 `android/app/src/main/assets/boot`，在远程主文档失败时由 `MainActivity.shouldInterceptRequest` 兜底提供。
3. 打包流程（本地发版 skill 与 `build-apk.yml`）在构建 APK 前自动执行 `sync-web-assets` → `optimize-dist` → `sync-android-boot-assets`；`tests/dist-integrity.test.mjs` 校验内置资源与 `dist` 一致。
4. 不修改用户手机的系统 WebView/私人 DNS 设置；WebView 恢复与否不影响 App 使用。

## 后果

- APK 体积从约 23 万字节增至约 65 万字节。
- 动态数据（制度库正文、课表/待办、自习室题库与搜索分片、AI 回答）仍在线获取，本地保留既有快照/缓存。
- 前端资源变更后，需要重新打包 APK 才能更新内置兜底；在线 WebView 正常时仍加载线上版本。
