// 将站点首屏与懒加载所需的静态资源同步进 APK assets/boot，
// 供 MainActivity 在远程页面加载失败时通过 shouldInterceptRequest 兜底提供；
// 其余接口/数据请求由 frontend/native-fetch.js -> AndroidBridge.nativeFetch 走原生 HTTP。
// 源优先使用 dist/（已压缩且与线上一致），不存在时回退 frontend/。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distDir = path.join(root, "dist");
const frontDir = path.join(root, "frontend");
const srcDir = fs.existsSync(path.join(distDir, "index.html")) ? distDir : frontDir;
const outDir = path.join(root, "android", "app", "src", "main", "assets", "boot");

const rootFiles = ["index.html"];
for (const name of fs.readdirSync(srcDir)) {
  if (/^[A-Za-z0-9_-]+\.(?:js|css)$/.test(name) && name !== "sw.js") rootFiles.push(name);
}
const studyFiles = ["studydesk/index.html", "studydesk/sd-app.js", "studydesk/sd-host.js", "studydesk/sd-core.css", "studydesk/sd-theme-bridge.css"];

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
let count = 0;
let total = 0;
for (const rel of [...new Set([...rootFiles, ...studyFiles])]) {
  const src = path.join(srcDir, rel);
  if (!fs.existsSync(src)) {
    if (rel === "index.html") throw new Error(`缺少启动资源：${src}`);
    continue;
  }
  const dst = path.join(outDir, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  count++;
  total += fs.statSync(dst).size;
}
console.log(`[sync-android-boot-assets] ${srcDir === distDir ? "dist" : "frontend"} -> android/app/src/main/assets/boot · ${count} files · ${(total / 1024).toFixed(1)} KB`);
