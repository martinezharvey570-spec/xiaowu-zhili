#!/usr/bin/env node
/**
 * docs/glass/css-rules-check.mjs
 * CSS 第二轮重构 · 独立静态检查（零依赖 / Node ESM / 只读仓库文件）
 *
 * 定位：与 docs/glass/check.mjs 并行，不替代原有 gate、DOM 采集和人工验收。
 * 本脚本只读 frontend/**\/*.css 与四个标记来源文件，统计与门禁均为静态启发式：
 *   - !important 预算：总量 <= 基线（默认内置 54b85d3 快照 4944，可用 --max-important 覆盖）
 *     且任一文件不得超过其基线（防止用其他文件的余量掩盖单文件新增）；
 *     <=3000 仅作为任务书建议目标提示，不单独判失败。
 *   - pearl.css / controls.css 必须 0 个 !important。
 *   - --pearl-* 变量：收集 CSS 中的定义，报告被 var() 引用但未定义的变量；
 *     --pearl-l2-inner-* 单独作为 legacyInner 统计；已知运行时变量可登记在
 *     KNOWN_RUNTIME_PEARL_VARS（当前为空，需要时逐项注明来源）。
 *   - 宽泛 .toolbar input[...] 规则：列出违规、.xz-field 显式例外与外壳内透明重置。
 *   - 新增 @layer：应为 0，出现即列出。
 *   - 页面/弹窗专属的共享控件覆盖：列出全部命中；带材质声明（background / box-shadow /
 *     backdrop-filter 且不是 none/transparent）或 #studyPage 命中旧三类控件（search-box /
 *     ai-seg / xz-select-trigger）时判失败。
 *   - data-glass 字面标记统计（index.html / slider.js / sd-app.js / sd-host.js，另附其余文件）。
 *   - 同文件重复选择器块统计（仅报告，不计入门禁）。
 *
 * 用法：
 *   node docs/glass/css-rules-check.mjs [--strict] [--json <repo外文件> [--overwrite]]
 *        [--baseline <path>] [--max-important <n>]
 *
 * --json 使用 wx 新建（不覆盖已有文件）；仅当显式传 --overwrite 才覆盖；拒绝写入仓库目录。
 * --baseline 支持 {important, css:{file:count|{important}}} 或 {summary:{important}, css:{...}}；
 *   缺省使用内置 54b85d3 基线（4944）。注意 docs/glass/baseline.json 是更早版本的历史口径
 *   （4971，仅 3 个文件），如需对比历史可显式传入，但不应作为本轮门禁预算。
 * --strict 时有违规退出码 1；参数或 I/O 错误退出码 2；默认仅报告退出码 0。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const cwd = process.cwd();
const repoRoot = existsSync(resolve(here, '..', '..', 'frontend'))
  ? resolve(here, '..', '..')
  : cwd;
const frontendRoot = resolve(repoRoot, 'frontend');

const IMPORTANT_TARGET = 3000;
const INNER_VAR_RE = /^--pearl-l2-inner-/;

// 54b85d3 工作区快照，与任务书 / css-before.json 一致（不是 docs/glass/baseline.json 的旧口径 4971）。
const BUILTIN_BASELINE = Object.freeze({
  source: 'builtin:54b85d3/css-before.json',
  important: 4944,
  css: Object.freeze({
    'controls.css': 0,
    'page-admin.css': 69,
    'page-ai.css': 567,
    'page-knowledge.css': 210,
    'page-misc.css': 47,
    'page-schedule.css': 158,
    'pearl.css': 0,
    'studydesk/sd-core.css': 39,
    'studydesk/sd-theme-bridge.css': 97,
    'style.css': 3757,
  }),
});

// 已知由运行时 JS 注入定义的 --pearl-* 变量白名单。当前静态核查没有发现此类变量；
// 若未来 JS 通过 style.setProperty('--pearl-…') 定义，请在此登记并写明来源。
const KNOWN_RUNTIME_PEARL_VARS = new Map([]);

// 需要重点盯防的共享控件类（页面/弹窗专属选择器命中这些类时列出）。
const SHARED_CONTROL_CLASSES = [
  'search-box', 'school-search-wrap', 'kb-search-shell', 'xz-search-input', 'xz-field',
  'ai-seg', 'kb-seg', 'seg', 'doc-font-group', 'doc-m-font-seg',
  'xz-select', 'xz-select-trigger', 'xz-select-menu', 'xz-select-opt',
  'pill-btn', 'lg-slide-pill', 'study-aa-btn',
];
const LEGACY_STUDY_CONTROLS = ['search-box', 'ai-seg', 'xz-select-trigger'];
const MARKER_PRIMARY_FILES = ['index.html', 'slider.js', 'studydesk/sd-app.js', 'studydesk/sd-host.js'];

const HELP = `用法: node docs/glass/css-rules-check.mjs [选项]

  --strict              有违规时退出码 1（默认只报告，退出码 0）
  --json <path>         将同一份 JSON 报告写入仓库外文件；默认 wx 新建，不覆盖
  --overwrite           与 --json 同用，允许覆盖已存在的仓库外文件
  --baseline <path>     用 JSON 基线覆盖内置 54b85d3 快照（总量与按文件 important）
  --max-important <n>   显式覆盖全站 !important 上限（按文件预算仍生效）
  -h, --help            显示本说明

只读仓库文件；不修改 frontend、docs 或其他现有文件。静态启发式结论不能代替 DOM/计算样式验收。`;

function fail(message) {
  const err = new Error(message);
  err.cli = true;
  throw err;
}

function parseArgs(argv) {
  const opts = {
    strict: false,
    json: null,
    overwrite: false,
    baseline: null,
    maxImportant: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--strict') opts.strict = true;
    else if (a === '--overwrite') opts.overwrite = true;
    else if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--json' || a === '--baseline' || a === '--max-important') {
      const v = argv[++i];
      if (v == null || v.startsWith('--')) fail(a + ' 需要一个参数值');
      if (a === '--json') opts.json = v;
      else if (a === '--baseline') opts.baseline = v;
      else {
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) fail('--max-important 必须是非负整数: ' + v);
        opts.maxImportant = n;
      }
    } else if (a.startsWith('--json=')) opts.json = a.slice(7);
    else if (a.startsWith('--baseline=')) opts.baseline = a.slice(11);
    else if (a.startsWith('--max-important=')) {
      const v = a.slice(16);
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) fail('--max-important 必须是非负整数: ' + v);
      opts.maxImportant = n;
    } else fail('未知参数: ' + a + '\n\n' + HELP);
  }
  if (opts.overwrite && !opts.json) fail('--overwrite 只能与 --json 同用');
  return opts;
}

function readUtf8(path) {
  return readFileSync(path, 'utf8');
}

// 把注释替换为等长空白（保留换行），保证计数与行号稳定。
function stripCommentsPreserveLines(raw) {
  return raw.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));
}

function normalizeWs(s) {
  return s.replace(/\s+/g, ' ').trim();
}

function count(s, re) {
  return [...s.matchAll(re)].length;
}

function splitSelectorsWithOffsets(raw) {
  const s = raw.replace(/^\s+/, '');
  const out = [];
  let start = 0, depthParen = 0, depthBracket = 0, quote = null;
  const push = end => {
    const piece = s.slice(start, end);
    if (piece.trim()) {
      const lead = piece.match(/^\s*/)[0];
      const nlBefore = count(s.slice(0, start), /\n/g) + count(lead, /\n/g);
      out.push({ text: normalizeWs(piece), newlinesBefore: nlBefore });
    }
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1);
    else if (ch === ',' && depthParen === 0 && depthBracket === 0) {
      push(i);
      start = i + 1;
    }
  }
  push(s.length);
  return out;
}

/**
 * 轻量 CSS 块扫描器：只提取规则选择器、所在 @ 上下文与声明体，足够做静态检查。
 * 不处理 CSS 原生嵌套规则（仓库当前未使用）；字符串内的花括号/分号会被跳过。
 */
function parseCss(file, raw) {
  const code = stripCommentsPreserveLines(raw);
  const rules = [];
  const atRules = [];
  const stack = [];
  let buf = '', bufLine = 0, line = 1, quote = null;

  const declMode = () => {
    const top = stack[stack.length - 1];
    if (!top) return false;
    if (top.kind === 'rule') return true;
    return top.kind === 'at' && /^@(?:font-face|page|counter-style|property|viewport|-ms-viewport)\b/i.test(top.prelude);
  };
  const appendPrelude = ch => {
    if (!bufLine && /\S/.test(ch)) bufLine = line;
    buf += ch;
  };
  const appendDecl = ch => {
    const top = stack[stack.length - 1];
    if (top && top.kind === 'rule') top.rule.body += ch;
  };

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (quote) {
      if (declMode()) appendDecl(ch); else appendPrelude(ch);
      if (ch === '\\') {
        i++;
        const nxt = code[i];
        if (nxt != null) {
          if (declMode()) appendDecl(nxt); else appendPrelude(nxt);
          if (nxt === '\n') line++;
        }
        continue;
      }
      if (ch === quote) quote = null;
      if (ch === '\n') line++;
      continue;
    }
    if (ch === '\n') {
      if (declMode()) appendDecl(ch); else appendPrelude(ch);
      line++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      if (declMode()) appendDecl(ch); else appendPrelude(ch);
      continue;
    }
    if (declMode()) {
      const top = stack[stack.length - 1];
      if (ch === '}') {
        stack.pop();
        buf = ''; bufLine = 0;
      } else {
        appendDecl(ch);
      }
      continue;
    }
    // prelude / at-rule 上下文
    if (ch === '{') {
      const preludeRaw = buf.trim();
      const startLine = bufLine || line;
      buf = ''; bufLine = 0;
      if (!preludeRaw) continue;
      const prelude = normalizeWs(preludeRaw);
      if (prelude.startsWith('@')) {
        stack.push({ kind: 'at', prelude, line: startLine });
        atRules.push({ file, line: startLine, prelude });
      } else {
        const inKeyframes = stack.some(b => b.kind === 'at' && /^@(?:-\w+-)?keyframes\b/i.test(b.prelude));
        const contexts = stack.filter(b => b.kind === 'at').map(b => b.prelude);
        const rule = { file, line: startLine, selector: prelude, preludeRaw, contexts, inKeyframes, body: '' };
        rules.push(rule);
        stack.push({ kind: 'rule', rule });
      }
      continue;
    }
    if (ch === '}') {
      if (stack.length) stack.pop();
      buf = ''; bufLine = 0;
      continue;
    }
    if (ch === ';') {
      const stmt = normalizeWs(buf);
      if (stmt) {
        const stmtLine = bufLine || line;
        if (stmt.startsWith('@')) atRules.push({ file, line: stmtLine, prelude: stmt });
      }
      buf = ''; bufLine = 0;
      continue;
    }
    appendPrelude(ch);
  }
  return { rules, atRules };
}

function loadBaseline(path) {
  if (!path) return { ...BUILTIN_BASELINE, css: { ...BUILTIN_BASELINE.css } };
  const abs = resolve(cwd, path);
  if (!existsSync(abs)) fail('基线文件不存在: ' + abs);
  let data;
  try {
    data = JSON.parse(readFileSync(abs, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    fail('基线文件不是合法 JSON: ' + abs + ' (' + e.message + ')');
  }
  const total = Number.isFinite(data.important)
    ? data.important
    : (data.summary && Number.isFinite(data.summary.important) ? data.summary.important : null);
  if (total == null) fail('基线文件缺少 important 或 summary.important: ' + abs);
  const css = {};
  if (data.css && typeof data.css === 'object') {
    for (const [file, val] of Object.entries(data.css)) {
      const n = typeof val === 'number' ? val : (val && Number.isFinite(val.important) ? val.important : null);
      if (n != null) css[file] = n;
    }
  }
  return { source: abs, important: total, css };
}

function bodyHasMaterial(body) {
  const props = [];
  const re = /(?:^|[;{])\s*(background(?:-image|-color)?|box-shadow|backdrop-filter|-webkit-backdrop-filter)\s*:\s*([^;{}]+)/gi;
  for (const m of body.matchAll(re)) {
    const value = m[2].replace(/!\s*important/gi, '').trim();
    if (!value) continue;
    if (/^(?:none|transparent|initial|unset|inherit|revert|0(?:px)?)$/i.test(value)) continue;
    props.push(m[1].toLowerCase() + ': ' + normalizeWs(value).slice(0, 80));
  }
  return { hasMaterial: props.length > 0, props };
}

function stripNotFunctions(selector) {
  let s = selector, prev;
  do {
    prev = s;
    s = s.replace(/:not\((?:[^()]|\([^()]*\))*\)/gi, '');
  } while (s !== prev);
  return s;
}

function walkFrontend(relPrefix = '') {
  const out = [];
  for (const name of readdirSync(resolve(frontendRoot, relPrefix), { withFileTypes: true })) {
    const rel = relPrefix ? relPrefix + '/' + name.name : name.name;
    if (name.isDirectory()) {
      if (name.name === 'data') continue;
      out.push(...walkFrontend(rel));
    } else if (name.isFile()) out.push(rel);
  }
  return out.sort();
}

function safeReadRepoFile(rel) {
  const abs = resolve(frontendRoot, rel);
  if (!abs.startsWith(frontendRoot + sep) && abs !== frontendRoot) fail('路径越界: ' + rel);
  return readUtf8(abs);
}

function maskHtmlStyleAndScript(html) {
  return html.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, m => m.replace(/[^\n]/g, ' '));
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { console.log(HELP); return; }

  if (!existsSync(frontendRoot)) fail('找不到 frontend 目录: ' + frontendRoot);

  // --json 只允许写仓库外，且默认 wx；先校验路径，避免任何仓库写入。
  let jsonAbs = null;
  if (opts.json) {
    jsonAbs = resolve(cwd, opts.json);
    const repoReal = existsSync(repoRoot) ? realpathSync(repoRoot) : repoRoot;
    let targetReal;
    try { targetReal = resolve(realpathSync(dirname(jsonAbs)), jsonAbs.split(/[\\/]/).pop()); }
    catch { targetReal = jsonAbs; } // 父目录不存在：必不在仓库内（下方仍按词法校验）
    const rel = relative(repoReal, targetReal);
    const lexicalRel = relative(repoRoot, jsonAbs);
    const inside = p => p === '' || (!p.startsWith('..' + sep) && p !== '..' && !isAbsolute(p));
    if (inside(rel) || inside(lexicalRel)) {
      fail('--json 拒绝写入仓库目录（脚本只读仓库）: ' + jsonAbs);
    }
    if (existsSync(jsonAbs) && !opts.overwrite) {
      fail('目标文件已存在，默认不覆盖（如确需覆盖请显式加 --overwrite）: ' + jsonAbs);
    }
  }

  const baseline = loadBaseline(opts.baseline);
  const maxImportant = opts.maxImportant == null ? baseline.important : opts.maxImportant;

  const errors = [];
  const warnings = [];
  const addError = (code, message) => errors.push(code + ': ' + message);
  const addWarning = (code, message) => warnings.push(code + ': ' + message);

  const relFiles = walkFrontend();
  const cssFiles = relFiles.filter(f => /\.css$/i.test(f));

  // ---------- 1. 逐文件扫描 ----------
  const css = {};
  const parsed = new Map();
  let totalBytes = 0, totalGzip = 0, totalLines = 0;
  let totalImportant = 0, totalShadows = 0, totalBackdrops = 0, totalLegacyInner = 0;

  for (const file of cssFiles) {
    const raw = safeReadRepoFile(file);
    const code = stripCommentsPreserveLines(raw);
    const parsedCss = parseCss(file, raw);
    parsed.set(file, parsedCss);
    const innerRefs = [];
    code.split('\n').forEach((lineText, i) => {
      if (/var\(\s*--pearl-l2-inner-[\w-]+/.test(lineText)) {
        innerRefs.push({ file, line: i + 1, text: normalizeWs(lineText).slice(0, 160) });
      }
    });
    const data = {
      bytes: Buffer.byteLength(raw),
      gzip: zlib.gzipSync(raw).length,
      lines: raw.split(/\r?\n/).length,
      important: count(code, /!\s*important\b/gi),
      shadows: count(code, /(?<!-)box-shadow\s*:/gi),
      backdrops: count(code, /(?<!-)backdrop-filter\s*:/gi),
      legacyInner: count(code, /var\(\s*--pearl-l2-inner-[\w-]+/g),
      legacyInnerRefs: innerRefs,
    };
    css[file] = data;
    totalBytes += data.bytes; totalGzip += data.gzip; totalLines += data.lines;
    totalImportant += data.important; totalShadows += data.shadows;
    totalBackdrops += data.backdrops; totalLegacyInner += data.legacyInner;
  }

  const summary = {
    cssFiles: cssFiles.length,
    bytes: totalBytes,
    gzip: totalGzip,
    lines: totalLines,
    important: totalImportant,
    shadows: totalShadows,
    backdrops: totalBackdrops,
    legacyInner: totalLegacyInner,
  };

  // ---------- 2. !important 预算 ----------
  const perFile = [];
  const increasedFiles = [];
  const newFilesWithImportant = [];
  for (const file of cssFiles) {
    const actual = css[file].important;
    const inExternalBaseline = Object.prototype.hasOwnProperty.call(baseline.css, file);
    const inBuiltinBaseline = Object.prototype.hasOwnProperty.call(BUILTIN_BASELINE.css, file);
    // 外部基线若只覆盖部分文件（例如旧版 docs/glass/baseline.json 只登记 3 个文件），
    // 未登记文件退回内置 54b85d3 分文件预算；两边都没有的新文件预算为 0。
    const base = inExternalBaseline
      ? baseline.css[file]
      : (inBuiltinBaseline ? BUILTIN_BASELINE.css[file] : 0);
    const delta = actual - base;
    const pass = actual <= base;
    perFile.push({
      file, actual, baseline: base, delta, pass, inBaseline: inExternalBaseline,
      budgetSource: inExternalBaseline ? baseline.source : (inBuiltinBaseline ? BUILTIN_BASELINE.source : 'implicit-zero'),
    });
    if (!pass) {
      if (!inExternalBaseline && !inBuiltinBaseline) {
        newFilesWithImportant.push({ file, actual });
        addError('important-budget', `新增 CSS 文件 ${file} 含 ${actual} 个 !important（基线未登记，预算 0）`);
      } else {
        increasedFiles.push({ file, actual, baseline: base, delta });
        addError('important-budget', `${file} !important 增加: ${actual} > 基线 ${base} (+${delta})`);
      }
    }
  }
  const totalDelta = totalImportant - baseline.important;
  if (totalImportant > maxImportant) {
    addError('important-total', `全站 !important 总量 ${totalImportant} > 上限 ${maxImportant}（基线 ${baseline.important}，+${totalDelta}）`);
  }
  const targetMet = totalImportant <= IMPORTANT_TARGET;
  if (!targetMet) {
    addWarning('important-target', `任务书建议目标 <= ${IMPORTANT_TARGET}，当前 ${totalImportant}（尚余 ${totalImportant - IMPORTANT_TARGET} 处；仅提示，不判失败）`);
  }
  const importantBudgetPass = increasedFiles.length === 0 && newFilesWithImportant.length === 0 && totalImportant <= maxImportant;

  // ---------- 3. 共享文件零 !important ----------
  const sharedZero = {};
  const sharedViolations = [];
  for (const file of ['pearl.css', 'controls.css']) {
    const actual = css[file] ? css[file].important : null;
    sharedZero[file] = actual;
    if (actual == null) addError('shared-zero', `缺少共享样式文件 ${file}`);
    else if (actual !== 0) {
      sharedViolations.push({ file, important: actual });
      addError('shared-zero', `${file} 必须 0 个 !important，当前 ${actual}`);
    }
  }
  const sharedZeroPass = sharedViolations.length === 0 && sharedZero['pearl.css'] === 0 && sharedZero['controls.css'] === 0;

  // ---------- 4. --pearl-* 变量定义 / 引用 ----------
  const pearlDefs = new Map();
  const pearlRefs = new Map();
  for (const file of cssFiles) {
    const code = stripCommentsPreserveLines(safeReadRepoFile(file));
    for (const m of code.matchAll(/(--pearl-[\w-]+)\s*:/g)) {
      if (!pearlDefs.has(m[1])) pearlDefs.set(m[1], new Set());
      pearlDefs.get(m[1]).add(file);
    }
    code.split('\n').forEach((lineText, i) => {
      for (const m of lineText.matchAll(/var\(\s*(--pearl-[\w-]+)/g)) {
        const name = m[1];
        if (!pearlRefs.has(name)) pearlRefs.set(name, []);
        pearlRefs.get(name).push({ file, line: i + 1 });
      }
    });
  }
  const unresolved = [];
  for (const [name, refs] of [...pearlRefs].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (pearlDefs.has(name)) continue;
    const runtimeNote = KNOWN_RUNTIME_PEARL_VARS.get(name) || null;
    const isLegacyInner = INNER_VAR_RE.test(name);
    unresolved.push({
      name,
      count: refs.length,
      legacyInner: isLegacyInner,
      runtimeKnown: !!runtimeNote,
      runtimeNote,
      refs,
    });
  }
  for (const item of unresolved) {
    if (item.runtimeKnown) continue;
    if (item.legacyInner) continue; // 由 legacyInner 汇总报错，避免重复
    addError('undefined-pearl-var', `${item.name} 未在 frontend CSS 中定义，被引用 ${item.count} 次: ` +
      item.refs.slice(0, 6).map(r => `${r.file}:${r.line}`).join(', ') + (item.count > 6 ? ` …(+${item.count - 6})` : ''));
  }
  const innerByVar = {};
  for (const item of unresolved) if (item.legacyInner) innerByVar[item.name] = item.count;
  if (totalLegacyInner > 0) {
    const locs = [];
    for (const file of cssFiles) for (const r of css[file].legacyInnerRefs) locs.push(`${file}:${r.line}`);
    addError('legacy-inner', `--pearl-l2-inner-* 未定义 inner 引用 ${totalLegacyInner} 处（` +
      Object.entries(innerByVar).map(([k, v]) => `${k} ${v}`).join(' + ') + `）: ` +
      locs.slice(0, 8).join(', ') + (locs.length > 8 ? ` …(+${locs.length - 8})` : ''));
  }
  const unresolvedNonRuntime = unresolved.filter(x => !x.runtimeKnown);
  const pearlVariablesPass = unresolvedNonRuntime.length === 0;

  // ---------- 5. 规则级检查：toolbar / @layer / 页面专属覆盖 / 重复选择器 ----------
  const toolbarViolations = [];
  const toolbarExplicitAllowed = [];
  const toolbarWrapperScoped = [];
  const toolbarBare = [];
  const atLayers = [];
  const pageScopedAll = [];
  const pageMaterialOverrides = [];
  const duplicateReport = {};

  for (const file of cssFiles) {
    const { rules, atRules } = parsed.get(file);
    for (const at of atRules) {
      if (/^@layer\b/i.test(at.prelude)) atLayers.push(at);
    }
    const selectorOccurrences = new Map(); // key: context + '::' + selector
    for (const rule of rules) {
      if (rule.inKeyframes) continue;
      if (rule.contexts.some(c => /^@keyframes\b/i.test(c))) continue;

      // 重复选择器块（含 @ 上下文分组，故不同媒体查询不算重复）
      if (rule.selector && !rule.selector.startsWith('@')) {
        const key = rule.contexts.join(' | ') + '::' + rule.selector;
        if (!selectorOccurrences.has(key)) selectorOccurrences.set(key, { selector: rule.selector, contexts: rule.contexts, lines: [] });
        selectorOccurrences.get(key).lines.push(rule.line);
      }

      const entries = splitSelectorsWithOffsets(rule.preludeRaw);
      const material = bodyHasMaterial(rule.body);
      for (const entry of entries) {
        const sel = entry.text;
        const line = rule.line + entry.newlinesBefore;

        // 宽泛 .toolbar input[...]
        const mToolbar = /\.toolbar(?![-\w])/.exec(sel);
        if (mToolbar) {
          const after = sel.slice(mToolbar.index);
          const mInput = /\binput(?![-\w])/.exec(after);
          if (mInput) {
            const beforeInput = after.slice(0, mInput.index);
            const fromInput = after.slice(mInput.index);
            const rec = { file, line, selector: sel, contexts: rule.contexts };
            if (/\.(?:search-box|school-search-wrap|kb-search-shell)(?![-\w])/.test(beforeInput)) {
              toolbarWrapperScoped.push(rec);
            } else if (/\.xz-field(?![-\w])/.test(after)) {
              toolbarExplicitAllowed.push(rec);
            } else if (/^input\s*\[/.test(fromInput)) {
              toolbarViolations.push(rec);
            } else {
              toolbarBare.push(rec);
            }
          }
        }

        // 页面/弹窗专属的共享控件选择器
        const positive = stripNotFunctions(sel);
        const scopeMatch = /#[A-Za-z][\w-]*(?:Page|Dialog)(?![-\w])/.exec(positive);
        if (scopeMatch) {
          const clsRe = new RegExp('\\.(?:' + SHARED_CONTROL_CLASSES.join('|') + ')(?![-\\w])', 'g');
          const targets = [...new Set([...positive.matchAll(clsRe)].map(m => m[0].slice(1)))];
          if (targets.length) {
            const rec = {
              file, line, selector: sel, scope: scopeMatch[0], targets,
              contexts: rule.contexts, hasMaterial: material.hasMaterial, materialProps: material.props,
            };
            pageScopedAll.push(rec);
            if (material.hasMaterial) pageMaterialOverrides.push(rec);
          }
        }
      }
    }

    const dupGroups = [...selectorOccurrences.values()].filter(g => g.lines.length > 1);
    if (dupGroups.length) {
      const extraBlocks = dupGroups.reduce((n, g) => n + g.lines.length - 1, 0);
      duplicateReport[file] = {
        duplicateSelectorCount: dupGroups.length,
        extraBlocks,
        samples: dupGroups
          .sort((a, b) => b.lines.length - a.lines.length || a.lines[0] - b.lines[0])
          .slice(0, 8)
          .map(g => ({ selector: g.selector, contexts: g.contexts, lines: g.lines })),
      };
    }
  }

  for (const v of toolbarViolations) {
    addError('broad-toolbar-input', `${v.file}:${v.line} 仍有宽泛 .toolbar input[attr] 规则: ${v.selector}` +
      (v.contexts.length ? `（${v.contexts.join(' / ')}）` : ''));
  }
  const toolbarPass = toolbarViolations.length === 0;

  for (const at of atLayers) addError('new-at-layer', `${at.file}:${at.line} 出现新 @layer: ${at.prelude}`);
  const atLayerPass = atLayers.length === 0;

  // 页面专属：材质覆盖 + 原 check.mjs 三类 #studyPage 选择器（即使仅布局）
  const pageViolations = [];
  for (const rec of pageMaterialOverrides) {
    pageViolations.push(rec);
    addError('page-specific-material', `${rec.file}:${rec.line} 页面/弹窗专属材质覆盖 (${rec.scope} → ${rec.targets.map(t => '.' + t).join(', ')}): ${rec.selector}；` +
      `声明: ${rec.materialProps.join('; ')}`);
  }
  for (const rec of pageScopedAll) {
    if (pageViolations.includes(rec)) continue;
    if (rec.scope !== '#studyPage') continue;
    const legacyHit = rec.targets.filter(t => LEGACY_STUDY_CONTROLS.includes(t));
    if (!legacyHit.length) continue;
    pageViolations.push(rec);
    addError('page-specific-override', `${rec.file}:${rec.line} #studyPage 仍覆盖共享控件 ${legacyHit.map(t => '.' + t).join(', ')}: ${rec.selector}`);
  }
  const pagePass = pageViolations.length === 0;

  // ---------- 6. data-glass 标记统计 ----------
  const markerFiles = {};
  const markerOtherFiles = {};
  const dynamicMarkerSites = [];
  const literalTagRes = [
    /data-glass\s*=\s*["']([1-4])["']/g,
    /dataset\.glass\s*=\s*["']([1-4])["']/g,
    /setAttribute\(\s*["']data-glass["']\s*,\s*["']([1-4])["']\s*\)/g,
  ];
  const levelRe = /data-glass|dataset\.glass|setAttribute\(\s*["']data-glass["']/g;

  const candidateMarkerFiles = relFiles.filter(f => /\.(?:html?|m?js)$/i.test(f));
  for (const file of candidateMarkerFiles) {
    let text = safeReadRepoFile(file);
    if (/\.html?$/i.test(file)) text = maskHtmlStyleAndScript(text);
    if (!/data-glass|dataset\.glass/.test(text)) continue;
    const levels = [0, 0, 0, 0];
    let matched = 0;
    for (const re of literalTagRes) {
      re.lastIndex = 0;
      for (const m of text.matchAll(re)) {
        levels[Number(m[1]) - 1]++;
        matched++;
      }
    }
    const allSites = count(text, levelRe);
    const entry = { L1: levels[0], L2: levels[1], L3: levels[2], L4: levels[3], total: levels.reduce((a, b) => a + b, 0), sites: allSites };
    if (MARKER_PRIMARY_FILES.includes(file)) markerFiles[file] = entry;
    else if (entry.sites > 0) markerOtherFiles[file] = entry;
    // 动态/非字面量写法定位（例如 data-glass="${level}"）
    text.split('\n').forEach((lineText, i) => {
      if (!/data-glass|dataset\.glass/.test(lineText)) return;
      const hasLiteral = literalTagRes.some(re => { re.lastIndex = 0; return re.test(lineText); });
      if (!hasLiteral) dynamicMarkerSites.push({ file, line: i + 1, text: normalizeWs(lineText).slice(0, 140) });
    });
  }
  for (const file of MARKER_PRIMARY_FILES) {
    if (!markerFiles[file]) markerFiles[file] = { L1: 0, L2: 0, L3: 0, L4: 0, total: 0, sites: 0 };
  }
  const markerTotal = Object.values(markerFiles).reduce((n, e) => n + e.total, 0);
  const markerSites = Object.values(markerFiles).reduce((n, e) => n + e.sites, 0);
  if (markerSites !== markerTotal) {
    addWarning('data-glass-unclassified', `标记来源中有 ${markerSites - markerTotal} 处非字面量/未归类 data-glass 写法，见 dataGlassMarkers.dynamicSites`);
  }

  // ---------- 7. 汇总报告 ----------
  const strictFail = errors.length > 0;
  const report = {
    tool: 'docs/glass/css-rules-check.mjs',
    generatedAt: new Date().toISOString(),
    staticOnly: true,
    note: '只读静态启发式检查；计数为源码声明数（不是同屏绘制层数），不能替代 DOM 采集、计算样式与浏览器验收。',
    invocation: {
      cwd,
      repoRoot,
      frontendRoot,
      strict: opts.strict,
      json: jsonAbs,
      overwrite: opts.overwrite,
    },
    budget: {
      baselineSource: baseline.source,
      baselineImportant: baseline.important,
      maxImportant,
      targetImportant: IMPORTANT_TARGET,
      actualImportant: totalImportant,
      deltaVsBaseline: totalDelta,
      remainingToBaseline: baseline.important - totalImportant,
      remainingToTarget: IMPORTANT_TARGET - totalImportant,
      targetMet,
    },
    summary,
    css,
    checks: {
      importantBudget: {
        pass: importantBudgetPass,
        perFile,
        increasedFiles,
        newFilesWithImportant,
      },
      sharedFilesZeroImportant: {
        pass: sharedZeroPass,
        files: sharedZero,
        violations: sharedViolations,
      },
      legacyInner: {
        pass: totalLegacyInner === 0,
        total: totalLegacyInner,
        byVariable: innerByVar,
        refs: cssFiles.flatMap(f => css[f].legacyInnerRefs),
      },
      pearlVariables: {
        pass: pearlVariablesPass,
        definitionCount: pearlDefs.size,
        referenceCount: [...pearlRefs.values()].reduce((n, a) => n + a.length, 0),
        unresolved,
        runtimeAllowlist: [...KNOWN_RUNTIME_PEARL_VARS].map(([name, note]) => ({ name, note })),
      },
      broadToolbarInput: {
        pass: toolbarPass,
        violationCount: toolbarViolations.length,
        violations: toolbarViolations,
        explicitXzFieldExceptions: toolbarExplicitAllowed,
        wrapperScopedResets: toolbarWrapperScoped,
        bareToolbarInputInfo: toolbarBare,
      },
      atLayers: {
        pass: atLayerPass,
        count: atLayers.length,
        occurrences: atLayers,
      },
      pageSpecificOverrides: {
        pass: pagePass,
        violations: pageViolations,
        materialOverrideCount: pageMaterialOverrides.length,
        scopedSharedControlCount: pageScopedAll.length,
        scopedSharedControls: pageScopedAll,
      },
      dataGlassMarkers: {
        pass: true,
        primaryFiles: markerFiles,
        literalTotal: markerTotal,
        siteTotal: markerSites,
        otherFiles: markerOtherFiles,
        dynamicSites: dynamicMarkerSites,
        note: '按源码字面量计数；模板会重复生成，不能用 44 当作运行时组件覆盖率。DOM 覆盖需另行采集。',
      },
      duplicateSelectors: {
        reportOnly: true,
        note: '同文件、同 @ 上下文下完全相同的选择器块；仅报告，不计入门禁。',
        files: duplicateReport,
      },
    },
    errors,
    warnings,
    strictWouldFail: strictFail,
    exitCode: opts.strict && strictFail ? 1 : 0,
  };

  if (jsonAbs) {
    const dir = dirname(jsonAbs);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    const json = JSON.stringify(report, null, 2) + '\n';
    writeFileSync(jsonAbs, json, { encoding: 'utf8', flag: opts.overwrite ? 'w' : 'wx' });
  }
  console.log(JSON.stringify(report, null, 2));
  if (opts.strict && strictFail) process.exitCode = 1;
}

try {
  main();
} catch (err) {
  if (err && err.cli) {
    console.error('css-rules-check: ' + err.message);
    process.exitCode = 2;
  } else {
    throw err;
  }
}
