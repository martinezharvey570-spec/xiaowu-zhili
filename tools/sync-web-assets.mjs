// T4：Web 资源单一清单生成器
//   - 读取 tools/web-assets.manifest.json（core / optional / lazyAssets / entries）
//   - 按文件内容 sha256 取前 8 位作为 ?v=<hash>：内容不变 → URL 不变（复用旧缓存/SW 保留缓存）；内容变化 → 仅该文件换 URL
//   - 将哈希 URL 写回两个入口 HTML（index.html / studydesk/index.html）
//   - 将按需加载资源（懒加载 JS / 页面 CSS）的哈希 URL 写入 index.html 内联映射 window.__XZ_LAZY_ASSETS（app.js 不内嵌哈希，
//     因此只改懒加载文件时 app.js 自身 URL 与缓存保持不变）
//   - 重新生成 sw.js 的 CACHE_NAME、CORE_ASSETS、OPTIONAL_ASSETS；任一预缓存 URL 变化时自动递增缓存序号
// 用法（仓库根执行）：
//   node tools/sync-web-assets.mjs          写入同步
//   node tools/sync-web-assets.mjs --check  仅校验（不写文件），有漂移退出码 1
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = process.cwd();
const frontend = path.join(root, 'frontend');
const manifestPath = path.join(root, 'tools', 'web-assets.manifest.json');
const check = process.argv.includes('--check');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

const HASHED_EXT = /\.(?:css|m?js)$/i;
const isHashed = rel => HASHED_EXT.test(rel);
const sha8 = data => crypto.createHash('sha256').update(data).digest('hex').slice(0, 8);
const fileBuf = rel => readFileSync(path.join(frontend, rel));
const fileText = rel => readFileSync(path.join(frontend, rel), 'utf8');
const eolOf = s => (s.includes('\r\n') ? '\r\n' : '\n');
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const outputs = new Map();

const hashes = new Map();
function hashOf(rel) {
  if (hashes.has(rel)) return hashes.get(rel);
  const file = path.join(frontend, rel);
  if (!existsSync(file)) throw new Error('清单中的资源不存在: ' + rel);
  const h = sha8(fileBuf(rel));
  hashes.set(rel, h);
  return h;
}
const urlOf = rel => '/' + rel + (isHashed(rel) ? '?v=' + hashOf(rel) : '');

// 1) 预缓存清单（core / optional）
const coreUrls = ['/index.html', ...manifest.core.map(urlOf), '/manifest.json'];
const optionalUrls = manifest.optional.map(urlOf);

// basename → 哈希（入口 HTML 内 ?v= 回写用，覆盖 core / optional / lazyAssets / runtimeHashed）
const byBase = new Map();
for (const rel of [...manifest.core, ...manifest.optional, ...(manifest.lazyAssets || []), ...(manifest.runtimeHashed || [])]) {
  if (isHashed(rel)) byBase.set(path.posix.basename(rel), hashOf(rel));
}
function rewriteText(text, map) {
  let s = text.replace(/\r\n/g, '\n');
  for (const [base, hash] of map) {
    const re = new RegExp('(^|["\'(\\s])((?:\\.\\.\\/)*)' + escapeRe(base) + '\\?v=[A-Za-z0-9._-]+', 'g');
    s = s.replace(re, (m, lead, up) => lead + up + base + '?v=' + hash);
  }
  return s;
}

// 2) 入口 HTML：回写 ?v= 哈希；index.html 写入内联懒加载映射与自习室当前科哈希目录映射（预热用，无需额外请求汇总清单）
const lazyMap = {};
for (const rel of manifest.lazyAssets || []) lazyMap[path.posix.basename(rel)] = urlOf(rel);
const studyCatalogMap = {};
try {
  const deskHtml = fileText('studydesk/index.html');
  const mm = deskHtml.match(/<script id="sd-boot-manifest"[^>]*>([\s\S]*?)<\/script>/);
  if (mm) {
    const boot = JSON.parse(mm[1]);
    for (const s of boot.subjects || []) {
      if (s && s.id && typeof s.catalog === 'string' && /^data\/catalog\/assets\/[A-Za-z0-9_.-]+\.json$/.test(s.catalog)) {
        studyCatalogMap[s.id] = '/studydesk/' + s.catalog;
      }
    }
  }
} catch (err) {}
for (const entry of manifest.entries) {
  const raw = fileText(entry);
  const eol = eolOf(raw);
  let next = rewriteText(raw, byBase);
  if (entry === 'index.html') {
    const blockRe = /(\/\* @xz-lazy-assets:start \*\/)[\s\S]*?(\/\* @xz-lazy-assets:end \*\/)/;
    if (!blockRe.test(next)) throw new Error(entry + ' 缺少 @xz-lazy-assets 映射占位');
    const json = JSON.stringify(lazyMap).replace(/<\//g, '<\\/');
    next = next.replace(blockRe, (m, a, b) => a + 'window.__XZ_LAZY_ASSETS = ' + json + ';' + b);
    const studyRe = /(\/\* @xz-study-catalogs:start \*\/)[\s\S]*?(\/\* @xz-study-catalogs:end \*\/)/;
    if (!studyRe.test(next)) throw new Error(entry + ' 缺少 @xz-study-catalogs 映射占位');
    const studyJson = JSON.stringify(studyCatalogMap).replace(/<\//g, '<\\/');
    next = next.replace(studyRe, (m, a, b) => a + 'window.__XZ_STUDY_CATALOGS = ' + studyJson + ';' + b);
  }
  if (next !== raw.replace(/\r\n/g, '\n')) outputs.set(entry, next.replace(/\n/g, eol));
}

// 2.5) 发布摘要：必须基于**回写 ?v= / 懒加载映射后的最终文件内容**，否则每次改版本都会因入口 HTML 自身变化而重复递增缓存序号。
// 覆盖：哈希 URL 列表 + 各入口 HTML 最终字节 + 无版本 JSON/静态文件字节；只改一道题/清单/HTML 也能发现新版本。
const contentFp = {};
const fpOf = rel => {
  if (outputs.has(rel)) return sha8(outputs.get(rel));
  const f = path.join(frontend, rel);
  return existsSync(f) ? sha8(readFileSync(f)) : 'missing';
};
for (const entry of manifest.entries || []) contentFp[entry] = fpOf(entry);
for (const rel of [...manifest.core, ...manifest.optional, ...(manifest.watch || [])]) if (!isHashed(rel)) contentFp[rel] = fpOf(rel);
const digest = crypto.createHash('sha256').update(JSON.stringify({ core: coreUrls, optional: optionalUrls, content: contentFp })).digest('hex').slice(0, 12);
const manifestChanged = digest !== manifest.lastDigest;
const seq = manifest.swCacheSeq + (manifestChanged && !check ? 1 : 0);
const cacheName = 'xiaowu-zhili-v' + seq;

// 3) sw.js：CACHE_NAME + 预缓存清单块
{
  const raw = fileText('sw.js');
  const eol = eolOf(raw);
  let s = raw.replace(/\r\n/g, '\n');
  const block = [
    '/* T4：预缓存清单由 tools/sync-web-assets.mjs 依据 tools/web-assets.manifest.json 生成（勿手改；改完资源运行该脚本）',
    '   核心外壳必须成功（失败则本次安装失败、旧版继续接管）；可选模块逐个尽力缓存，单个失败不拖垮安装。 */',
    'const CORE_ASSETS = [',
    ...coreUrls.map((u, i) => '  "' + u + '"' + (i < coreUrls.length - 1 ? ',' : '')),
    '];',
    'const OPTIONAL_ASSETS = [',
    ...optionalUrls.map((u, i) => '  "' + u + '"' + (i < optionalUrls.length - 1 ? ',' : '')),
    '];'
  ].join('\n');
  s = s.replace(/const CACHE_NAME = "xiaowu-zhili-v\d+";/, 'const CACHE_NAME = "' + cacheName + '";');
  const arrRe = /\/\* T4：预缓存[\s\S]*?const CORE_ASSETS = \[[\s\S]*?\];\nconst OPTIONAL_ASSETS = \[[\s\S]*?\];/;
  if (!arrRe.test(s)) throw new Error('sw.js 中未找到预缓存清单标记');
  s = s.replace(arrRe, () => block);
  if (s !== raw.replace(/\r\n/g, '\n')) outputs.set('sw.js', s.replace(/\n/g, eol));
}

// 4) manifest 自身（写回递增后的缓存序号与摘要）
const nextManifest = { ...manifest, swCacheSeq: check ? manifest.swCacheSeq : seq, lastDigest: check ? manifest.lastDigest : digest };
const manifestText = JSON.stringify(nextManifest, null, 2) + '\n';
const oldManifestText = readFileSync(manifestPath, 'utf8').replace(/\r\n/g, '\n');

if (check) {
  const drifts = [...outputs.keys()];
  if (manifestText !== oldManifestText) drifts.push('tools/web-assets.manifest.json');
  if (drifts.length) {
    console.error('[sync-web-assets --check] 资源引用与清单不一致，请运行 node tools/sync-web-assets.mjs：\n  ' + drifts.join('\n  '));
    process.exit(1);
  }
  console.log(`[sync-web-assets --check] OK · cache=${cacheName} · digest=${digest} · core=${coreUrls.length} optional=${optionalUrls.length} lazy=${Object.keys(lazyMap).length}`);
  process.exit(0);
}

for (const [rel, content] of outputs) writeFileSync(path.join(frontend, rel), content);
if (manifestText !== oldManifestText) writeFileSync(manifestPath, manifestText);
console.log(`[sync-web-assets] ${manifestChanged ? '缓存序号 +1' : '资源未变化'} → ${cacheName} · digest=${digest}`);
console.log('[sync-web-assets] core:', coreUrls.length, 'optional:', optionalUrls.length, 'lazy:', Object.keys(lazyMap).length, '· 回写文件:', [...outputs.keys()].join(', ') || '(无)');
