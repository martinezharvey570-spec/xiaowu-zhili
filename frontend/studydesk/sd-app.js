
/* ================= 多学科可扩展注册表 ================= */
const SUBJECTS = window.SD_SUBJECTS || (window.SD_SUBJECTS = []);
let storageWarning=false;
function warnStorage(){
 if(storageWarning)return;storageWarning=true;
 setTimeout(()=>showToast('浏览器无法保存进度，请允许网站存储或导出进度备份'),100);
}
const deskStorage={
 getItem(k){try{return localStorage.getItem(k)}catch(e){warnStorage();return null}},
 setItem(k,v){try{localStorage.setItem(k,v);return true}catch(e){warnStorage();return false}},
 removeItem(k){try{localStorage.removeItem(k);return true}catch(e){warnStorage();return false}}
};
const STORAGE_KEY = 'studydesk_records_v1';
function normalizePageSize(v) { return ['all', '20', '50', '100'].includes(String(v)) ? String(v) : 'all'; }
function getEffectivePageSize(totalLen) {
  if (state.pageSize === 'all') return Math.max(1, totalLen || 1);
  return Math.max(1, parseInt(state.pageSize, 10) || 50);
}
const SORT_LABELS = {
  default: '默认顺序',
  levelAsc: '由易到难',
  typeGroup: '按题型归类',
  todoFirst: '未掌握优先',
  freqFirst: '重点优先'
};

const isMobileInit = window.innerWidth < 768;
const savedDeskMode = deskStorage.getItem('sd_mode_desk');
const savedMobMode = deskStorage.getItem('sd_mode_mob');

let allRecords = {};
try { const parsedRec = JSON.parse(deskStorage.getItem(STORAGE_KEY) || '{}'); if (parsedRec && typeof parsedRec === 'object' && !Array.isArray(parsedRec)) allRecords = parsedRec; } catch (_) { allRecords = {}; }
function getSubjRec(sid) {
  if (!allRecords[sid]) {
    allRecords[sid] = { done: {}, fav: {}, userAns: {}, userReasons: {}, manualWrong: {}, paperStates: {}, wrongMeta: {}, practiceSessions: [], lastQid: '', lastChapter: 'all' };
  }
  const r = allRecords[sid];
  if(!r.done)r.done={};if(!r.userAns)r.userAns={};if(!r.fav)r.fav={};if (!r.userReasons) r.userReasons = {};
  if (!r.manualWrong) r.manualWrong = {};
  if (!r.paperStates) r.paperStates = {};
  if (!r.wrongMeta || typeof r.wrongMeta !== 'object') r.wrongMeta = {};
  if (!Array.isArray(r.practiceSessions)) r.practiceSessions = [];
  return r;
}
let lastRecordJSON=deskStorage.getItem(STORAGE_KEY);
window.__sdSyncLastRecordJSON = raw => { lastRecordJSON = raw; };
function saveRecords() {
 const json=JSON.stringify(allRecords);
 if(deskStorage.setItem(STORAGE_KEY,json)){lastRecordJSON=json;return true}
 return false;
}

function normalizeDensity(d) { return d === 'comfortable' ? 'balanced' : (d || 'balanced'); }

const WRONG_CAUSES = { concept: '概念不清', calc: '计算失误', read: '审题偏差', memory: '记忆混淆', other: '其他' };
const state = {
  subjectId: deskStorage.getItem('sd_subject') || (SUBJECTS.some(s => s.id === 'phys_c2') ? 'phys_c2' : (SUBJECTS[0] ? SUBJECTS[0].id : '')),
  scopeFilter: 'all',
  kbScopeFilter: 'all',
  view: 'overview',
  chapter: 'all',
  kbChapterId: '',
  studyMode: isMobileInit ? (savedMobMode || 'focus') : (savedDeskMode || 'quiz'),
  splitLayout: deskStorage.getItem('sd_split') || 'split',
  globalMode: false,
  focusIdx: 0,
  page: 0,
  activeSubMap: {},
  sidebarCollapsed: deskStorage.getItem('sd_side') === '1',
  theme: deskStorage.getItem('sd_theme') || 'paper',
  size: deskStorage.getItem('sd_size') || 'md',
  density: normalizeDensity(deskStorage.getItem('sd_density') || 'balanced'),
  pageSize: normalizePageSize(deskStorage.getItem('sd_pagesize') || '20'),
  sortMode: deskStorage.getItem('sd_sort') || 'default',
  freqFilter: [],
  levelFilter: [],
  typeFilter: [],
  statusFilter: 'all',
  wrongScope: 'all',
  wrongCauseFilter: 'all',
  sessionIds: null,
  sessionStartAt: Date.now(),
  searchKw: '',
  kbSearchKw: '',
  kbExpandMode: deskStorage.getItem('sd_kb_expand') || 'compact',
  kbWidth: deskStorage.getItem('sd_kb_width') || 'wide',
  kbLayout: deskStorage.getItem('sd_kb_layout') || 'dual',
  kbTabMap: {},
  openMap: {},
  subOpenMap: {}
};

const __catalogCache = new Map();
const __catalogLoads = new Map();
const __catalogHashById = new Map();
const __kbLoads = new Map();
const __kbFetchLoads = new Map();
const __kbParsedCache = new Map();
const __searchCache = new Map();
const __searchLoads = new Map();
const __searchHashById = new Map();
const __searchShardLoads = new Map();
const __searchProgressMap = new Map();
const __searchUiPending = new Map();
const __localSearchCache = new Map();
const __qBlockLoads = new Map();
let __kbPrefetchDone = new Set();
let __qbPrefetchDone = new Set();
function __canPrefetchLowCost() {
  try {
    const c = navigator.connection;
    if (c && (c.saveData || c.effectiveType === 'slow-2g' || c.effectiveType === '2g')) return false;
  } catch (e) {}
  return true;
}
function __scheduleIdleTask(fn, delayMs) {
  if (!__canPrefetchLowCost()) return;
  const run = () => { try { fn(); } catch (e) {} };
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 2000 });
  else setTimeout(run, delayMs || 500);
}
let __searchIdSetCache = null;
let __kbRenderLoadingKey = '';
let __bankPendingKey = '';
let __bankPendingSig = '';
const __APP_T0 = Date.now();
let __contentAttemptSeq = 0;
let __attemptMeta = null;
let __sdInContinuation = 0;
let __shellReadyAt = 0;
let __firstBootAttempt = true;
function __startAttempt(hint, t0) {
 if (__sdInContinuation) return __attemptMeta;
 __contentAttemptSeq++;
 const now = Date.now();
 const meta = { id: 'a' + __contentAttemptSeq, seq: __contentAttemptSeq, page: hint || '', startedAt: t0 || now, marks: {}, emitted: false };
 if (__shellReadyAt) meta.marks.shell = 0;
 try { if (state && state.subjectId && __catalogCache.has(state.subjectId)) meta.marks.catalog = 0; } catch (e) {}
 __attemptMeta = meta;
 return meta;
}
function __attemptMark(key, ts) {
 if (!__attemptMeta || __attemptMeta.emitted || __attemptMeta.marks[key] !== undefined) return;
 __attemptMeta.marks[key] = Math.max(0, (ts || Date.now()) - __attemptMeta.startedAt);
}
function __continueAttempt(fn) {
 __sdInContinuation++;
 try { return fn(); } finally { __sdInContinuation--; }
}
function __scheduleContentReady(page, result) {
 const meta = __attemptMeta;
 if (!meta || meta.emitted) return;
 meta.page = page;
 if (meta.marks.targetData === undefined) __attemptMark('targetData');
 __attemptMark('render');
 const id = meta.id;
 const tryFire = () => {
  if (!__attemptMeta || __attemptMeta !== meta || __attemptMeta.id !== id || meta.emitted) return;
  if (!window.__sdShellReady && page !== 'error') { setTimeout(tryFire, 20); return; }
  meta.emitted = true;
  if (meta.marks.shell === undefined) __attemptMark('shell');
  if (meta.marks.catalog === undefined) __attemptMark('catalog');
  if (meta.marks.render === undefined) __attemptMark('render');
  if (meta.marks.targetData === undefined) __attemptMark('targetData');
  const now = Date.now() - meta.startedAt;
  const timings = {
   shell: Math.max(0, meta.marks.shell || 0),
   catalog: Math.max(0, meta.marks.catalog || 0),
   targetData: Math.max(0, meta.marks.targetData || 0),
   render: Math.max(0, meta.marks.render || 0),
   firstInteractive: Math.max(0, now),
   sync: null
  };
  __postHost({ type: 'sd-content-ready', page: meta.page, attemptId: meta.id, seq: meta.seq, timings, result: result || 'ok' });
 };
 let fired = false;
 const once = () => { if (fired) return; fired = true; tryFire(); };
 try { if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(once, 0)); } catch (e) {}
 setTimeout(once, 60);
}
function __isMetaQuestion(q) { return !!(q && q.__mq); }
function __resolveQuestionObj(s, q) {
  if (!q || !q.__mq || !s) return q;
  const idx = s.__qIndexById && s.__qIndexById.get(q.id);
  const full = idx !== undefined && s.questions ? s.questions[idx] : null;
  return full && !full.__mq ? full : q;
}
function __questionLoadedById(sid, qid) {
  const s = SUBJECTS.find(x => x.id === sid);
  if (!s) return null;
  const idx = s.__qIndexById && s.__qIndexById.get(qid);
  const q = idx !== undefined && Array.isArray(s.questions) ? s.questions[idx] : (Array.isArray(s.questions) ? s.questions.find(x => x.id === qid) : null);
  return q && !q.__mq ? q : null;
}
function __neededBlocksForQuestions(qs) {
  const set = new Set();
  for (const q of (qs || [])) {
    if (q && q.__mq && q.block) set.add(q.block);
  }
  return Array.from(set);
}
function __qBlockInfo(sid, blockId) {
  const meta = __subjectManifest && __subjectManifest.subjects.find(m => m.id === sid);
  const minfo = meta && meta.qb && meta.qb[blockId];
  if (minfo && typeof minfo.path === 'string' && /^data\/questions\/[A-Za-z0-9_.-]+\.json$/.test(minfo.path)) return minfo;
  const cat = __catalogCache.get(sid);
  const cinfo = cat && cat.questionBlocks && cat.questionBlocks[blockId];
  if (cinfo && typeof cinfo.path === 'string' && /^data\/questions\/[A-Za-z0-9_.-]+\.json$/.test(cinfo.path)) return cinfo;
  const s = SUBJECTS.find(x => x.id === sid);
  if (s && s.__qBlockPaths && s.__qBlockPaths[blockId]) return s.__qBlockPaths[blockId];
  return null;
}
function loadQuestionBlock(sid, blockId) {
  const s0 = SUBJECTS.find(x => x.id === sid);
  if (!s0) return Promise.reject(new Error('未知学科 ' + sid));
  if (!__subjectManifest) return Promise.resolve(); // 兼容全科包：题目已完整在内存
  if (s0.__qBlocksLoaded && s0.__qBlocksLoaded.has(blockId)) return Promise.resolve();
  const key = sid + '::' + blockId;
  if (__qBlockLoads.has(key)) return __qBlockLoads.get(key);
  const pr = (async () => {
    let refreshed = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      const info = __qBlockInfo(sid, blockId);
      if (!info || !info.path) throw new Error('缺少题块路径: ' + blockId);
      try {
        const data = await __fetchJsonWithTimeout(info.path, { cache: 'force-cache' }, __KB_TIMEOUT_MS, '题库题块');
        if (!data || typeof data !== 'object' || data.id !== sid || data.block !== blockId || !Array.isArray(data.questions)) {
          throw new Error('题库题块数据校验失败: ' + blockId);
        }
        const s = SUBJECTS.find(x => x.id === sid);
        if (!s) throw new Error('学科已切换');
        if (!Array.isArray(s.questions)) s.questions = [];
        if (!s.__qIndexById) {
          const map = new Map();
          s.questions.forEach((q, i) => { if (q && q.id !== undefined) map.set(q.id, i); });
          s.__qIndexById = map;
        }
        for (const fullQ of data.questions) {
          if (!fullQ || typeof fullQ.id !== 'string') continue;
          const idx = s.__qIndexById.get(fullQ.id);
          if (idx === undefined || !s.questions[idx]) continue;
          s.questions[idx] = fullQ;
        }
        if ((s.questions || []).some(q => q && q.__mq && q.block === blockId)) throw new Error('题库题块数据不完整: ' + blockId);
        if (!(s.__qBlocksLoaded instanceof Set)) s.__qBlocksLoaded = new Set();
        s.__qBlocksLoaded.add(blockId);
        __attemptMark('targetData');
        return data;
      } catch (e) {
        if (__isCancelError(e)) throw e;
        if (!refreshed && await __refreshManifestForStaleFile()) { refreshed = true; continue; }
        throw e;
      }
    }
    throw new Error('题库题块加载失败: ' + blockId);
  })();
  __qBlockLoads.set(key, pr);
  return pr.finally(() => { __qBlockLoads.delete(key); });
}
function loadQuestionBlocks(sid, blockIds) {
  const ids = Array.from(new Set((blockIds || []).filter(Boolean)));
  if (!ids.length) return Promise.resolve();
  return Promise.all(ids.map(id => loadQuestionBlock(sid, id)));
}
function curSubject() { return SUBJECTS.find(s => s.id === state.subjectId) || SUBJECTS[0]; }
function subjectHasKb(s) {
  if (!s) return false;
  if (s.knowledgeBase && s.knowledgeBase.length) return true;
  if (s.__stub) {
    const cat = __catalogCache.get(s.id);
    return !!(cat && cat.knowledgeBase && cat.knowledgeBase.length);
  }
  return false;
}
/* 章节对象是否已加载完整正文：目录/题库单科文件里的大纲章节带 path，真正按章加载后的完整对象/兼容包完整对象没有 path */
function __kbChapterIsLoaded(ch) {
  return !!(ch && typeof ch === 'object' && !ch.path && Array.isArray(ch.sections));
}
function __kbChapterById(s, id) {
  return s && Array.isArray(s.knowledgeBase) ? s.knowledgeBase.find(c => c.id === id) || null : null;
}
function __kbOutlineFromCatalogChapter(c) {
  const out = { id: c.id, title: c.title, num: c.num };
  if (c.practiceChapter !== undefined) out.practiceChapter = c.practiceChapter;
  if (c.scope !== undefined) out.scope = c.scope;
  if (c.examLevel !== undefined) out.examLevel = c.examLevel;
  if (c.path !== undefined) out.path = c.path;
  if (c.hash !== undefined) out.hash = c.hash;
  if (c.bytes !== undefined) out.bytes = c.bytes;
  out.sections = (c.sections || []).map(z => {
    const sec = {};
    if (z.title !== undefined) sec.title = z.title;
    if (z.k !== undefined) sec.k = z.k;
    if (z.name !== undefined) sec.name = z.name;
    if (z.qid !== undefined) sec.qid = z.qid;
    if (z.scope !== undefined) sec.scope = z.scope;
    if (z.pageRef !== undefined) sec.pageRef = z.pageRef;
    return sec;
  });
  return out;
}
function __applyCatalogOutlineToStub(s, cat) {
  if (!s || !s.__stub || !cat) return;
  if (Array.isArray(cat.knowledgeBase)) {
    const loaded = new Map();
    (s.knowledgeBase || []).forEach(ch => { if (__kbChapterIsLoaded(ch)) loaded.set(ch.id, ch); });
    s.knowledgeBase = cat.knowledgeBase.map(c => loaded.get(c.id) || __kbOutlineFromCatalogChapter(c));
  }
  if (Array.isArray(cat.chapters)) s.chapters = cat.chapters.slice();
  if (Array.isArray(cat.types)) s.types = cat.types.slice();
  if (cat.examBlueprint !== undefined) s.examBlueprint = cat.examBlueprint;
  const oldQ = new Map();
  (s.questions || []).forEach(q => { if (q && q.id !== undefined) oldQ.set(q.id, q); });
  const qs = (Array.isArray(cat.questions) ? cat.questions : []).map(qm => {
    const prev = oldQ.get(qm.id);
    if (prev && !prev.__mq) return prev;
    return Object.assign({ __mq: 1 }, qm);
  });
  s.questions = qs;
  const idx = new Map();
  qs.forEach((q, i) => { idx.set(q.id, i); });
  s.__qIndexById = idx;
  if (!(s.__qBlocksLoaded instanceof Set)) s.__qBlocksLoaded = new Set();
  s.__qBlockPaths = (cat.questionBlocks && typeof cat.questionBlocks === 'object') ? cat.questionBlocks : (s.__qBlockPaths || {});
  s.__metaReady = true;
}
/* 目录判题/统计：与原完整学科 isChoiceQuestion / isChoiceRight / isQuestionWrong 同义 */
function __catQuestionIsChoice(q) { return !!(q && typeof q.a === 'string' && q.a); }
function __catChoiceRight(q, picked) { return !!picked && normChoiceLetters(picked) === q.a; }
function __catalogGradingOk(cat) { return !!(cat && cat.grading === 1 && cat.schema >= 2 && Array.isArray(cat.questions)); }
function __catIsWrong(q, rec) {
  if (rec && rec.manualWrong && rec.manualWrong[q.id]) return true;
  if (rec && rec.done && rec.done[q.id]) return false;
  const picked = rec && rec.userAns && rec.userAns[q.id];
  if (!picked || !__catQuestionIsChoice(q)) return false;
  if (q.type === '多选' && !(state.openMap && state.openMap[q.id] === true) && state.studyMode !== 'study') return false;
  return !__catChoiceRight(q, picked);
}
function __catalogStats(cat, rec) {
  const questions = (cat && cat.questions) || [];
  rec = rec || {};
  const total = questions.length;
  const gradingOk = __catalogGradingOk(cat);
  const got = questions.filter(q => rec.done && rec.done[q.id]).length;
  const favCnt = questions.filter(q => rec.fav && rec.fav[q.id]).length;
  let chosen = 0, ok = 0, wrongCnt = null;
  if (gradingOk) {
    wrongCnt = 0;
    for (const q of questions) {
      const picked = rec.userAns && rec.userAns[q.id];
      if (__catQuestionIsChoice(q) && picked) {
        chosen++;
        if (__catChoiceRight(q, picked)) ok++;
      }
      if (__catIsWrong(q, rec)) wrongCnt++;
    }
  }
  return { total, got, chosen, ok, wrongCnt, favCnt, gradingOk, pc: total ? Math.round(100 * got / total) : 0 };
}
function curRec() { return getSubjRec(curSubject().id); }
function resetPracticeClock(clearSessionOnly) { state.sessionStartAt = Date.now(); if (clearSessionOnly !== false) state.sessionIds = null; }
function isMobile() { return window.innerWidth < 768; }
function isSplitActive() { return window.innerWidth >= 960 && state.splitLayout === 'split'; }
function isPaperChapter(ch) { return !!(ch && /^综合练习卷/.test(ch)); }
function formatPaperShort(ch) { if(isPaperChapter(ch))return paperName(ch);
  if (!ch) return '';
  const normDot = s => String(s || '').replace(/\s*[·•‧・]\s*/g, ' · ').trim();
  const m = ch.match(/^【([^】]+)】.*（([^）]+)）$/);
  if (m) return `${normDot(m[1])} · ${normDot(m[2])}`;
  return normDot(ch.replace(/^【([^】]+)】/, '$1 · '));
}

const CHOICE_LETTERS = ['A','B','C','D','E','F','G','H'];
function normChoiceLetters(s) { return Array.from(new Set(String(s || '').toUpperCase().replace(/[^A-H]/g, '').split(''))).sort().join(''); }
function isMultiChoice(q) { return !!(q && q.type === '多选'); }
function choiceAnswerNorm(q) {
  if (q && q.__mq) return String(q.a || '').trim();
  return isMultiChoice(q) ? normChoiceLetters(q.answer) : String(q.answer || '').trim().charAt(0).toUpperCase();
}
function isChoiceRight(q, picked) { return !!picked && normChoiceLetters(picked) === choiceAnswerNorm(q); }
function isChoiceQuestion(q) {
  if (!q) return false;
  if (q.__mq) return typeof q.a === 'string' && q.a.length > 0;
  const t = q.type;
  if (['单选','选择题','辨析题','判断','多选'].indexOf(t) < 0) return false;
  if (!(Array.isArray(q.options) && q.options.length >= 2 && q.options[0].trim().startsWith('A'))) return false;
  if (t === '多选') return /^[A-H]{1,8}$/.test(normChoiceLetters(q.answer));
  const pureAns = (q.answer || '').trim().charAt(0).toUpperCase();
  return CHOICE_LETTERS.includes(pureAns);
}
function isQuestionWrong(q, rec) {
  if (rec.manualWrong && rec.manualWrong[q.id]) return true;
  if (rec.done && rec.done[q.id]) return false;
  const picked = rec.userAns[q.id];
  if (!picked || !isChoiceQuestion(q)) return false;
  if (isMultiChoice(q) && !(state.openMap && state.openMap[q.id] === true) && state.studyMode !== 'study') return false;
  return !isChoiceRight(q, picked);
}
function getSubjectTypes(s) {
  if (Array.isArray(s.types) && s.types.length) return s.types;
  const seen = [];
  s.questions.forEach(q => { if (q.type && !seen.includes(q.type)) seen.push(q.type); });
  return seen;
}

const SECTION_CN_NUMS = ['一', '二', '三', '四', '五', '六'];
function getPaperSectionMeta(type, entries) {
  const cnMap = {
    '判断': { ord: '一', short: '判断', hint: '判断正误并简述原因' },
    '简答': { ord: '二', short: '简答', hint: '阐述原理与应用' },
    '实验题': { ord: '三', short: '实验', hint: '实验原理与误差分析' },
    '计算题': { ord: '四', short: '计算', hint: '写清公式、代入与单位' },
    '单选': { ord: '一', short: '单选', hint: '单项选择题' },
    '多选': { ord: '一', short: '多选', hint: '多项选择题' },
    '填空': { ord: '二', short: '填空', hint: '填写关键字或程序输出' },
    '阅读程序写执行结果': { ord: '三', short: '读程', hint: '逐行阅读程序并写出输出结果' },
    '程序填空题': { ord: '四', short: '填空', hint: '补全程序缺失的关键代码' },
    '设计题': { ord: '五', short: '设计', hint: '面向对象类/接口设计，不涉及算法' },
    '编程题': { ord: '六', short: '编程', hint: '手写规范完整的 Java 代码' }
  };
  const meta = cnMap[type] || { ord: '', short: type, hint: '' };
  const title = meta.ord ? `${meta.ord}、${type}` : type;
  let sub = meta.hint;
  if (Array.isArray(entries) && entries.length) {
    const pts = entries.reduce((acc, e) => acc + (parseInt(e.q.score || '0', 10) || 0), 0);
    sub = `共 ${entries.length} 题${pts ? ` · 共 ${pts} 分` : ''}${meta.hint ? ` · ${meta.hint}` : ''}`;
  }
  return { title, short: meta.short, sub };
}

function railSubjShort(s) {
  if (!s) return '';
  return s.shortName || s.name;
}
const PRIMARY_SUBJECT_IDS = ['phys_c2', 'java', 'db'];
let subjMoreOpen = deskStorage.getItem('sd_subj_more') === '1';
function isPrimarySubjectId(sid) { return PRIMARY_SUBJECT_IDS.indexOf(sid) >= 0; }
function renderRailSubjBar(focusToggle) {
  const bar = document.getElementById('railSubjBar');
  if (!bar) return;
  const seg = (s, extra) => {
    const on = s.id === state.subjectId;
    return `<button class="subj-seg ${extra} ${on ? 'active' : ''}" type="button" onclick="switchSubject('${s.id}')" title="${escapeHtml(s.name)}" aria-pressed="${on}">${escapeHtml(railSubjShort(s))}</button>`;
  };
  const primaries = SUBJECTS.filter(s => isPrimarySubjectId(s.id));
  const others = SUBJECTS.filter(s => !isPrimarySubjectId(s.id));
  const primHtml = `<div class="subj-main" role="group" aria-label="主要学科">${primaries.map(s => seg(s, 'subj-seg-main')).join('')}</div>`;
  if (!others.length) {
    bar.classList.remove('more-open', 'has-more');
    bar.innerHTML = primHtml;
    return;
  }
  const activeMore = others.find(s => s.id === state.subjectId);
  bar.classList.add('has-more');
  bar.classList.toggle('more-open', subjMoreOpen);
  bar.innerHTML = `${primHtml}
    <button class="subj-more-toggle" id="subjMoreToggle" type="button" aria-expanded="${subjMoreOpen}" aria-controls="subjMorePanel" onclick="toggleSubjMore(event)">
      <span class="subj-more-lbl">更多学科<span class="subj-more-count">${others.length}</span></span>
      <span class="subj-more-right">${activeMore && !subjMoreOpen ? `<span class="subj-more-cur"><i></i>当前 ${escapeHtml(railSubjShort(activeMore))}</span>` : ''}<svg class="subj-more-chev" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5L6 8l3.5-3.5"/></svg></span>
    </button>
    <div class="subj-more-panel" id="subjMorePanel">
      <div class="subj-more-grid" role="group" aria-label="更多学科">${others.map(s => seg(s, 'subj-seg-sub')).join('')}</div>
    </div>`;
  if (focusToggle) { const t = document.getElementById('subjMoreToggle'); if (t) t.focus(); }
}
function toggleSubjMore(ev) {
  subjMoreOpen = !subjMoreOpen;
  deskStorage.setItem('sd_subj_more', subjMoreOpen ? '1' : '0');
  // 仅在键盘触发（detail 为 0）时把焦点还给折叠按钮，鼠标点击不显示焦点描边
  renderRailSubjBar(!(ev && ev.detail));
}

function initSubjectDefaults() {
  if (!SUBJECTS.length) return;
  if (!SUBJECTS.some(s => s.id === state.subjectId)) state.subjectId = SUBJECTS[0].id;
  const s = curSubject();
  const stubCat = s && s.__stub ? (__catalogCache.get(s.id) || null) : null;
  const kbList = s.__stub ? ((stubCat && stubCat.knowledgeBase) || []) : (s.knowledgeBase || []);
  const chList = s.__stub ? ((stubCat && stubCat.chapters) || []) : (s.chapters || []);
  if (!state.kbChapterId || !kbList.some(c => c.id === state.kbChapterId)) {
    state.kbChapterId = kbList.length ? kbList[0].id : '';
  }
  let types;
  if (s.__stub) {
    types = (stubCat && Array.isArray(stubCat.types) && stubCat.types.length) ? stubCat.types.slice() : Array.from(new Set(((stubCat && stubCat.questions) || []).map(q => q.type).filter(Boolean)));
  } else {
    types = getSubjectTypes(s);
  }
  state.typeFilter = (state.typeFilter || []).filter(t => types.includes(t));
  const kbBadge = document.getElementById('kbNavCount'), pBadge = document.getElementById('paperCount');
  if (kbBadge) kbBadge.textContent = kbList.length;
  const hasKbNow = kbList.length > 0;
  const kbRailLink = document.querySelector('#railNav .rail-link[data-view="kb"]');
  if (kbRailLink) kbRailLink.classList.toggle('ctrl-hidden', !hasKbNow);
  const paperCnt = chList.filter(c => isPaperChapter(c)).length;
  if (pBadge) pBadge.textContent = paperCnt;
  const papersRailLink = document.querySelector('#railNav .rail-link[data-view="papers"]');
  if (papersRailLink) papersRailLink.classList.toggle('ctrl-hidden', paperCnt === 0);
  if (!isPrimarySubjectId(state.subjectId)) subjMoreOpen = true;
  renderRailSubjBar();
  updateWrongBadge();
}

function updateTopCrumb(hitCnt) {
  const el = document.getElementById('topCrumb');
  if (!el) return;
  const s = curSubject(), shortN = railSubjShort(s);
  if (state.view === 'overview') {
    el.textContent = `${shortN} · 复习总览`;
  } else if (state.view === 'kb') {
    const kw = (state.kbSearchKw || '').trim();
    if (kw) el.textContent = `知识库检索 (${typeof hitCnt === 'number' ? hitCnt : 0})`;
    else {
      const ch = s.knowledgeBase.find(c => c.id === state.kbChapterId) || s.knowledgeBase[0];
      el.textContent = ch ? `${ch.num} ${ch.title}` : `${shortN} · 知识库`;
    }
  } else if (state.view === 'papers') {
    el.textContent = `${shortN} · ${formatPaperShort(state.chapter) || '模拟试卷'}${typeof hitCnt === 'number' ? ` (${hitCnt}题)` : ''}`;
  } else if (state.view === 'wrong') {
    const sub = state.chapter === 'all' ? '错题与收藏' : (isPaperChapter(state.chapter) ? formatPaperShort(state.chapter) : state.chapter);
    el.textContent = `${sub}${typeof hitCnt === 'number' ? ` (${hitCnt}题)` : ''}`;
  } else {
    const sub = state.chapter === 'all' ? `${shortN} · 全部章节` : state.chapter;
    el.textContent = `${sub}${typeof hitCnt === 'number' ? ` (${hitCnt}题)` : ''}`;
  }
}

function updateThemeToggleBtn() {
  const btn = document.getElementById('themeToggleBtn');
  if (!btn) return;
  const isDark = state.theme === 'dark';
  btn.title = isDark ? '切换至浅色模式' : '切换至深色夜间模式';
  btn.innerHTML = isDark
    ? '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
    : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/></svg>';
}
function toggleQuickTheme() {
  if (state.theme === 'dark') {
    const prev = deskStorage.getItem('sd_last_light_theme');
    setPref('theme', (prev === 'sepia' || prev === 'paper') ? prev : 'paper');
  } else {
    deskStorage.setItem('sd_last_light_theme', state.theme);
    setPref('theme', 'dark');
  }
}

function applyPrefs() {
  document.documentElement.setAttribute('data-theme', state.theme);
  document.querySelector('[data-kbm="compact"]').textContent=curSubject().id==='db'?'分栏':'单节';
  document.querySelector('[data-kbm="all"]').textContent=curSubject().id==='db'?'展开':'全章';
  document.documentElement.setAttribute('data-size', state.size);
  document.documentElement.setAttribute('data-density', normalizeDensity(state.density));
  document.documentElement.setAttribute('data-kbwidth', state.kbWidth || 'wide');
  document.documentElement.setAttribute('data-kblayout', state.kbLayout || 'dual');
  let metaTc = document.querySelector('meta[name="theme-color"]');
  if (!metaTc) { metaTc = document.createElement('meta'); metaTc.name = 'theme-color'; document.head.appendChild(metaTc); }
  metaTc.content = state.theme === 'dark' ? '#171b23' : (state.theme === 'sepia' ? '#fcf9f2' : '#ffffff');

  const inPaperView = state.view === 'papers' || (state.view === 'bank' && isPaperChapter(state.chapter));
  const modeListBtn = document.getElementById('modeListBtn');
  if (modeListBtn) modeListBtn.textContent = inPaperView ? '整卷' : '列表';
  const mobModeListBtn = document.getElementById('mobModeListBtn');
  if (mobModeListBtn) mobModeListBtn.textContent = inPaperView ? '整卷' : '列表';
  document.querySelectorAll('#modeSwitch .mode-btn, #mobModeRow .mode-btn').forEach(btn => {
    if (btn.dataset.mode) btn.classList.toggle('active', btn.dataset.mode === state.studyMode);
  });

  document.querySelectorAll('#railNav .rail-link').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === state.view);
  });

  const isQuizView = state.view === 'bank' || state.view === 'papers' || state.view === 'wrong';
  const isOverview = state.view === 'overview';
  const isSingle = isQuizView && state.studyMode === 'focus';

  document.body.classList.toggle('rail-collapsed', !!state.sidebarCollapsed && window.innerWidth >= 960);
  document.body.classList.toggle('focus-narrow', isSingle && !isSplitActive());
  document.body.classList.toggle('is-global', state.globalMode && !isOverview);

  const ms = document.getElementById('modeSwitch'), kbs = document.getElementById('kbExpandSwitch');
  const fBtn = document.getElementById('filterPopBtn'), sBtn = document.getElementById('sheetBtn'), pBtn = document.getElementById('practiceResultBtn');
  const mobStrip = document.getElementById('mobSearchStrip'), mobMode = document.getElementById('mobModeRow');
  if (ms) ms.classList.toggle('ctrl-hidden', !isQuizView);
  if (kbs) kbs.classList.toggle('ctrl-hidden', state.view !== 'kb' || !subjectHasKb(curSubject()));
  if (fBtn) fBtn.classList.toggle('ctrl-hidden', !isQuizView);
  if (sBtn) sBtn.classList.toggle('ctrl-hidden', !isQuizView);
  if (pBtn) pBtn.classList.toggle('ctrl-hidden', !canUsePracticeResult());
  document.getElementById('resetCurrentPractice').classList.toggle('ctrl-hidden', !canUsePracticeResult());
  if (mobStrip) { mobStrip.classList.toggle('show', !state.globalMode); mobStrip.classList.toggle('modes-only', window.innerWidth >= 768 && window.innerWidth <= 1023 && !!isQuizView && !state.globalMode); }
  if (mobMode) mobMode.classList.toggle('show', isQuizView && !state.globalMode);

  updateThemeToggleBtn();
  syncSearchInputs();
  updateTopCrumb();
  updateWrongBadge();
  renderGlobalHud();
  renderMobileDock();
  /* 整卷模式切换滑块：渲染完成后绑定（容器幂等） */
  requestAnimationFrame(() => bind_mode_switch_sliders(document));
}

function updateWrongBadge() {
  const s = curSubject(), rec = curRec();
  let cnt = 0, known = true;
  if (s && s.__stub) {
    const cat = __catalogCache.get(s.id);
    if (cat && __catalogGradingOk(cat)) {
      cat.questions.forEach(q => { if (rec.fav[q.id] || __catIsWrong(q, rec)) cnt++; });
    } else {
      known = false; // 缺判题信息时不把未知写成 0
    }
  } else if (s && Array.isArray(s.questions)) {
    s.questions.forEach(q => { if (rec.fav[q.id] || isQuestionWrong(q, rec)) cnt++; });
  } else {
    known = false;
  }
  const el = document.getElementById('wrongCount');
  if (el) {
    if (!known) { el.textContent = ''; el.classList.add('ctrl-hidden'); return; }
    el.textContent = cnt;
    el.classList.toggle('ctrl-hidden', cnt === 0);
  }
}

function setPref(key, val) {
  const realVal = key === 'pageSize' ? normalizePageSize(val) : (key === 'density' ? normalizeDensity(val) : val);
  state[key] = realVal;
  const storeKey = key === 'splitLayout' ? 'sd_split' : (key === 'pageSize' ? 'sd_pagesize' : (key === 'kbWidth' ? 'sd_kb_width' : (key === 'kbLayout' ? 'sd_kb_layout' : `sd_${key}`)));
  deskStorage.setItem(storeKey, realVal);
  if (key === 'pageSize') state.page = 0;
  if (key === 'kbWidth') {
    /* 只切宽度：不重建内容 —— data-kbwidth 由 applyPrefs 设置，CSS 立即生效；
       原地更新分段选中态与滑块，焦点/锚点/输入/滑块全部保留（返修 2） */
    applyPrefs();
    if (state.view === 'kb') updateKbLayoutSegs();
    if (document.getElementById('appearPop').classList.contains('open')) buildAppearBody();
    return;
  }
  if (key === 'kbLayout') {
    /* 切栏需要重排：保留焦点、最近可见锚点与未提交输入 */
    const snap = state.view === 'kb' ? captureKbFocusAndAnchor() : null;
    applyPrefs();
    if (state.view === 'kb') { renderKB(); restoreKbFocusAndAnchor(snap); }
    if (document.getElementById('appearPop').classList.contains('open')) buildAppearBody();
    return;
  }
  applyPrefs();
  if ((key === 'splitLayout' || key === 'pageSize') && (state.view === 'bank' || state.view === 'papers' || state.view === 'wrong')) renderBank();
  if (document.getElementById('appearPop').classList.contains('open')) buildAppearBody();
  if (document.getElementById('prefsModal').classList.contains('open') && currentModalTab === 'filter') buildFilterModalBody();
}

function toggleSplitLayout() { setPref('splitLayout', state.splitLayout === 'split' ? 'single' : 'split'); }

function toggleSidebar() {
  if (window.innerWidth < 960) {
    const sb = document.getElementById('sidebar');
    const open = sb.classList.toggle('mob-open');
    document.getElementById('backdrop').classList.toggle('open', open);
    return;
  }
  state.sidebarCollapsed = !state.sidebarCollapsed;
  deskStorage.setItem('sd_side', state.sidebarCollapsed ? '1' : '0');
  applyPrefs();
}
function closeMobSidebar() {
  document.getElementById('sidebar').classList.remove('mob-open');
  document.getElementById('backdrop').classList.remove('open');
}

function setStudyMode(mode) {
  __startAttempt();
  state.studyMode = mode;
  deskStorage.setItem(isMobile() ? 'sd_mode_mob' : 'sd_mode_desk', mode);
  state.page = 0;
  if (state.view === 'papers' && isPaperChapter(state.chapter)) {
    const ps = getPaperState(state.chapter);
    if (!ps.submitted) {
      if (mode === 'study') ps.mode = 'review';
      else if (mode === 'quiz' && ps.mode === 'review') ps.mode = 'exam';
      saveRecords();
    }
  }
  if (mode === 'study') { state.openMap = {}; state.subOpenMap = {}; }
  applyPrefs();
  renderBank();
}

function __showActionLoading(sid, label) {
 if (state.view !== 'overview') return;
 const box = document.getElementById('overviewView');
 if (!box) return;
 const s = curSubject();
 const name = (s && s.name) || sid;
 box.innerHTML = `<div class="home" id="sdLoadingPlaceholder"><section class="bookHero" data-glass="2"><div class="bookText"><div class="fine">正在加载完整内容 · 学习进度已保留</div><h1>${esc(name)}</h1><p>${esc(label || '正在加载完整内容…')}</p><div class="meter" style="max-width:280px"><div style="width:45%"></div></div></div>${pageArt(sid)}</section><div class="homeGrid"><div><h2>请稍候<small>首次进入需要下载该学科完整内容</small></h2><div class="rows statBox" data-glass="2"><p>加载完成后会自动进入刚才选择的位置；若失败会保留当前总览与已保存进度，可直接再次点击重试。</p></div></div></div></div>`;
}
function __restoreOverviewAfterActionFail(sid) {
 if (state.view !== 'overview' || state.subjectId !== sid) return;
 if (!__subjectManifest && __hasLoadedSubject(sid)) return;
 try {
  if (__catalogCache.has(sid)) renderOverview();
  else loadSubjectCatalog(sid).then(() => { if (state.view === 'overview' && state.subjectId === sid) renderOverview(); }).catch(() => {});
 } catch (e) {}
}
function __handleActionLoadFail(sid, err) {
 const s = curSubject();
 const name = (s && s.id === sid && s.name) || sid;
 __restoreOverviewAfterActionFail(sid);
 showToast('「' + name + '」加载失败：' + ((err && err.message) || '请检查网络') + '，已保留当前页面，可再次点击重试');
}
function __runAfterSubjectLoaded(run, label) {
 const sid = state.subjectId;
 if (__hasLoadedSubject(sid)) return run();
 if (!__subjectManifest) return run();
 const seq = __subjSwitchSeq = (__subjSwitchSeq || 0) + 1;
 const s = curSubject();
 const name = (s && s.name) || sid;
 __showActionLoading(sid, label);
 showToast('正在加载「' + name + '」…');
 let pr;
 try { pr = loadSubjectCatalog(sid, { silentProgress: true }); }
 catch (e) { __handleActionLoadFail(sid, e); return Promise.resolve(); }
 return pr.then(() => {
  if (seq !== __subjSwitchSeq) return; // 被更晚的选择/切换抢占：数据已缓存，不改画面
  if (state.subjectId !== sid) return;
  try { return __continueAttempt(() => run()); } catch (e) { console.warn('加载后执行动作失败', e); }
 }, err => {
  if (seq !== __subjSwitchSeq || state.subjectId !== sid) return;
  if (__isCancelError(err)) return;
  __handleActionLoadFail(sid, err);
 });
}
function __kbResolveTargetChapter(s, opts) {
 if (!s) return '';
 const kb = s.knowledgeBase || [];
 if (!kb.length) return '';
 const o = opts || {};
 let chId = o.kbChapterId || state.kbChapterId;
 if (!chId || !kb.some(c => c.id === chId)) {
  const lesson = (o.lesson !== undefined) ? o.lesson : state.lesson;
  if (lesson) {
   const byLesson = kb.find(c => (c.sections || []).some(z => z.k === lesson));
   if (byLesson) chId = byLesson.id;
  }
 }
 if (!chId || !kb.some(c => c.id === chId)) chId = kb[0].id;
 return chId;
}
function __kbViewNeedsLoad(opts) {
 const s = curSubject();
 if (!s || !subjectHasKb(s)) return false;
 if ((state.kbSearchKw || '').trim()) return false; // 搜索走索引按需加载，不预取章节
 const chId = __kbResolveTargetChapter(s, opts);
 if (!chId) return false;
 return !__kbChapterIsLoaded(__kbChapterById(s, chId));
}
function __kbLoadingCardHtml(label) {
 return `<div class="home" id="sdKbLoading"><section class="bookHero" data-glass="2"><div class="bookText"><div class="fine">正在加载讲义章节 · 学习进度已保留</div><h1>章节内容加载中</h1><p>${esc(label || '正在加载章节正文…')}</p><div class="meter" style="max-width:280px"><div style="width:45%"></div></div></div></section><div class="homeGrid"><div><h2>请稍候<small>只加载当前需要的章节</small></h2><div class="rows statBox" data-glass="2"><p>加载完成后自动进入该章节；若失败会保留当前画面与已保存进度，可再次点击重试。</p></div></div></div></div>`;
}
function __showKbLoading(label) {
 const box = document.getElementById('kbContainer');
 if (box) box.innerHTML = __kbLoadingCardHtml(label);
}
function __runAfterKbLoaded(sid, chId, run, label) {
 const s0 = SUBJECTS.find(x => x.id === sid);
 const ch0 = __kbChapterById(s0, chId);
 if (!chId || !ch0 || __kbChapterIsLoaded(ch0) || !__subjectManifest) return run();
 const seq = __subjSwitchSeq = (__subjSwitchSeq || 0) + 1;
 const prevView = state.view;
 const kbBox = document.getElementById('kbContainer');
 const prevHtml = prevView === 'kb' && kbBox ? kbBox.innerHTML : '';
 const prevCrumb = prevView === 'kb' && document.getElementById('topCrumb') ? document.getElementById('topCrumb').textContent : '';
 if (prevView === 'overview') __showActionLoading(sid, label || '正在加载讲义章节…');
 else if (prevView === 'kb') __showKbLoading(label || '正在加载讲义章节…');
 showToast('正在加载章节…');
 let pr;
 try { pr = loadKbChapter(sid, chId); }
 catch (e) { pr = Promise.reject(e); }
 return pr.then(() => {
  if (seq !== __subjSwitchSeq) return; // 被更晚的选择抢占：章节已缓存，不改画面
  if (state.subjectId !== sid) return;
  try { return __continueAttempt(() => run()); } catch (e) { console.warn('章节加载后执行动作失败', e); }
 }, err => {
  if (seq !== __subjSwitchSeq || state.subjectId !== sid) return;
  if (__isCancelError(err)) return;
  if (prevView === 'overview') {
   __restoreOverviewAfterActionFail(sid);
  } else if (prevView === 'kb' && state.view === 'kb') {
   if (kbBox && prevHtml) kbBox.innerHTML = prevHtml;
   const crumb = document.getElementById('topCrumb');
   if (crumb && prevCrumb) crumb.textContent = prevCrumb;
  }
  const s = curSubject();
  const name = (s && s.id === sid && s.name) || sid;
  showToast('「' + name + '」章节加载失败：' + ((err && err.message) || '请检查网络') + '，已保留当前内容，可再次点击重试');
  __attemptMark('render');
  __scheduleContentReady('error', 'error');
 });
}
function __requestKbChapterRender(sid, chId) {
 const label = '正在加载讲义章节…';
 __showKbLoading(label);
 const crumb = document.getElementById('topCrumb');
 if (crumb) crumb.textContent = '正在加载讲义章节…';
 const key = sid + '::' + chId;
 if (__kbRenderLoadingKey === key) return;
 __kbRenderLoadingKey = key;
 showToast('正在加载章节…');
 let pr;
 try { pr = loadKbChapter(sid, chId); }
 catch (e) { pr = Promise.reject(e); }
 pr.then(() => {
  if (__kbRenderLoadingKey === key) __kbRenderLoadingKey = '';
  if (state.subjectId !== sid || state.view !== 'kb') return;
  if ((state.kbSearchKw || '').trim()) return;
  renderKB();
 }, err => {
  if (__kbRenderLoadingKey === key) __kbRenderLoadingKey = '';
  if (state.subjectId !== sid || state.view !== 'kb') return;
  if ((state.kbSearchKw || '').trim()) return;
  if (__isCancelError(err)) return;
  const s = curSubject();
  const name = (s && s.id === sid && s.name) || sid;
  const box = document.getElementById('kbContainer');
  if (box) box.innerHTML = `<div class="home" id="sdKbError"><section class="bookHero" data-glass="2"><div class="bookText"><div class="fine">章节加载失败 · 学习进度已保留</div><h1>${esc(name)}</h1><p>章节讲义暂时无法加载：${esc((err && err.message) || '请检查网络')}</p><div class="flexa"><button class="go" onclick="retryKbChapterLoad()">重试加载章节 <span>→</span></button><button class="softLink" onclick="setView('overview')">返回总览</button></div></div>${pageArt(sid)}</section></div>`;
  if (crumb) crumb.textContent = '讲义加载失败';
  renderMobileDock(); renderGlobalHud();
  showToast('章节加载失败，可点击重试');
  __attemptMark('targetData'); __attemptMark('render');
  __scheduleContentReady('error', 'error');
 });
}
function setView(view, opts) {
 if (!window.__sdShellReady && __bootError) return; // 启动失败页期间禁止切入未就绪的视图
 __startAttempt();
 __subjSwitchSeq = (__subjSwitchSeq || 0) + 1;
 if (view === 'kb') {
  if (__kbViewNeedsLoad(opts)) {
   const s = curSubject();
   const chId = __kbResolveTargetChapter(s, opts);
   const ch = __kbChapterById(s, chId);
   const lbl = '正在加载' + ((ch && (ch.num || ch.title)) ? '「' + (ch.num || ch.title) + '」' : '讲义章节') + '…';
   return __runAfterKbLoaded(state.subjectId, chId, () => setView(view, opts), lbl);
  }
 } else if (view !== 'overview' && !__hasLoadedSubject(state.subjectId) && __subjectManifest) {
  const label = view === 'papers' ? '正在加载整卷练习…' : view === 'wrong' ? '正在加载错题与收藏…' : '正在加载题库…';
  return __runAfterSubjectLoaded(() => setView(view, opts), label);
 }
 afterNavigation();
  clearTimeout(searchDebounceTimer);
  opts = opts || {};
  const prevView = state.view;
  if (view === 'papers' && !(curSubject().chapters || []).some(isPaperChapter)) view = 'bank';
  if(view!=='bank')state.onlyTopic='';
  if(view==='wrong'&&prevView!==view){resetFilters(true);state.chapter='all'}
  if(view==='papers'&&prevView!==view){resetFilters(true);state.studyMode='quiz'}
  if(view==='bank'&&prevView!==view&&!state.onlyTopic&&opts.searchKw===undefined){resetFilters(true);state.chapter='all'}
  if(view==='kb'&&opts.anchorSecIdx!==undefined){state.kbScopeFilter='all';state.kbSearchKw=''}
  if(view==='kb'&&!opts.kbChapterId&&!state.lesson&&curRec().lastLesson){
    const c=curSubject().knowledgeBase.find(c=>c.sections.some(z=>z.k===curRec().lastLesson));if(c){state.lesson=curRec().lastLesson;state.kbChapterId=c.id}
  }
  state.view = view;
  if (prevView !== view) {
    state.sessionIds = null;
    if (view === 'bank' || view === 'wrong') state.sessionStartAt = Date.now();
  }
  if(view!=='papers')document.body.classList.remove('closedBook');
  if (view === 'overview' && state.globalMode) toggleGlobalMode(false);
  if (opts.chapter !== undefined) {
    state.chapter = opts.chapter;
  } else if (view === 'papers') {
    const paperChs = (curSubject().chapters || []).filter(c => isPaperChapter(c));
    if (!isPaperChapter(state.chapter)) state.chapter = paperChs[0] || 'all';
  } else if (view === 'bank' && isPaperChapter(state.chapter)) {
    state.chapter = 'all';
  } else if (view !== 'bank' && view !== 'wrong' && view !== 'papers') {
    state.chapter = 'all';
  }
  if (opts.kbChapterId) state.kbChapterId = opts.kbChapterId;
  if (opts.searchKw !== undefined) { state.searchKw = opts.searchKw; }
  if (opts.mode) state.studyMode = opts.mode;
  else if (view === 'papers' && prevView !== 'papers' && state.studyMode === 'study') state.studyMode = 'quiz';
  if(!opts.restore){state.focusIdx = opts.focusIdx || 0; state.page = 0;}
  closeMobSidebar();
  closeKbQuickDrawer();

  document.getElementById('overviewView').classList.toggle('show', view === 'overview');
  document.getElementById('kbView').classList.toggle('show', view === 'kb');
  document.getElementById('bankView').classList.toggle('show', view === 'bank' || view === 'papers' || view === 'wrong');

  applyPrefs();
  if (view === 'overview') renderOverview();
  else if (view === 'kb') {
    renderKB();
    if (typeof opts.anchorSecIdx === 'number') setTimeout(() => scrollToKbSec(`kbsec-${opts.anchorSecIdx}`), 40);
  } else renderBank();
  /* 视图切换默认回顶（目录/章节跳转等内部导航）；
     但宿主工具条发起的切换（keepScroll）不强制滚动 —— 由用户当前浏览位置决定 */
  if (!opts.restore && !opts.keepScroll && typeof opts.anchorSecIdx !== 'number') window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function switchSubject(sid, opts) {
  if (!sid) return;
  if (!window.__sdShellReady) {
    /* 启动尚未完成（首屏加载中或加载失败页）：走启动加载路径，确认目标学科数据就绪后才恢复/进入界面 */
    return __bootSwitchSubject(sid, opts || {});
  }
  __startAttempt();
  const meta = (__subjectManifest && __subjectManifest.subjects.find(m => m.id === sid)) || null;
  const known = SUBJECTS.find(s => s.id === sid) || meta;
  if (!known) { showToast('未找到该学科'); return; }
  /* 每次切换都递增请求代次（包括切回已缓存学科）：旧请求迟到只能填缓存，不得改变当前画面 */
  const seq = __subjSwitchSeq = (__subjSwitchSeq || 0) + 1;
  const target = SUBJECTS.find(s => s.id === sid);
  if (target && !target.__stub && Array.isArray(target.questions)) {
    __continueAttempt(() => __applySubjectSwitch(sid, opts));
    return;
  }
  /* 切换学科只需加载该科轻量目录（含题目元数据索引与题块映射），不预取题块/讲义正文 */
  if (__subjectManifest && target && target.__stub) {
    clearTimeout(searchDebounceTimer);
    showToast('正在加载「' + (known.name || sid) + '」目录…');
    let cat = null;
    try { cat = await loadSubjectCatalog(sid); }
    catch (e) {
      if (seq !== __subjSwitchSeq) return; // 被更晚的切换抢占：静默放弃
      showToast('「' + (known.name || sid) + '」暂不可用（' + ((e && e.message) || '加载失败') + '），已保留当前学科');
      return;
    }
    if (seq !== __subjSwitchSeq) return; // 迟到响应：目录已缓存，但不得改变当前画面
    if (!cat || !__catalogCache.has(sid)) {
      showToast('「' + (known.name || sid) + '」目录暂不可用，已保留当前学科');
      return;
    }
    __continueAttempt(() => __applyCatalogSubjectSwitch(sid, opts));
    return;
  }
  clearTimeout(searchDebounceTimer);
  showToast('正在加载「' + (known.name || sid) + '」…');
  try {
    await loadSubjectScript(sid);
  } catch (e) {
    if (seq !== __subjSwitchSeq) return; // 被更晚的切换抢占：静默放弃
    if (__isCancelError(e)) return;
    /* 失败：保留当前学科、当前画面与全部进度，不改写成别的学科 */
    showToast('「' + (known.name || sid) + '」暂不可用（' + ((e && e.message) || '加载失败') + '），已保留当前学科');
    return;
  }
  if (seq !== __subjSwitchSeq) return; // 迟到响应：数据已缓存，但不得改变当前画面
  __continueAttempt(() => __applySubjectSwitch(sid, opts));
}
function __applySubjectSwitch(sid, opts) {
  const target = SUBJECTS.find(s => s.id === sid);
  if (!target || target.__stub || !Array.isArray(target.questions)) return;
  clearTimeout(searchDebounceTimer);state.onlyTopic='';state.activeSubMap={};state.kbTabMap={};state.subjectId = sid; state.lesson='';state.openMap={};state.subOpenMap={};
  deskStorage.setItem('sd_subject', sid);
  state.chapter = 'all';
  state.kbChapterId = '';
  state.kbSearchKw = '';
  state.kbScopeFilter = 'all';
  resetFilters(true);
  initSubjectDefaults();
  closePrefsModal();
  setView('overview', opts);
  showToast(`已切换至：${curSubject().name}`);
}
function __applyCatalogSubjectSwitch(sid, opts) {
 const target = SUBJECTS.find(s => s.id === sid);
 if (!target || !target.__stub || !__catalogCache.has(sid)) return;
 clearTimeout(searchDebounceTimer);state.onlyTopic='';state.activeSubMap={};state.kbTabMap={};state.subjectId = sid; state.lesson='';state.openMap={};state.subOpenMap={};
 deskStorage.setItem('sd_subject', sid);
 state.chapter = 'all';
 state.kbChapterId = '';
 state.kbSearchKw = '';
 state.kbScopeFilter = 'all';
 resetFilters(true);
 initSubjectDefaults();
 closePrefsModal();
 setView('overview', opts);
 showToast(`已切换至：${curSubject().name}`);
}

function jumpToPractice(chapter, keyword) { __startAttempt(); state.onlyTopic='';
  if (!__hasLoadedSubject(state.subjectId) && __subjectManifest) {
    const lbl = isPaperChapter(chapter) ? '正在加载整卷练习…' : (keyword ? '正在加载题库并检索…' : '正在加载题库…');
    return __runAfterSubjectLoaded(() => jumpToPractice(chapter, keyword), lbl);
  }
  state.freqFilter = []; state.levelFilter = []; state.typeFilter = []; state.statusFilter = 'all'; state.scopeFilter = 'all';
  state.searchKw = keyword || '';
  if (state.globalMode && state.studyMode !== 'focus') {
    state._prevModeBeforeGlobal = state._prevModeBeforeGlobal || state.studyMode;
    state.studyMode = 'focus';
  }
  if (isPaperChapter(chapter)) {
    syncSearchInputs();
    __continueAttempt(() => setView('papers', { chapter, searchKw: keyword || '', mode: state.globalMode ? 'focus' : 'quiz' }));
    return;
  }
  syncSearchInputs();
  __continueAttempt(() => setView('bank', { chapter: chapter || 'all', searchKw: keyword || '' }));
  if (keyword) showToast(`已筛选「${keyword}」相关习题`);
}

function resumeLastStudy() {
  __startAttempt();
  if (!__hasLoadedSubject(state.subjectId) && __subjectManifest) return __runAfterSubjectLoaded(() => resumeLastStudy(), '正在加载题库并继续上次练习…');
  const rec = curRec();
  if (!rec.lastQid) { setView('bank'); return; }
  resetFilters(true);
  const targetCh = curSubject().questions.find(q=>q.id===rec.lastQid)?.chapter || rec.lastChapter || 'all';
  const targetView = isPaperChapter(targetCh) ? 'papers' : 'bank';
  state.chapter = targetCh;
  state.view = targetView;
  const list = getFilteredList(getBaseList());
  const idx = list.findIndex(q => q.id === rec.lastQid);
  setView(targetView, { chapter: targetCh, focusIdx: idx >= 0 ? idx : 0 });
  if (idx >= 0 && state.studyMode !== 'focus') {
    if (targetView !== 'papers' && !isPaperChapter(targetCh)) state.page = Math.floor(idx / getEffectivePageSize(list.length));
    renderBank();
    setTimeout(() => {
      const el = document.getElementById(`card-${rec.lastQid}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  }
}

function syncSearchInputs() {
  const isKbSide = (state.view === 'overview' || state.view === 'kb') && subjectHasKb(curSubject());
  const val = isKbSide ? (state.kbSearchKw || '') : (state.searchKw || '');
  const ph = isKbSide ? '搜索知识点、公式、考点...' : '搜题干、知识点、题号...';
  ['globalSearchBox', 'mobSearchBox'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.placeholder = ph;
      if (el.value !== val) el.value = val;
      if (!el.dataset.sdWarmBound) {
        el.dataset.sdWarmBound = '1';
        el.addEventListener('focus', () => {
          try {
            if (!__canPrefetchLowCost()) return;
            const s = curSubject();
            if (!s || !__subjectManifest) return;
            const isKb = (state.view === 'overview' || state.view === 'kb') && subjectHasKb(s);
            const k = isKb ? 'kb' : 'q';
            if (!__searchIndexReadyFor(s, k)) loadSearchIndex(s.id, k).catch(() => {});
          } catch (e) {}
        }, { passive: true });
      }
    }
  });
  ['globalSearchClear', 'mobSearchClear'].forEach(id => {
    const cl = document.getElementById(id);
    if (cl) cl.style.display = val.trim() ? 'inline-flex' : 'none';
  });
}
function syncFilterInputs() { syncSearchInputs(); }

function resetFilters(silent) { state.onlyTopic='';
  state.freqFilter = []; state.levelFilter = []; state.typeFilter = []; state.statusFilter = 'all'; state.wrongScope = 'all'; state.scopeFilter = 'all';
  state.wrongCauseFilter = 'all'; state.sessionIds = null; state.sessionStartAt = Date.now();
  state.sortMode = 'default'; deskStorage.setItem('sd_sort', 'default');
  state.searchKw = ''; state.focusIdx = 0; state.page = 0;
  syncSearchInputs();
  if (!silent) {
    renderBank();
    if (document.getElementById('prefsModal').classList.contains('open') && currentModalTab === 'filter') buildFilterModalBody();
  }
}

let searchDebounceTimer = null;
function onUnifiedSearch(val) {
  __startAttempt();
  const inKbArea = state.view === 'overview' || state.view === 'kb';
  if (inKbArea && subjectHasKb(curSubject())) {
    state.kbSearchKw = val;
    syncSearchInputs();
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      __continueAttempt(() => {
        if (state.view === 'overview' && val.trim()) setView('kb');
        else if (state.view === 'kb') renderKB();
      });
    }, 150);
  } else if (inKbArea) {
    // 题库型学科没有知识库：在总览页输入关键词时直接进入题库检索，而不是跳去空的知识库
    state.searchKw = val;
    syncSearchInputs();
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      __continueAttempt(() => { if (val.trim()) jumpToPractice('all', val); });
    }, 150);
  } else {
    state.searchKw = val;
    syncSearchInputs();
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      __continueAttempt(() => { resetPracticeClock(true); state.focusIdx = 0; state.page = 0; renderBank(); });
    }, 150);
  }
}
function clearUnifiedSearch() {
  __startAttempt();
  clearTimeout(searchDebounceTimer);
  if ((state.view === 'overview' || state.view === 'kb') && subjectHasKb(curSubject())) {
    state.kbSearchKw = '';
    syncSearchInputs();
    if (state.view === 'kb') renderKB();
  } else {
    state.searchKw = '';
    syncSearchInputs();
    resetPracticeClock(true); state.focusIdx = 0; state.page = 0; renderBank();
  }
}
function onSearchInput() { const el = document.getElementById('globalSearchBox') || document.getElementById('mobSearchBox'); onUnifiedSearch(el ? el.value : ''); }
function onKbSearchInput() { onSearchInput(); }

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => t.classList.remove('show'), 2100);
}

/* ================= 全局沉浸模式 ================= */
function isPaperExamLocked() {
  if (state.view !== 'papers' || !isPaperChapter(state.chapter)) return false;
  const ps = getPaperState(state.chapter);
  return ps.mode === 'exam' && !ps.submitted;
}
function toggleGlobalMode(forceVal) {
  if (state.view === 'overview' && forceVal !== false) return;
  const next = typeof forceVal === 'boolean' ? forceVal : !state.globalMode;
  state.globalMode = next;
  if (next) {
    if ((state.view === 'bank' || state.view === 'papers' || state.view === 'wrong') && state.studyMode !== 'focus') {
      state._prevModeBeforeGlobal = state.studyMode; state.studyMode = 'focus';
    }
    try { if (document.documentElement.requestFullscreen && !document.fullscreenElement) { const p = document.documentElement.requestFullscreen(); if (p && p.catch) p.catch(() => {}); } } catch (_) {}
  } else {
    if (state._prevModeBeforeGlobal) { state.studyMode = state._prevModeBeforeGlobal; delete state._prevModeBeforeGlobal; }
    try { if (document.fullscreenElement && document.exitFullscreen) { const p = document.exitFullscreen(); if (p && p.catch) p.catch(() => {}); } } catch (_) {}
  }
  closeAllOverlays();
  applyPrefs();
  if (state.view === 'kb') renderKB(); else renderBank();
}

function renderGlobalHud() {
  const hud = document.getElementById('globalHud');
  if (!state.globalMode || state.view === 'overview') { hud.innerHTML = ''; return; }
  const s = curSubject();
  if (state.view === 'kb') {
    const ch = s.knowledgeBase.find(c => c.id === state.kbChapterId) || s.knowledgeBase[0];
    hud.innerHTML = `
      <button class="hud-btn" onclick="stepKbChapter(-1)">上一章</button>
      <button class="hud-btn active" onclick="openKbOutlineSheet()">${escapeHtml(ch ? ch.num : '目录')}</button>
      ${ch && ch.practiceChapter ? `<button class="hud-btn hud-hide-mob" onclick="jumpToPractice('${jsAttr(ch.practiceChapter)}')">刷本章</button>` : ''}
      <button class="hud-btn" onclick="stepKbChapter(1)">下一章</button>
      <span class="hud-sep"></span>
      <button class="hud-btn exit" onclick="toggleGlobalMode(false)">退出全屏</button>
    `;
    return;
  }
  const cur = currentFiltered[state.focusIdx];
  const rec = curRec();
  const favTxt = cur && rec.fav[cur.id] ? '已收藏' : '收藏';
  const posTxt = currentFiltered.length ? `${state.focusIdx + 1}/${currentFiltered.length}` : '0/0';
  const examLocked = isPaperExamLocked();
  hud.innerHTML = `
    <button class="hud-btn" onclick="stepFocus(-1)">上一题</button>
    <button class="hud-btn active" onclick="openAnswerSheet()">${posTxt}</button>
    ${examLocked ? '' : `<button class="hud-btn" onclick="toggleCurrentFocusAns()">解析</button>`}
    ${cur && !examLocked ? `<button class="hud-btn hud-hide-mob" onclick="redoOne('${cur.id}')">重做</button>` : ''}
    ${cur ? `<button class="hud-btn ${rec.fav[cur.id] ? 'active' : ''}" onclick="toggleFav('${cur.id}')">${favTxt}</button>` : ''}
    <button class="hud-btn" onclick="stepFocus(1)">下一题</button>
    <span class="hud-sep"></span>
    <button class="hud-btn exit" onclick="toggleGlobalMode(false)">退出</button>
  `;
}

function renderMobileDock() {
  const dock = document.getElementById('mobileDock');
  if (!dock) return;
  if (state.globalMode) { dock.innerHTML = ''; return; }
  const s = curSubject(), rec = curRec();
  let wrongCnt = 0, hasKbDock = subjectHasKb(s), hasPaperDock = false;
  if (s && s.__stub) {
    const cat = __catalogCache.get(s.id);
    const chs = (cat && cat.chapters) || [];
    hasPaperDock = chs.some(isPaperChapter);
    const gradingOk = __catalogGradingOk(cat);
    if (gradingOk) wrongCnt = cat.questions.reduce((n, q) => n + ((rec.fav[q.id] || __catIsWrong(q, rec)) ? 1 : 0), 0);
  } else {
    s.questions.forEach(q => { if (rec.fav[q.id] || isQuestionWrong(q, rec)) wrongCnt++; });
    hasPaperDock = (s.chapters || []).some(isPaperChapter);
  }
  const tabs = [
    { id: 'overview', lbl: '主页', svg: '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"><path d="M2.5 7.2L8 2.5l5.5 4.7V13.5a1 1 0 0 1-1 1h-3V10H6.5v4.5h-3a1 1 0 0 1-1-1z"/></svg>' },
    { id: 'kb', lbl: '知识', svg: '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 3h4.3c.7 0 1.2.5 1.2 1.2V13c0-.5-.5-.9-1.2-.9H2.5V3zM13.5 3H9.2C8.5 3 8 3.5 8 4.2V13c0-.5.5-.9 1.2-.9h4.3V3z"/></svg>' },
    { id: 'bank', lbl: '刷题', svg: '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"><rect x="2.5" y="2.5" width="11" height="11" rx="2.5"/><path d="M5.5 6.5h5M5.5 9.5h3.5"/></svg>' },
    { id: 'papers', lbl: '试卷', svg: '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.5h6l3 3v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1z"/><path d="M9.5 2.5V6H13M5.5 8.5h5M5.5 11h3.5"/></svg>' },
    { id: 'wrong', lbl: '错题', badge: wrongCnt, svg: '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"><circle cx="8" cy="8" r="5.5"/><path d="M8 5.2v3.3M8 10.8h.01"/></svg>' }
  ];
  const shownTabs = tabs.filter(t => (t.id !== 'papers' || hasPaperDock) && (t.id !== 'kb' || hasKbDock));
  dock.style.gridTemplateColumns = `repeat(${shownTabs.length}, minmax(0, 1fr))`;
  dock.innerHTML = shownTabs.map(t => `<button class="dock-btn ${state.view === t.id ? 'active' : ''}" onclick="setView('${t.id}')">${t.badge ? `<span class="dock-badge">${t.badge > 99 ? '99+' : t.badge}</span>` : ''}${t.svg}<span>${t.lbl}</span></button>`).join('');
}

/* ================= 离线数学公式与 SVG 光路图 ================= */
const MATH_SYMS = {
  varepsilon:'ε', epsilon:'ε', mu:'μ', lambda:'λ', varphi:'φ', phi:'ϕ', theta:'θ',
  alpha:'α', beta:'β', gamma:'γ', nu:'ν', omega:'ω', sigma:'σ', rho:'ρ', pi:'π',
  tau:'τ', eta:'η', psi:'ψ', delta:'δ', chi:'χ', kappa:'κ',
  Delta:'Δ', Phi:'Φ', Sigma:'Σ', Omega:'Ω', Gamma:'Γ', Lambda:'Λ', Pi:'Π', Psi:'Ψ',
  hbar:'ℏ', nabla:'∇', partial:'∂', infty:'∞',
  oint:'<span class="m-int">∮</span>', int:'<span class="m-int">∫</span>', iint:'<span class="m-int">∬</span>', iiint:'<span class="m-int">∭</span>', sum:'<span class="m-int">∑</span>',
  pm:'±', mp:'∓', times:'×', cdot:'·', div:'÷', approx:'≈', neq:'≠', ne:'≠',
  ge:'≥', geq:'≥', le:'≤', leq:'≤', propto:'∝', equiv:'≡', sim:'∼', ll:'≪', gg:'≫',
  rightarrow:'→', to:'→', implies:'⇒', leftarrow:'←', Rightarrow:'⇒', Leftarrow:'⇐', Leftrightarrow:'⇔', leftrightarrow:'↔',
  parallel:'∥', perp:'⊥', circ:'°', degree:'°', prime:'′', triangle:'△', angle:'∠',
  sin:'<span class="m-rm">sin</span>', cos:'<span class="m-rm">cos</span>', tan:'<span class="m-rm">tan</span>',
  cot:'<span class="m-rm">cot</span>', ln:'<span class="m-rm">ln</span>', lg:'<span class="m-rm">lg</span>',
  arcsin:'<span class="m-rm">arcsin</span>', arccos:'<span class="m-rm">arccos</span>', arctan:'<span class="m-rm">arctan</span>',
  log:'<span class="m-rm">log</span>', max:'<span class="m-rm">max</span>', min:'<span class="m-rm">min</span>',
  lim:'<span class="m-rm">lim</span>', exp:'<span class="m-rm">exp</span>',
  quad:'&emsp;', qquad:'&emsp;&emsp;', ldots:'…', cdots:'⋯', dots:'…'
};

function readMathGroup(s, idx) {
  while (idx < s.length && s[idx] === ' ') idx++;
  if (idx >= s.length) return { content: '', next: idx };
  if (s[idx] === '{') {
    let depth = 0, start = idx + 1;
    for (let j = idx; j < s.length; j++) {
      if (s[j] === '{') depth++;
      else if (s[j] === '}') { depth--; if (depth === 0) return { content: s.slice(start, j), next: j + 1 }; }
    }
    return { content: s.slice(start), next: s.length };
  }
  if (s[idx] === '\\') {
    const m = s.slice(idx).match(/^\\([a-zA-Z]+|.)/);
    if (m) return { content: m[0], next: idx + m[0].length };
  }
  return { content: s[idx], next: idx + 1 };
}

function parseMathExpr(s) {
  let out = '', i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\') {
      if (s.slice(i, i + 2) === '\\,' || s.slice(i, i + 2) === '\\;' || s.slice(i, i + 2) === '\\:' || s.slice(i, i + 2) === '\\ ') { out += '&thinsp;'; i += 2; continue; }
      if (s.slice(i, i + 2) === '\\!') { i += 2; continue; }
      if (s.slice(i, i + 2) === '\\|') { out += '‖'; i += 2; continue; }
      if (s.slice(i, i + 2) === '\\{' || s.slice(i, i + 2) === '\\}' || s.slice(i, i + 2) === '\\%') { out += escapeHtml(s[i + 1]); i += 2; continue; }
      const m = s.slice(i + 1).match(/^([a-zA-Z]+)/);
      if (!m) { out += escapeHtml(ch); i++; continue; }
      const cmd = m[1]; i += 1 + cmd.length;
      if (cmd === 'left' || cmd === 'right' || cmd === 'displaystyle' || cmd === 'limits') continue;
      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
        const g1 = readMathGroup(s, i), g2 = readMathGroup(s, g1.next);
        out += `<span class="m-frac"><span class="m-num">${parseMathExpr(g1.content)}</span><span class="m-den">${parseMathExpr(g2.content)}</span></span>`;
        i = g2.next; continue;
      }
      if (cmd === 'sqrt') { const g = readMathGroup(s, i); out += `<span class="m-sqrt">√<span class="m-sqrt-bar">${parseMathExpr(g.content)}</span></span>`; i = g.next; continue; }
      if (cmd === 'vec' || cmd === 'overrightarrow') { const g = readMathGroup(s, i); out += `<span class="m-vec">${parseMathExpr(g.content)}</span>`; i = g.next; continue; }
      if (cmd === 'bar' || cmd === 'overline') { const g = readMathGroup(s, i); out += `<span style="text-decoration:overline;">${parseMathExpr(g.content)}</span>`; i = g.next; continue; }
      if (cmd === 'mathrm' || cmd === 'text' || cmd === 'operatorname' || cmd === 'rm') { const g = readMathGroup(s, i); out += `<span class="m-rm">${parseMathExpr(g.content)}</span>`; i = g.next; continue; }
      if (cmd === 'mathbf' || cmd === 'boldsymbol' || cmd === 'bf') { const g = readMathGroup(s, i); out += `<strong>${parseMathExpr(g.content)}</strong>`; i = g.next; continue; }
      if (cmd === 'mathscr' || cmd === 'mathcal') { const g = readMathGroup(s, i); out += (g.content.trim() === 'E') ? 'ℰ' : `<em>${escapeHtml(g.content)}</em>`; i = g.next; continue; }
      if (cmd in MATH_SYMS) { out += MATH_SYMS[cmd]; continue; }
      out += escapeHtml(cmd); continue;
    }
    if (ch === '^') { const g = readMathGroup(s, i + 1); out += (g.content === '\\circ' || g.content === '\\degree') ? '°' : `<sup>${parseMathExpr(g.content)}</sup>`; i = g.next; continue; }
    if (ch === '_') { const g = readMathGroup(s, i + 1); out += `<sub>${parseMathExpr(g.content)}</sub>`; i = g.next; continue; }
    if (ch === '{' || ch === '}') { i++; continue; }
    out += escapeHtml(ch); i++;
  }
  return out;
}

const PHYSICS_DIAGRAMS = {
  wedge: {
    cap: '空气劈尖干涉测细丝直径示意图（点击可放大查看标注）',
    svg: `<svg viewBox="0 0 480 185" fill="none" xmlns="http://www.w3.org/2000/svg">
      <g stroke="var(--accent)" stroke-width="1.5">
        <line x1="150" y1="14" x2="150" y2="54"/><polygon points="150,58 146,49 154,49" fill="var(--accent)"/>
        <line x1="230" y1="14" x2="230" y2="48"/><polygon points="230,52 226,43 234,43" fill="var(--accent)"/>
        <line x1="310" y1="14" x2="310" y2="42"/><polygon points="310,46 306,37 314,37" fill="var(--accent)"/>
      </g>
      <text x="330" y="34" fill="var(--accent)" font-size="13" font-weight="600">单色入射光 λ</text>
      <polygon points="56,118 392,70 396,86 58,128" fill="var(--accent-soft)" stroke="var(--text-sec)" stroke-width="1.6"/>
      <rect x="56" y="128" width="340" height="16" fill="var(--accent-soft)" stroke="var(--text-sec)" stroke-width="1.6"/>
      <circle cx="384" cy="107" r="19" fill="var(--muted)" fill-opacity="0.35" stroke="var(--text)" stroke-width="1.8"/>
      <text x="384" y="111" fill="var(--text)" font-size="11" font-weight="700" text-anchor="middle">细丝</text>
      <line x1="422" y1="62" x2="422" y2="85" stroke="var(--err)" stroke-width="1.5"/><polygon points="422,88 418,80 426,80" fill="var(--err)"/>
      <line x1="422" y1="150" x2="422" y2="131" stroke="var(--err)" stroke-width="1.5"/><polygon points="422,128 418,136 426,136" fill="var(--err)"/>
      <text x="434" y="112" fill="var(--err)" font-size="14" font-weight="700">d</text>
      <line x1="56" y1="162" x2="384" y2="162" stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="5 4"/>
      <line x1="56" y1="152" x2="56" y2="170" stroke="var(--accent)" stroke-width="1.5"/>
      <line x1="384" y1="152" x2="384" y2="170" stroke="var(--accent)" stroke-width="1.5"/>
      <text x="220" y="179" fill="var(--accent)" font-size="14" font-weight="700" text-anchor="middle">L</text>
      <text x="210" y="121" fill="var(--muted)" font-size="12">空气膜 (n=1)</text>
      <text x="46" y="140" fill="var(--text)" font-size="11" text-anchor="end">棱边(暗纹)</text>
    </svg>`
  },
  antireflect: {
    cap: '镜头增透膜光路与半波损失示意图（点击可放大）',
    svg: `<svg viewBox="0 0 480 185" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="20" y="12" width="440" height="48" fill="var(--surface)" stroke="var(--border)"/>
      <rect x="20" y="60" width="440" height="58" fill="var(--accent-soft)" stroke="var(--border-strong)"/>
      <rect x="20" y="118" width="440" height="54" fill="var(--surface-hover)" stroke="var(--border-strong)"/>
      <text x="34" y="40" fill="var(--text-sec)" font-size="12.5" font-weight="600">空气 n₁ = 1</text>
      <text x="34" y="93" fill="var(--accent)" font-size="12.5" font-weight="700">增透膜 n₂</text>
      <text x="34" y="149" fill="var(--text)" font-size="12.5" font-weight="600">镜头玻璃 n₃ (n₁ &lt; n₂ &lt; n₃)</text>
      <line x1="175" y1="18" x2="215" y2="60" stroke="var(--text)" stroke-width="1.8"/>
      <line x1="215" y1="60" x2="255" y2="18" stroke="var(--accent)" stroke-width="1.8"/>
      <line x1="215" y1="60" x2="245" y2="118" stroke="var(--text-sec)" stroke-width="1.6"/>
      <line x1="245" y1="118" x2="275" y2="60" stroke="var(--accent)" stroke-width="1.6"/>
      <line x1="275" y1="60" x2="315" y2="18" stroke="var(--accent)" stroke-width="1.8"/>
      <circle cx="215" cy="60" r="3.5" fill="var(--err)"/><circle cx="245" cy="118" r="3.5" fill="var(--err)"/>
      <text x="256" y="29" fill="var(--accent)" font-size="12" font-weight="700">反射光 1</text>
      <text x="316" y="29" fill="var(--accent)" font-size="12" font-weight="700">反射光 2</text>
      <text x="292" y="75" fill="var(--err)" font-size="11.5">上表面: 疏→密 (有λ/2)</text>
      <text x="260" y="135" fill="var(--err)" font-size="11.5">下表面: 疏→密 (有λ/2)</text>
      <line x1="432" y1="60" x2="432" y2="118" stroke="var(--text)" stroke-width="1.4"/>
      <line x1="426" y1="60" x2="438" y2="60" stroke="var(--text)" stroke-width="1.4"/>
      <line x1="426" y1="118" x2="438" y2="118" stroke="var(--text)" stroke-width="1.4"/>
      <text x="444" y="94" fill="var(--text)" font-size="13" font-weight="700">d</text>
    </svg>`
  },
  doubleslit: {
    cap: '杨氏双缝干涉光路几何关系图（点击可放大）',
    svg: `<svg viewBox="0 0 480 180" fill="none" xmlns="http://www.w3.org/2000/svg">
      <line x1="90" y1="16" x2="90" y2="56" stroke="var(--text)" stroke-width="3.5"/>
      <line x1="90" y1="68" x2="90" y2="112" stroke="var(--text)" stroke-width="3.5"/>
      <line x1="90" y1="124" x2="90" y2="164" stroke="var(--text)" stroke-width="3.5"/>
      <line x1="400" y1="16" x2="400" y2="164" stroke="var(--text)" stroke-width="3"/>
      <line x1="90" y1="90" x2="400" y2="90" stroke="var(--muted)" stroke-width="1.2" stroke-dasharray="5 4"/>
      <line x1="90" y1="62" x2="400" y2="38" stroke="var(--accent)" stroke-width="1.6"/>
      <line x1="90" y1="118" x2="400" y2="38" stroke="var(--accent)" stroke-width="1.6"/>
      <circle cx="400" cy="38" r="3.5" fill="var(--err)"/><circle cx="400" cy="90" r="3" fill="var(--text)"/>
      <text x="76" y="66" fill="var(--text)" font-size="12" font-weight="700" text-anchor="end">S₁</text>
      <text x="76" y="122" fill="var(--text)" font-size="12" font-weight="700" text-anchor="end">S₂</text>
      <line x1="56" y1="62" x2="56" y2="118" stroke="var(--err)" stroke-width="1.3"/>
      <text x="46" y="94" fill="var(--err)" font-size="13" font-weight="700" text-anchor="end">d</text>
      <text x="410" y="42" fill="var(--err)" font-size="12.5" font-weight="700">P(x)</text>
      <text x="410" y="94" fill="var(--text)" font-size="12">O(中央明纹)</text>
      <line x1="90" y1="154" x2="400" y2="154" stroke="var(--text-sec)" stroke-width="1.3" stroke-dasharray="4 3"/>
      <text x="245" y="170" fill="var(--text)" font-size="13" font-weight="700" text-anchor="middle">缝屏距离 D (D ≫ d)</text>
    </svg>`
  },
  polarizer: {
    cap: '双偏振片起偏与检偏光路图（点击可放大）',
    svg: `<svg viewBox="0 0 480 165" fill="none" xmlns="http://www.w3.org/2000/svg">
      <line x1="24" y1="84" x2="452" y2="84" stroke="var(--accent)" stroke-width="2"/><polygon points="456,84 446,79 446,89" fill="var(--accent)"/>
      <ellipse cx="155" cy="84" rx="16" ry="52" fill="var(--accent-soft)" stroke="var(--text)" stroke-width="1.8"/>
      <line x1="155" y1="42" x2="155" y2="126" stroke="var(--err)" stroke-width="1.8"/>
      <ellipse cx="315" cy="84" rx="16" ry="52" fill="var(--accent-soft)" stroke="var(--text)" stroke-width="1.8"/>
      <line x1="302" y1="46" x2="328" y2="122" stroke="var(--err)" stroke-width="1.8"/>
      <text x="72" y="64" fill="var(--text)" font-size="12.5" font-weight="600" text-anchor="middle">自然光 I₀</text>
      <text x="155" y="152" fill="var(--text)" font-size="12" font-weight="700" text-anchor="middle">起偏器 P₁</text>
      <text x="236" y="64" fill="var(--accent)" font-size="12.5" font-weight="700" text-anchor="middle">线偏振光 I₀/2</text>
      <text x="315" y="152" fill="var(--text)" font-size="12" font-weight="700" text-anchor="middle">检偏器 P₂ (夹角θ)</text>
      <text x="404" y="64" fill="var(--err)" font-size="12.5" font-weight="700" text-anchor="middle">I = (I₀/2)cos²θ</text>
    </svg>`
  },
  capacitor: {
    cap: '平行板电容器与电介质/位移传感结构图（点击可放大）',
    svg: `<svg viewBox="0 0 480 175" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="96" y="34" width="248" height="14" rx="2" fill="var(--text)" fill-opacity="0.18" stroke="var(--text)" stroke-width="1.8"/>
      <rect x="96" y="122" width="248" height="14" rx="2" fill="var(--text)" fill-opacity="0.18" stroke="var(--text)" stroke-width="1.8"/>
      <rect x="112" y="54" width="216" height="62" rx="4" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="1.4" stroke-dasharray="5 3"/>
      <text x="220" y="88" fill="var(--accent)" font-size="13" font-weight="700" text-anchor="middle">电介质 εᵣ（极化削弱内场）</text>
      <text x="220" y="25" fill="var(--err)" font-size="12.5" font-weight="700" text-anchor="middle">上极板 (+Q，面积 S)</text>
      <text x="220" y="156" fill="var(--accent)" font-size="12.5" font-weight="700" text-anchor="middle">下极板 (-Q，面积 S)</text>
      <line x1="368" y1="48" x2="368" y2="122" stroke="var(--err)" stroke-width="1.6"/>
      <line x1="361" y1="48" x2="375" y2="48" stroke="var(--err)" stroke-width="1.5"/>
      <line x1="361" y1="122" x2="375" y2="122" stroke="var(--err)" stroke-width="1.5"/>
      <text x="382" y="89" fill="var(--err)" font-size="13.5" font-weight="700">间距 d</text>
    </svg>`
  },
  singleslit: {
    cap: '单缝夫琅禾费衍射半波带法示意图（点击可放大）',
    svg: `<svg viewBox="0 0 480 175" fill="none" xmlns="http://www.w3.org/2000/svg">
      <line x1="88" y1="16" x2="88" y2="56" stroke="var(--text)" stroke-width="3.5"/>
      <line x1="88" y1="120" x2="88" y2="160" stroke="var(--text)" stroke-width="3.5"/>
      <line x1="88" y1="56" x2="146" y2="114" stroke="var(--err)" stroke-width="1.4" stroke-dasharray="4 3"/>
      <line x1="88" y1="56" x2="255" y2="36" stroke="var(--accent)" stroke-width="1.6"/>
      <line x1="88" y1="120" x2="255" y2="100" stroke="var(--accent)" stroke-width="1.6"/>
      <ellipse cx="262" cy="88" rx="11" ry="64" fill="var(--accent-soft)" stroke="var(--text-sec)" stroke-width="1.5"/>
      <line x1="262" y1="36" x2="404" y2="52" stroke="var(--accent)" stroke-width="1.6"/>
      <line x1="262" y1="100" x2="404" y2="52" stroke="var(--accent)" stroke-width="1.6"/>
      <line x1="404" y1="18" x2="404" y2="158" stroke="var(--text)" stroke-width="2.5"/>
      <circle cx="404" cy="52" r="3.5" fill="var(--err)"/>
      <text x="64" y="92" fill="var(--err)" font-size="13" font-weight="700" text-anchor="end">缝宽 a</text>
      <text x="262" y="167" fill="var(--text-sec)" font-size="11.5" text-anchor="middle">凸透镜(焦距 f)</text>
      <text x="412" y="56" fill="var(--err)" font-size="12" font-weight="700">P(φ)</text>
      <text x="166" y="128" fill="var(--err)" font-size="11.5">Δ = a·sinφ</text>
    </svg>`
  }
};

function renderDiagramHtml(key, forPrint) {
  if (!key || !PHYSICS_DIAGRAMS[key]) return '';
  const d = PHYSICS_DIAGRAMS[key];
  const clickAttr = forPrint ? '' : ` onclick="openDiagramModal('${jsAttr(key)}')" title="点击放大示意图"`;
  return `<figure class="phys-fig"${clickAttr}>${d.svg}<figcaption class="phys-fig-cap">${escapeHtml(d.cap)}</figcaption></figure>`;
}

/* ================= 完整 Markdown + 公式富文本解析 ================= */
function escapeHtml(str) { return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function jsAttr(str) { return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function renderInline(rawText) {
  const tokens = [];
  let work = String(rawText || '');
  work = work.replace(/`([^`\n]+)`/g, (_, code) => { const idx = tokens.length; tokens.push(`<code>${escapeHtml(code)}</code>`); return `\u0001TK${idx}\u0002`; });
  work = work.replace(/\$\$([^$\n]+?)\$\$/g, (_, tex) => { const idx = tokens.length; tokens.push(`<span class="math-inline">${parseMathExpr(tex.trim())}</span>`); return `\u0001TK${idx}\u0002`; });
  work = work.replace(/(^|[^\\])\$(?!\s)([^$\n]*?\\[^$\n]*?)\s+\$/g, (m, pre, tex) => { const idx = tokens.length; tokens.push(`<span class="math-inline">${parseMathExpr(tex.trim())}</span>`); return `${pre}\u0001TK${idx}\u0002`; });
  work = work.replace(/(^|[^\\])\$(?!\s)([^$\n]+?)(?<!\s)\$/g, (m, pre, tex) => { const idx = tokens.length; tokens.push(`<span class="math-inline">${parseMathExpr(tex.trim())}</span>`); return `${pre}\u0001TK${idx}\u0002`; });
  let out = escapeHtml(work);
  out = out.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[\s（(【：:>])\*([^\s*][^*\n]*?[^\s*]|[^\s*])\*(?=[\s）)】。，、；：:!?,<]|$)/g, '$1<em>$2</em>');
  return out.replace(/\u0001TK(\d+)\u0002/g, (_, idx) => tokens[Number(idx)]);
}

function isListLine(line) { return /^(\s*)(?:[-*+]\s+|(\d{1,2})\.\s+)(.+)$/.test(line); }
function parseListMatch(line) {
  const ulM = line.match(/^(\s*)[-*+]\s+(.+)$/);
  if (ulM) return { indent: ulM[1].replace(/\t/g, '  ').length, kind: 'ul', start: 1, text: ulM[2] };
  const olM = line.match(/^(\s*)(\d{1,2})\.\s+(.+)$/);
  if (olM) return { indent: olM[1].replace(/\t/g, '  ').length, kind: 'ol', start: Number(olM[2]), text: olM[3] };
  return null;
}
function parseListBlock(lines, startIdx) {
  const first = parseListMatch(lines[startIdx]);
  if (!first) return { html: '', nextIdx: startIdx };
  const baseIndent = first.indent, listKind = first.kind, items = [];
  let i = startIdx;
  while (i < lines.length) {
    if (lines[i].trim() === '') {
      let j = i + 1; while (j < lines.length && lines[j].trim() === '') j++;
      if (j < lines.length) { const peek = parseListMatch(lines[j]); if (peek && peek.indent === baseIndent && peek.kind === listKind) { i = j; continue; } }
      break;
    }
    const m = parseListMatch(lines[i]);
    if (!m || m.indent < baseIndent || (m.indent === baseIndent && m.kind !== listKind)) break;
    if (m.indent > baseIndent) { const nested = parseListBlock(lines, i); if (items.length) items[items.length - 1] += nested.html; else items.push(nested.html); i = nested.nextIdx; continue; }
    let itemHtml = renderInline(m.text);
    i++;
    while (i < lines.length) {
      const curRaw = lines[i], curTrim = curRaw.trim();
      if (curTrim === '' || /^__CODEBLOCK_(\d+)__$/.test(curTrim) || /^#{1,6}\s+/.test(curTrim) || /^>\s?/.test(curTrim)) break;
      const nxtM = parseListMatch(curRaw);
      if (nxtM) { if (nxtM.indent > baseIndent) { const nested = parseListBlock(lines, i); itemHtml += nested.html; i = nested.nextIdx; continue; } break; }
      if (curRaw.startsWith('  ') || curRaw.startsWith('\t')) { itemHtml += `<br>${renderInline(curTrim)}`; i++; } else break;
    }
    items.push(itemHtml);
  }
  const tag = listKind === 'ol' ? 'ol' : 'ul';
  const startAttr = (listKind === 'ol' && first.start !== 1) ? ` start="${first.start}"` : '';
  return { html: `<${tag} class="rt-${tag}"${startAttr}>${items.map(it => `<li>${it}</li>`).join('')}</${tag}>`, nextIdx: i };
}

function highlightJavaCode(rawCode) {
  const src = String(rawCode || '');
  const tokenRe = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|@[A-Za-z_][A-Za-z0-9_]*|\b(?:public|private|protected|class|interface|abstract|extends|implements|static|final|void|return|new|this|super|if|else|for|while|do|switch|case|default|break|continue|try|catch|finally|throw|throws|import|package|int|long|short|byte|double|float|char|boolean|true|false|null|instanceof|synchronized|transient|volatile|enum|var)\b|\b[A-Z][A-Za-z0-9_]*\b|\b\d+(?:\.\d+)?[lLfFdD]?\b)/g;
  let out = '', last = 0, m;
  while ((m = tokenRe.exec(src)) !== null) {
    if (m.index > last) out += escapeHtml(src.slice(last, m.index));
    const tok = m[0];
    let cls = '';
    if (tok.startsWith('//') || tok.startsWith('/*')) cls = 'hl-cm';
    else if (tok.startsWith('"') || tok.startsWith("'")) cls = 'hl-str';
    else if (tok.startsWith('@')) cls = 'hl-ann';
    else if (/^\d/.test(tok)) cls = 'hl-num';
    else if (/^[A-Z]/.test(tok)) cls = 'hl-ty';
    else cls = 'hl-kw';
    out += `<span class="${cls}">${escapeHtml(tok)}</span>`;
    last = tokenRe.lastIndex;
  }
  if (last < src.length) out += escapeHtml(src.slice(last));
  return out;
}

function formatRichText(raw) {
  const text = String(raw || '').replace(/\r\n/g, '\n');
  const codeBlocks = [];
  let placeholderText = text.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const idx = codeBlocks.length;
    const langLow = String(lang || '').toLowerCase();
    const langLbl = lang ? lang.toUpperCase() : 'CODE';
    const cleanCode = code.replace(/\n$/, '');
    const renderedCode = langLow === 'java' ? highlightJavaCode(cleanCode) : escapeHtml(cleanCode);
    codeBlocks.push(`<div class="code-box"><div class="code-box-head"><span>${escapeHtml(langLbl)}</span><button class="code-copy-btn" type="button" onclick="copyCodeBlock(this)">复制代码</button></div><pre>${renderedCode}</pre></div>`);
    return `\n__CODEBLOCK_${idx}__\n`;
  });
  placeholderText = placeholderText.replace(/\$\$([\s\S]*?)\$\$/g, (_, tex) => {
    const idx = codeBlocks.length; codeBlocks.push(`<div class="math-block">${parseMathExpr(tex.trim())}</div>`); return `\n__CODEBLOCK_${idx}__\n`;
  });
  const lines = placeholderText.split('\n'), out = [];
  let i = 0;
  const isTableHeaderAt = idx => {
    if (idx + 1 >= lines.length) return false;
    const t = lines[idx].trim();
    return t.startsWith('|') && t.endsWith('|') && /^\|\s*[-:]+(\s*\|\s*[-:]+)*\s*\|$/.test(lines[idx + 1].trim());
  };

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (trimmed === '') { i++; continue; }
    const cbMatch = trimmed.match(/^__CODEBLOCK_(\d+)__$/);
    if (cbMatch) { out.push(codeBlocks[Number(cbMatch[1])]); i++; continue; }
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) { out.push('<hr class="rt-hr">'); i++; continue; }

    const hMatch = trimmed.match(/^(#{1,6})\s+(.+?)(?:\s+#+)?$/);
    if (hMatch) {
      const tag = hMatch[1].length >= 4 ? 'h4' : 'h3', cls = hMatch[1].length >= 4 ? 'rt-h4' : 'rt-h3';
      out.push(`<${tag} class="${cls}">${renderInline(hMatch[2])}</${tag}>`); i++; continue;
    }
    if (trimmed.startsWith('>')) {
      const qLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) { qLines.push(lines[i].trim().replace(/^>\s?/, '')); i++; }
      out.push(`<blockquote class="rt-quote">${qLines.map(renderInline).join('<br>')}</blockquote>`); continue;
    }
    if (isTableHeaderAt(i)) {
      const splitTableRow = row => {
        const inner = row.trim().slice(1, -1), cells = []; let cur = '', inCode = false, inMath = false;
        for (let k = 0; k < inner.length; k++) {
          const ch = inner[k];
          if (ch === '\\' && k + 1 < inner.length) { cur += ch + inner[++k]; continue; }
          if (ch === '`' && !inMath) { inCode = !inCode; cur += ch; continue; }
          if (ch === '$' && !inCode) { inMath = !inMath; cur += ch; continue; }
          if (ch === '|' && !inCode && !inMath) { cells.push(cur); cur = ''; continue; }
          cur += ch;
        }
        cells.push(cur); return cells;
      };
      const parseCells = row => splitTableRow(row).map(c => c.trim().split(/<br\s*\/?>/i).map(seg => renderInline(seg.trim())).join('<br>'));
      const headers = parseCells(trimmed); i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) { bodyRows.push(parseCells(lines[i])); i++; }
      out.push(`<div class="tbl-wrap"><table class="data-tbl"><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${bodyRows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (isListLine(lines[i])) { const p = parseListBlock(lines, i); if (p.html) out.push(p.html); i = Math.max(i + 1, p.nextIdx); continue; }

    const paraLines = [];
    while (i < lines.length) {
      const rawLine = lines[i], cur = rawLine.trim();
      if (cur === '' || /^__CODEBLOCK_(\d+)__$/.test(cur) || /^(#{1,6})\s+/.test(cur) ||
          /^(?:---+|\*\*\*+|___+)$/.test(cur) || cur.startsWith('>') || isTableHeaderAt(i) || isListLine(rawLine)) break;
      paraLines.push(renderInline(rawLine)); i++;
    }
    if (paraLines.length) out.push(`<p>${paraLines.join('<br>')}</p>`);
  }
  return out.join('');
}

function renderAnalysisBlocks(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  const regex = /【([^】]+)】/g, matches = [...text.matchAll(regex)];
  if (!matches.length) return `<div class="sec-block"><div class="sec-body">${formatRichText(text)}</div></div>`;
  const blocks = [];
  if (matches[0].index > 0) { const pre = text.slice(0, matches[0].index).trim(); if (pre) blocks.push(`<div class="sec-block"><div class="sec-body">${formatRichText(pre)}</div></div>`); }
  for (let i = 0; i < matches.length; i++) {
    const title = matches[i][1], start = matches[i].index + matches[i][0].length, end = i + 1 < matches.length ? matches[i + 1].index : text.length;
    const body = text.slice(start, end).trim(); if (!body) continue;
    const errCls = (title.includes('勘误') || title.includes('易错') || title.includes('误区') || title.includes('错因')) ? ' is-errata' : '';
    blocks.push(`<div class="sec-block${errCls}"><div class="sec-title">${escapeHtml(title)}</div><div class="sec-body">${formatRichText(body)}</div></div>`);
  }
  return `<div class="sec-grid">${blocks.join('')}</div>`;
}

/* ================= 1. 学习总览 ================= */

const el=id=>document.getElementById(id), esc=escapeHtml;
const lessons=()=>curSubject().knowledgeBase.flatMap(c=>c.sections);
const topic=k=>lessons().find(z=>z.k===k);
const allDone=()=>curRec().studied ||= {};
function pageArt(id){
 const INK='#315fbe',DEEP='#2755b9',MID='#537ad6',SOFT='#dce8ff',PALE='#eef4ff',ACC='#ed944e',ACC2='#f6c99b';
 const grid=`<defs><pattern id="paDots" width="16" height="16" patternUnits="userSpaceOnUse"><circle fill="#7495d6" r="1.2" cx="2" cy="2"/></pattern></defs><rect x="-120" y="-120" width="680" height="520" fill="url(#paDots)" opacity=".38"/>`;
 const A={};
 /* 大学物理 CⅡ：电磁波 + 轨道电子 */
 A.phys_c2=(()=>{let paths='';for(let i=0;i<32;i++){const t=i/31,ink=i%5===0?'#2755b9':'#537ad6';paths+=`<path d="M -15 ${132+t*35} C 68 ${210-t*220} 76 ${-115+t*365} 188 112 S 305 ${365-360*t} 411 ${72+t*45}" stroke="${ink}" opacity="${.35+.55*t}"/>`}
  return `<g fill="none" stroke-width="1.05" class="pa-breathe">${paths}</g>
  <ellipse cx="188" cy="112" rx="86" ry="34" transform="rotate(-16 188 112)" fill="none" stroke="${MID}" stroke-width="1.1" stroke-dasharray="3 6" opacity=".8"/>
  <g fill="none" stroke="${ACC}" stroke-width="1.6"><circle class="pa-ripple" cx="188" cy="112" r="16"/><circle class="pa-ripple" cx="188" cy="112" r="16" style="animation-delay:1.1s"/><circle class="pa-ripple" cx="188" cy="112" r="16" style="animation-delay:2.2s"/></g>
  <circle r="5.2" fill="${ACC}" stroke="#fff" stroke-width="1.6"><animateMotion dur="9s" repeatCount="indefinite" path="M270.7 88.3 A86 34 -16 1 1 105.3 135.7 A86 34 -16 1 1 270.7 88.3"/></circle>
  <circle cx="188" cy="112" r="7" fill="${ACC}" stroke="#fff" stroke-width="2"/>`})();
 /* Java：代码括号 + 斜杠 */
 A.java=`<g fill="none" stroke="#3964c3" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">${Array.from({length:7},(_,i)=>`<g transform="translate(${i*5},${-i*4})" opacity="${.12+i/8}"><path class="pa-seq" style="animation-delay:${(i*.16).toFixed(2)}s" d="M135 86L67 139L135 192M228 86L296 139L228 192"/></g>`).join('')}<path class="pa-slash" stroke="${ACC}" stroke-width="9" d="M171 184L228 62"/></g>`;
 /* 数据库：分层存储 + 写入的数据点 */
 A.db=`<g fill="${SOFT}" stroke="${INK}" stroke-width="1.7">${[160,132,104,76].map(y=>`<path d="M91 ${y-19}v21a95 29 0 0 0 190 0v-21"/><ellipse cx="186" cy="${y-19}" rx="95" ry="29"/>`).join('')}</g>
 <g class="pa-drop"><circle cx="240" cy="112" r="6" fill="${ACC}" stroke="#fff" stroke-width="1.5"/></g>
 <g class="pa-drop" style="animation-delay:1.45s"><circle cx="158" cy="112" r="4.6" fill="${MID}"/></g>`;
 /* 思想道德与法治：天平（法治）+ 书与星 */
 A.sxdd=`<circle cx="250" cy="50" r="34" fill="${ACC}" opacity=".12" class="pa-glow"/>
 <g stroke="${INK}" stroke-width="2.2" fill="none" stroke-linecap="round"><path d="M250 172V70"/><path d="M212 176h76" stroke-width="3.4"/><path d="M228 172l6-12h32l6 12" fill="${SOFT}"/></g>
 <g class="pa-swing" style="transform-origin:250px 68px">
  <path d="M184 68h132" stroke="${DEEP}" stroke-width="3.2" stroke-linecap="round"/>
  <circle cx="250" cy="68" r="5.4" fill="${ACC}"/>
  <path d="M188 68L166 112M188 68l22 44M312 68l-22 44M312 68l22 44" stroke="${MID}" stroke-width="1.4" fill="none" stroke-linecap="round"/>
  <path d="M146 112h84c0 22-19 34-42 34s-42-12-42-34z" fill="${SOFT}" stroke="${INK}" stroke-width="1.8"/>
  <path d="M270 112h84c0 22-19 34-42 34s-42-12-42-34z" fill="${SOFT}" stroke="${INK}" stroke-width="1.8"/>
  <g fill="#fff" stroke="${DEEP}" stroke-width="1.4"><rect x="170" y="102" width="40" height="9" rx="2"/><rect x="175" y="93" width="30" height="9" rx="2" fill="${PALE}"/></g>
  <path d="M312 82l5.2 11 12 1.6-9 8 2.6 12.2-10.8-6.2-10.8 6.2 2.6-12.2-9-8 12-1.6z" fill="${ACC}" stroke="#fff" stroke-width="1.2"/>
 </g>`;
 /* 中国近代史纲要：卷轴 + 时间轴 */
 A.jds=`<g class="pa-float" style="animation-duration:5.4s">
  <rect x="154" y="62" width="16" height="102" rx="8" fill="${SOFT}" stroke="${INK}" stroke-width="1.8"/>
  <rect x="330" y="62" width="16" height="102" rx="8" fill="${SOFT}" stroke="${INK}" stroke-width="1.8"/>
  <rect x="166" y="68" width="168" height="90" fill="#f6f9ff" stroke="${INK}" stroke-width="1.8"/>
  <path d="M184 102h134" stroke="${MID}" stroke-width="1.4" stroke-dasharray="2 5"/>
  ${[192,218,244,270,296,316].map((x,i)=>`<circle class="pa-pulse" style="animation-delay:${(i*.22).toFixed(2)}s" cx="${x}" cy="102" r="${i===3?4.4:3.2}" fill="${i===3?ACC:MID}"/>`).join('')}
  <g class="pa-slide"><circle cx="186" cy="102" r="6.2" fill="${ACC}" stroke="#fff" stroke-width="1.6"/></g>
  <path d="M184 130h58M258 130h46M184 142h36M236 142h54" stroke="${INK}" stroke-width="2" stroke-linecap="round" opacity=".38"/>
 </g>`;
 /* 毛概：飘扬的旗帜 + 五角星 */
 A.mg=`<circle cx="246" cy="96" r="70" fill="${ACC}" opacity=".1" class="pa-glow"/>
 <path d="M194 44v142" stroke="${DEEP}" stroke-width="3.4" stroke-linecap="round"/><circle cx="194" cy="42" r="5.6" fill="${ACC}"/>
 <g class="pa-wave">
  <path d="M198 54C 224 40 248 66 274 60 S 302 50 322 56 L 322 118 C 304 112 286 128 260 122 S 222 104 198 116 Z" fill="${ACC2}" stroke="${ACC}" stroke-width="1.8" stroke-linejoin="round"/>
  <path d="M202 78C 228 68 250 88 274 82 S 300 72 318 76M202 96C 228 88 250 104 274 100 S 300 92 318 96" fill="none" stroke="${ACC}" stroke-width="1.4" opacity=".5"/>
  <path class="pa-pulse" style="animation-delay:.4s" d="M226 60l4.6 9.4 10.4.9-7.4 6.6 2.1 10-9.7-5.4-9.7 5.4 2.1-10-7.4-6.6 10.4-.9z" fill="#fff" stroke="${ACC}" stroke-width="1.2"/>
 </g>
 <g class="pa-float"><circle cx="180" cy="80" r="3" fill="${MID}" opacity=".55"/><circle cx="184" cy="114" r="2.2" fill="${MID}" opacity=".45"/><circle cx="178" cy="142" r="2.6" fill="${ACC}" opacity=".45"/></g>`;
 /* 高数：坐标系 + 曲线绘制 + 动点 */
 A.gs=`<g stroke="${MID}" stroke-width="1.6" fill="none" stroke-linecap="round"><path d="M162 168H366"/><path d="M182 180V54"/><path d="M366 168l-9-4.5v9zM182 54l-4.5 9h9z" fill="${MID}" stroke="none"/></g>
 <g stroke="#9fb4dc" stroke-width="1" stroke-dasharray="2 4"><path d="M182 128H360M182 88H360M222 168V58M262 168V58M302 168V58M342 168V58"/></g>
 <path d="M196 70Q268 214 360 78L360 168H196Z" fill="${SOFT}" opacity=".5" class="pa-breathe"/>
 <path d="M196 70Q268 214 360 78" fill="none" stroke="${DEEP}" stroke-width="3" stroke-linecap="round" pathLength="100" class="pa-draw"/>
 <circle r="6.4" fill="${ACC}" stroke="#fff" stroke-width="1.8"><animateMotion dur="4.6s" repeatCount="indefinite" path="M196 70Q268 214 360 78"/></circle>
 <text x="292" y="60" font-size="30" font-family="Georgia, 'Times New Roman', serif" font-style="italic" fill="${MID}" opacity=".3">∫</text>
 <text x="330" y="196" font-size="15" font-family="Georgia, 'Times New Roman', serif" font-style="italic" fill="${MID}" opacity=".3">f(x)</text>`;
 /* 线性代数：矩阵 + 旋转特征向量 */
 A.xd=`<g fill="none" stroke="${DEEP}" stroke-width="2.6" stroke-linecap="round"><path d="M190 50h-14v120h14"/><path d="M330 50h14v120h-14"/></g>
 ${[0,1,2].map(r=>[0,1,2].map(c=>{const diag=r===c;return `<rect class="${diag?'pa-pulse':''}" style="animation-delay:${((r+c)*.22).toFixed(2)}s" x="${206+c*40}" y="${58+r*38}" width="30" height="30" rx="6" fill="${diag?SOFT:'#f6f9ff'}" stroke="${diag?INK:'#9fb4dc'}" stroke-width="${diag?1.8:1.2}"/>`}).join('')).join('')}
 <circle cx="352" cy="112" r="24" fill="none" stroke="${MID}" stroke-width="1.2" stroke-dasharray="3 4"/>
 <g class="pa-spin" style="transform-origin:352px 112px;animation-duration:7s"><circle cx="376" cy="112" r="5.2" fill="${ACC}" stroke="#fff" stroke-width="1.4"/></g>
 <circle cx="352" cy="112" r="4" fill="${DEEP}"/>`;
 /* 考古学：陶罐 + 地层 + 浮尘 */
 A.kg=`<g stroke="${MID}" stroke-width="1.4" fill="none" opacity=".6">
   <path d="M160 174c24-9 48-9 70 0s50 9 80 0 52-6 72 0" class="pa-drift"/>
   <path d="M178 190c22-7 46-7 66 0s48 7 76 0 44-4 62 0" opacity=".65" class="pa-drift" style="animation-delay:-2.6s"/>
 </g>
 <g class="pa-float" style="animation-duration:5s">
   <path d="M250 64v10c0 8-24 15-24 40 0 25 16 36 38 36s38-11 38-36c0-25-24-32-24-40V64z" fill="${SOFT}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
   <path d="M236 82c-7 3-10 9-9 15M292 82c7 3 10 9 9 15" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
   <path d="M246 60h36" stroke="${DEEP}" stroke-width="3" stroke-linecap="round"/>
   <path d="M232 110h64M233 121h62" stroke="${MID}" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>
   <path d="M246 140c5 4 11 6 18 6s13-2 18-6" fill="none" stroke="${MID}" stroke-width="1.4" opacity=".7"/>
   <circle class="pa-pulse" cx="264" cy="115" r="4.4" fill="${ACC}"/>
 </g>
 <g fill="${MID}"><circle class="pa-blink" cx="206" cy="92" r="2.6" opacity=".5"/><circle class="pa-blink" style="animation-delay:-.7s" cx="322" cy="80" r="2.2" opacity=".5"/><circle class="pa-blink" style="animation-delay:-1.3s" cx="332" cy="132" r="2.8" fill="${ACC}" opacity=".55"/><circle class="pa-blink" style="animation-delay:-.4s" cx="200" cy="140" r="2.4" opacity=".45"/></g>`;
 /* 现代汉语：米字格 + 书写“文”字 */
 A.xdhy=`<g stroke="#9fb4dc" stroke-width="1.2" fill="none"><rect x="212" y="44" width="112" height="112" rx="4" fill="#f6f9ff"/><path d="M212 100h112M268 44v112" stroke-dasharray="3 5"/><path d="M212 44l112 112M324 44L212 156" stroke-dasharray="3 5" opacity=".7"/></g>
 <g fill="none" stroke="${DEEP}" stroke-width="5.4" stroke-linecap="round" stroke-linejoin="round">
  <path pathLength="100" class="pa-write" style="animation-delay:0s" d="M262 62l9 12"/>
  <path pathLength="100" class="pa-write" style="animation-delay:.5s" d="M226 90h84"/>
  <path pathLength="100" class="pa-write" style="animation-delay:1s" d="M268 88c-2 24-20 46-52 64"/>
  <path pathLength="100" class="pa-write" style="animation-delay:1.5s" d="M268 88c4 26 22 46 50 62"/>
 </g>
 <rect class="pa-fade" x="334" y="140" width="9" height="16" rx="2" fill="${ACC}"/>
 <text x="334" y="72" font-size="17" font-family="Georgia, 'Times New Roman', serif" font-style="italic" fill="${MID}" opacity=".55">wén</text>`;
 /* 概率论与数理统计：正态曲线 + 骰子与硬币 */
 A.gl=`<g stroke="${MID}" stroke-width="1.6" fill="none" stroke-linecap="round"><path d="M170 166H366"/><path d="M184 176V52"/></g>
 <path d="M180 166C 220 166 226 64 270 64 S 320 166 360 166Z" fill="${SOFT}" opacity=".65" class="pa-breathe"/>
 <path d="M180 166C 220 166 226 64 270 64 S 320 166 360 166" fill="none" stroke="${DEEP}" stroke-width="2.6" stroke-linecap="round"/>
 <path d="M270 66V166" stroke="${ACC}" stroke-width="1.4" stroke-dasharray="4 5" class="pa-dashline"/>
 <circle r="6" fill="${ACC}" stroke="#fff" stroke-width="1.6"><animateMotion dur="5.2s" repeatCount="indefinite" path="M180 166C 220 166 226 64 270 64 S 320 166 360 166"/></circle>
 <g class="pa-float"><rect x="320" y="58" width="30" height="30" rx="7" fill="#fff" stroke="${INK}" stroke-width="2"/><circle cx="329" cy="67" r="2.7" fill="${INK}"/><circle cx="341" cy="79" r="2.7" fill="${INK}"/><circle cx="335" cy="73" r="2.7" fill="${ACC}"/></g>
 <g class="pa-float" style="animation-delay:-2.1s"><circle cx="196" cy="84" r="15" fill="${ACC2}" stroke="${ACC}" stroke-width="2"/><circle cx="196" cy="84" r="7" fill="#fff" stroke="${ACC}" stroke-width="1.4"/></g>`;
 /* 普通心理学：神经元网络 + 心电脉冲 */
 A.xlx=`<g fill="none" stroke="#9fb4dc" stroke-width="1.8" stroke-dasharray="5 6" class="pa-dashline">
  <path d="M268 104L200 64M268 104L340 58M268 104L186 140M268 104L352 144M268 104L226 172M268 104L322 172"/>
 </g>
 <circle class="pa-pulse" cx="268" cy="104" r="21" fill="${SOFT}" stroke="${DEEP}" stroke-width="2.2"/>
 <circle cx="268" cy="104" r="8" fill="${ACC}" stroke="#fff" stroke-width="1.6"/>
 ${[[200,64,6.5],[340,58,6.5],[186,140,6],[352,144,6],[226,172,5.6],[322,172,5.6]].map((p,i)=>`<circle class="pa-pulse" style="animation-delay:${(i*.28).toFixed(2)}s" cx="${p[0]}" cy="${p[1]}" r="${p[2]}" fill="${i%3===0?'#fff':SOFT}" stroke="${i%3===0?ACC:DEEP}" stroke-width="2"/>`).join('')}
 <path d="M160 202h46l8-13 11 27 10-21 8 7h66l8-10 10 20 9-16h44" fill="none" stroke="${ACC}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" pathLength="100" stroke-dasharray="14 86" class="pa-dash"/>`;
 /* 马克思主义基本原理：齿轮 + 打开的书 */
 A.my=`<g class="pa-spin" style="transform-origin:262px 68px;animation-duration:12s">
  <g stroke="${INK}" stroke-width="5" stroke-linecap="round">${[0,45,90,135,180,225,270,315].map(a=>{const rad=a*Math.PI/180;return `<line x1="${(262+19*Math.cos(rad)).toFixed(1)}" y1="${(68+19*Math.sin(rad)).toFixed(1)}" x2="${(262+28*Math.cos(rad)).toFixed(1)}" y2="${(68+28*Math.sin(rad)).toFixed(1)}"/>`}).join('')}</g>
  <circle cx="262" cy="68" r="17" fill="${SOFT}" stroke="${INK}" stroke-width="2"/><circle cx="262" cy="68" r="6.5" fill="${ACC}"/>
 </g>
 <path d="M262 102v10" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
 <g fill="${PALE}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"><path d="M166 150c34-16 62-16 96-2v58c-34-14-62-14-96 2z"/><path d="M262 148c34-14 62-14 96 2v58c-34-16-62-16-96-2z"/></g>
 <path d="M262 148v58" stroke="${INK}" stroke-width="2"/>
 <g stroke="${MID}" stroke-width="1.6" stroke-linecap="round" opacity=".7"><path d="M180 164c26-8 46-8 66-2M180 176c26-8 46-8 66-2M278 162c24-6 46-4 66 4M278 174c24-6 46-4 66 4"/></g>`;
 /* 跨学科综合：三条交叉轨道 */
 A.kx=`<circle cx="258" cy="114" r="34" fill="none" stroke="${MID}" stroke-width="1.3" stroke-dasharray="3 5"/>
 <circle cx="258" cy="114" r="62" fill="none" stroke="${INK}" stroke-width="1.3" stroke-dasharray="3 6" opacity=".8"/>
 <circle cx="258" cy="114" r="94" fill="none" stroke="${MID}" stroke-width="1.3" stroke-dasharray="3 6" opacity=".6"/>
 <g class="pa-spin" style="transform-origin:258px 114px;animation-duration:6s"><circle cx="292" cy="114" r="6" fill="${ACC}" stroke="#fff" stroke-width="1.5"/></g>
 <g class="pa-spin" style="transform-origin:258px 114px;animation-duration:11s;animation-direction:reverse"><circle cx="320" cy="114" r="7" fill="${MID}" stroke="#fff" stroke-width="1.6"/></g>
 <g class="pa-spin" style="transform-origin:258px 114px;animation-duration:17s"><circle cx="352" cy="114" r="6.4" fill="${ACC2}" stroke="${ACC}" stroke-width="1.8"/></g>
 <circle class="pa-pulse" cx="258" cy="114" r="16" fill="${SOFT}" stroke="${DEEP}" stroke-width="2.2"/><circle cx="258" cy="114" r="7" fill="${ACC}"/>`;
 /* 大学物理：单摆 */
 A.dxwl=`<circle cx="262" cy="196" r="46" fill="${SOFT}" opacity=".35" class="pa-glow"/>
 <path d="M186 30h152" stroke="${DEEP}" stroke-width="3.2" stroke-linecap="round"/>
 <path d="M211 171Q262 197 313 171" fill="none" stroke="${MID}" stroke-width="1.4" stroke-dasharray="3 5"/>
 <g class="pa-pend" style="transform-origin:262px 30px">
  <path d="M262 30V180" stroke="${DEEP}" stroke-width="2.4" stroke-linecap="round"/>
  <circle cx="262" cy="180" r="17" fill="${ACC}" stroke="#fff" stroke-width="2.4"/>
  <circle cx="256" cy="174" r="4.6" fill="#ffd9b0" opacity=".85"/>
 </g>
 <circle cx="262" cy="30" r="5" fill="${DEEP}"/>
 <path d="M196 214h132" stroke="${MID}" stroke-width="1.4" stroke-linecap="round" opacity=".5"/>
 <g fill="${MID}"><circle cx="222" cy="72" r="2.4" opacity=".5" class="pa-blink"/><circle cx="304" cy="60" r="2" opacity=".45" class="pa-blink" style="animation-delay:-.8s"/><circle cx="318" cy="122" r="2.6" opacity=".4" class="pa-blink" style="animation-delay:-1.4s"/></g>`;
 /* 西安文旅常识：雁塔 + 灯笼 + 流云 */
 A.wl=(()=>{const cx=306,tiers=[[162,96,18],[146,80,16],[130,64,16],[116,48,14],[104,32,12]];let pg='';tiers.forEach(t=>{const y=t[0],w=t[1],h=t[2];pg+=`<path d="M${cx-w/2} ${y+h}h${w}l-6 ${-h}h${-(w-12)}z" fill="${SOFT}" stroke="${INK}" stroke-width="1.8"/>`});
  let wall='';for(let x=152;x<380;x+=18)wall+=`<rect x="${x}" y="170" width="10" height="10" rx="1.5"/>`;
  return `<circle cx="${cx}" cy="88" r="46" fill="${ACC}" opacity=".16" class="pa-glow"/>
  <g fill="${SOFT}" stroke="${INK}" stroke-width="1.4">${wall}</g>
  <g>${pg}</g>
  <path d="M${cx} 104V56" stroke="${DEEP}" stroke-width="2.6" stroke-linecap="round"/><circle class="pa-pulse" cx="${cx}" cy="53" r="4.2" fill="${ACC}" stroke="#fff" stroke-width="1.4"/>
  <path d="M150 181h228" stroke="${DEEP}" stroke-width="2.4" stroke-linecap="round"/>
  <g class="pa-drift"><g fill="${PALE}" stroke="#9fb4dc" stroke-width="1.2"><ellipse cx="190" cy="74" rx="20" ry="9"/><ellipse cx="206" cy="66" rx="14" ry="8"/></g></g>
  <g class="pa-drift" style="animation-delay:-3.4s"><g fill="${PALE}" stroke="#9fb4dc" stroke-width="1.2"><ellipse cx="352" cy="40" rx="15" ry="7"/><ellipse cx="364" cy="35" rx="10" ry="6"/></g></g>
  <g class="pa-swing" style="transform-origin:172px 46px;animation-duration:4.6s"><path d="M172 46v18" stroke="${MID}" stroke-width="1.4"/><rect x="164" y="64" width="16" height="6" rx="2" fill="${ACC}"/><ellipse cx="172" cy="83" rx="12" ry="15" fill="${ACC2}" stroke="${ACC}" stroke-width="1.8"/><path d="M172 98v8" stroke="${ACC}" stroke-width="1.8"/></g>
  <g class="pa-swing" style="transform-origin:346px 54px;animation-duration:5.4s;animation-delay:-1.3s"><path d="M346 54v12" stroke="${MID}" stroke-width="1.4"/><rect x="338" y="66" width="16" height="6" rx="2" fill="${ACC}"/><ellipse cx="346" cy="85" rx="12" ry="15" fill="${ACC2}" stroke="${ACC}" stroke-width="1.8"/><path d="M346 100v8" stroke="${ACC}" stroke-width="1.8"/></g>`})();
 /* 紧凑 viewBox 紧贴各科实际图形包围盒（去原 394×228 大留白），xMaxYMid slice 等比铺满不拉伸、上下右三边贴卡片 */
 const VB={'phys_c2':'-18 -8.2 432 298.2','gs':'-9.4 -9.4 378.4 211.9','xd':'173 47 211.2 126','gl':'-9 -9 378 188','java':'64 57.2 265 137.8','db':'88 25 196 169','xdhy':'209 41 160 118','xlx':'157 48.5 226 170.5','kg':'149 57 239.9 141.3','wl':'147 26 234 158','my':'163 37 198 174','mg':'172.4 23 152.6 166','sxdd':'143 13 214 166','jds':'151 59 198 108','kx':'161 17 200.4 194'};
 const v=VB[id]||VB.db, p=v.split(/\s+/); return `<svg viewBox="${v}" style="aspect-ratio:${p[2]}/${p[3]}" preserveAspectRatio="xMaxYMid meet" class="pageArt" aria-hidden="true">${grid}${A[id]||A.db}</svg>`;
}
function goLesson(k){
 __startAttempt();
 const s=curSubject();
 const c=s && (s.knowledgeBase||[]).find(c=>(c.sections||[]).some(z=>z.k==k));if(!c)return;
 if (!__kbChapterIsLoaded(c) && __subjectManifest) return __runAfterKbLoaded(state.subjectId, c.id, () => goLesson(k), '正在加载讲义章节…');
 state.kbSearchKw='';state.kbScopeFilter='all';state.lesson=k;
 __continueAttempt(() => setView('kb',{kbChapterId:c.id}));
 if(state.kbExpandMode==='all')setTimeout(()=>el('kbsec-'+c.sections.indexOf(topic(k)))?.scrollIntoView({block:'start'}),80)
}
function drillTopic(k){
 __startAttempt();
 if (!__hasLoadedSubject(state.subjectId) && __subjectManifest) return __runAfterSubjectLoaded(() => drillTopic(k), '正在加载本节练习…');
 resetFilters(true);state.onlyTopic=k;
 __continueAttempt(() => setView('bank',{chapter:'all',mode:'focus'}));
}
function paperName(ch){return ch}
function openChapter(id){
 __startAttempt();
 const s=curSubject(); const c=__kbChapterById(s,id);
 if (c && !__kbChapterIsLoaded(c) && __subjectManifest) return __runAfterKbLoaded(state.subjectId, id, () => openChapter(id), '正在加载讲义章节…');
 state.kbSearchKw='';state.lesson='';state.kbScopeFilter='all';__continueAttempt(() => setView('kb',{kbChapterId:id}));
}
function openKbSearchHit(chId, k, sIdx) {
 __startAttempt();
 const s = curSubject();
 const c = __kbChapterById(s, chId);
 if (!c) return;
 const run = () => {
  if (k) goLesson(k);
  else selectKbChapter(chId, typeof sIdx === 'number' ? sIdx : 0);
 };
 if (!__kbChapterIsLoaded(c) && __subjectManifest) return __runAfterKbLoaded(state.subjectId, chId, () => __continueAttempt(run), '正在加载讲义章节…');
 __continueAttempt(run);
}
function drillType(t){
 __startAttempt();
 if (!__hasLoadedSubject(state.subjectId) && __subjectManifest) return __runAfterSubjectLoaded(() => drillType(t), '正在加载题型练习…');
 resetFilters(true); state.typeFilter=[t]; state.chapter='all'; syncSearchInputs(); __continueAttempt(() => setView('bank',{chapter:'all',searchKw:''}));
}
function renderQuizOverview(s,r){
 const total=s.questions.length,got=s.questions.filter(q=>r.done[q.id]).length;
 const chosen=s.questions.filter(q=>isChoiceQuestion(q)&&r.userAns[q.id]);
 const ok=chosen.filter(q=>isChoiceRight(q,r.userAns[q.id])).length;
 const wrongCnt=s.questions.filter(q=>isQuestionWrong(q,r)).length,favCnt=s.questions.filter(q=>r.fav[q.id]).length;
 const pc=total?Math.round(100*got/total):0;
 const last=s.questions.find(q=>q.id===r.lastQid);
 const typeStats={};
 s.questions.forEach(q=>{const t=q.type||'题目';if(!typeStats[t])typeStats[t]={n:0,done:0};typeStats[t].n++;if(r.done[q.id])typeStats[t].done++;});
 el('topProgFill').style.width=pc+'%';
 const chRows=s.chapters.map(ch=>{
  const chQs=s.questions.filter(q=>q.chapter===ch),chDone=chQs.filter(q=>r.done[q.id]).length;
  return `<div class="cRow"><button onclick="jumpToPractice('${jsAttr(ch)}')"><strong>${esc(ch)}</strong><small style="margin-left:auto">${chDone}/${chQs.length}</small></button><button class="goPractice" onclick="jumpToPractice('${jsAttr(ch)}')">练习 <span>›</span></button></div>`;
 }).join('');
 const typeRows=Object.keys(typeStats).map(t=>`<div class="cRow"><button onclick="drillType('${jsAttr(t)}')"><strong>${esc(t)}</strong><small style="margin-left:auto">${typeStats[t].done}/${typeStats[t].n}</small></button><button class="goPractice" onclick="drillType('${jsAttr(t)}')">练习 <span>›</span></button></div>`).join('');
 el('overviewView').innerHTML=`<div class="home">
<section class="bookHero" data-glass="2"><div class="bookText"><div class="fine">${s.chapters.length} 个章节　/　${total} 道题　·　${esc(s.edition||'课程练习')}</div><h1>${esc(s.name)}</h1><p>共 ${total} 道题，按 ${s.chapters.length} 个章节整理${Object.keys(typeStats).length?`，覆盖 ${Object.keys(typeStats).length} 种题型`:''}。</p>
<div class="flexa"><button class="go" onclick="setView('bank')">开始刷题 <span>→</span></button>${last?`<button class="softLink" onclick="resumeLastStudy()">继续上次练习</button>`:''}</div></div>${pageArt(s.id)}</section>
<div class="homeGrid"><div>
<h2>章节目录<small>${s.chapters.length} 章 · 共 ${total} 题</small></h2>
<div class="rows" data-glass="2">${chRows}</div></div>
<div><h2>学习进度</h2><div class="rows statBox" data-glass="2"><div class="flexa"><strong>${pc}%</strong><small>已掌握 ${got} / ${total} 题</small></div><div class="meter"><div style="width:${pc}%"></div></div>
<p>客观题正确率 <b>${chosen.length?Math.round(ok/chosen.length*100)+'%':'暂无记录'}</b>（已答 ${chosen.length} 题）</p><p>错题 <b>${wrongCnt}</b> 题 · 收藏 <b>${favCnt}</b> 题</p><button class="softLink" onclick="setView('wrong',{chapter:'all'})">复习错题与收藏 →</button></div>
<h2>按题型练习<small>${Object.keys(typeStats).length} 种题型</small></h2><div class="rows" data-glass="2">${typeRows}</div>
</div></div></div>`;
 renderRailTree();updateTopCrumb();updateWrongBadge();renderGlobalHud();renderMobileDock();
}
function renderCatalogOverview(cat, r) {
 const K = cat.knowledgeBase || [];
 const allSecs = K.flatMap(c => c.sections || []);
 const chapters = cat.chapters || [];
 const questions = cat.questions || [];
 const stats = __catalogStats(cat, r);
 const total = stats.total, got = stats.got, pc = stats.pc, gradingOk = stats.gradingOk;
 const accText = gradingOk ? (stats.chosen ? Math.round(stats.ok / stats.chosen * 100) + '%' : '暂无记录') : '待计算';
 const wrongText = gradingOk ? String(stats.wrongCnt) : '待计算';
 const accLine = `<p>客观题正确率 <b>${accText}</b>${gradingOk ? `（已答 ${stats.chosen} 题）` : ''}</p><p>错题 <b>${wrongText}</b> 题 · 收藏 <b>${stats.favCnt}</b> 题</p>`;
 el('topProgFill').style.width = pc + '%';
 if (K.length) {
  const id = cat.id, phy = id === 'phys_c2', j = id === 'java';
  const studied = (r.studied && typeof r.studied === 'object') ? r.studied : {};
  const read = allSecs.filter(z => z.k && studied[z.k]).length;
  const findSec = k => allSecs.find(z => z.k === k);
  const lastSec = r.lastLesson ? findSec(r.lastLesson) : null;
  const target = lastSec || findSec(phy ? '5.1' : '1.1');
  const lastQ = questions.find(q => q.id === r.lastQid);
  const intro = phy ? '从电荷与力开始，逐步读懂场、光与量子。' : j ? '读一段代码，跟着变量走一遍，再自己写出来。' : '从一张表开始，逐章练习关系模型和 SQL。';
  const papers = chapters.filter(isPaperChapter);
  const tracks = phy ? [['判断','电磁与光学核心概念',['5.2','6.1','8.1','11.10','11.13','15.11']],['简答','概念原理与实验说理',['6.3','6.5','7.4','8.4','11.2','15.5']],['计算','重点计算与实验',['6.2','8.3','6.6','11.8','11.9','11.18','15.10']]] : j ? [['阅读','跟着输出找执行顺序',['2.6','2.12','4.9','6.10','7.15']],['设计','从构造、继承到抽象类与接口',['3.9','4.2','4.4','4.14','4.16']],['编程','数组/List/Map/Random 与 Tab 输出',['2.20','6.6','6.8','6.12','7.12','7.16']]] : [];
  const chRows = K.map(c => {
   const cs = c.sections || [];
   const doneSecs = cs.filter(z => z.k && studied[z.k]).length;
   return `<div class="cRow"><button onclick="openChapter('${jsAttr(c.id)}')"><small>${esc(c.num)}</small><strong>${esc(c.title)}</strong>${id === 'db' ? '' : `<small style="margin-left:auto">${doneSecs}/${cs.length}</small>`}</button><button class="goPractice" onclick="jumpToPractice('${jsAttr(c.practiceChapter || c.title)}')">练习 <span>›</span></button></div>`;
  }).join('');
  const paperRows = papers.map(ch => {
   const ps = r.paperStates && r.paperStates[ch];
   const n = questions.filter(q => q.chapter === ch).length;
   return `<button class="pRow" onclick="setView('papers',{chapter:'${jsAttr(ch)}'})"><span>${esc(paperName(ch))}</span><small>${ps && ps.submitted ? '已交卷' : n + ' 题'}　›</small></button>`;
  }).join('');
  const trackHtml = tracks.map(([type, desc, keys]) => `<details><summary><b>${type}</b><span>${desc}</span><span class="plus"></span></summary>${keys.map(k => { const sec = findSec(k); return sec ? `<button class="trackLink" onclick="goLesson('${jsAttr(k)}')"><span>${esc(sec.title)}</span><small>${esc(k)}  ›</small></button>` : ''; }).join('')}</details>`).join('');
  el('overviewView').innerHTML = `<div class="home">
<section class="bookHero" data-glass="2"><div class="bookText"><div class="fine">${K.length} 章　/　${allSecs.length} 节　 · 　${id === 'db' ? '复习手册' : '零基础精讲'}</div><h1>${esc(cat.name)}</h1><p>${lastSec ? '上次读到 ' + esc(lastSec.title) : intro}</p>
<div class="flexa"><button class="go" onclick="${target ? `goLesson('${jsAttr(target.k)}')` : `setView('kb')`}">${lastSec ? '继续阅读' : '开始学习'} <span>→</span></button>${lastQ ? `<button class="softLink" onclick="resumeLastStudy()">继续上次练习</button>` : papers.length ? `<button class="softLink" onclick="setView('papers')">打开综合练习卷</button>` : `<button class="softLink" onclick="setView('bank')">分章练习</button>`}</div></div>${pageArt(cat.id)}</section>
<div class="homeGrid"><div>
${tracks.length ? `<h2>${phy ? '高频核心专题' : '按题型练习'}<small>${phy ? '电磁学与光学量子并重' : '按知识点回看'}</small></h2><div class="rows tracks" data-glass="2">${trackHtml}</div>` : ''}
<h2>章节目录<small>${K.length} 章 · ${allSecs.length} 小节</small></h2>
<div class="rows" data-glass="2">${chRows}</div></div>
<div><h2>学习进度</h2><div class="rows statBox" data-glass="2"><div class="flexa"><strong>${pc}%</strong><small>已掌握 ${got} / ${total} 题</small></div><div class="meter"><div style="width:${pc}%"></div></div>
${id !== 'db' ? `<p>已学小节 <b>${read} / ${allSecs.length}</b></p>` : ''}${accLine}<button class="softLink" onclick="setView('wrong',{chapter:'all'})">复习错题与收藏 →</button></div>
${papers.length ? `<h2>整卷练习<small>每卷 100 分</small></h2><div class="rows" data-glass="2">${paperRows}</div>
<p class="note">${phy ? '按整卷结构分配练习分值：判断 20 分，简答 30 分，实验 10 分，计算 40 分。' : (cat.examBlueprint || []).map(b => b.name + ' ' + b.desc).join('　')}</p>` : ''}
</div></div></div>`;
  updateTopCrumb(); updateWrongBadge(); renderGlobalHud(); renderMobileDock();
  const treeEl = el('railTree');
  if (treeEl) treeEl.innerHTML = `<div class="aside-label">章节速查</div>` + K.map(c => `<button class="chap-btn" onclick="openChapter('${jsAttr(c.id)}')"><span>${esc(c.practiceChapter || c.title)}</span></button>`).join('');
  return;
 }
 const last = questions.find(q => q.id === r.lastQid);
 const typeStats = {};
 questions.forEach(q => { const t = q.type || '题目'; if (!typeStats[t]) typeStats[t] = { n: 0, done: 0 }; typeStats[t].n++; if (r.done && r.done[q.id]) typeStats[t].done++; });
 const chRows = chapters.map(ch => {
  const chQs = questions.filter(q => q.chapter === ch);
  const chDone = chQs.filter(q => r.done && r.done[q.id]).length;
  return `<div class="cRow"><button onclick="jumpToPractice('${jsAttr(ch)}')"><strong>${esc(ch)}</strong><small style="margin-left:auto">${chDone}/${chQs.length}</small></button><button class="goPractice" onclick="jumpToPractice('${jsAttr(ch)}')">练习 <span>›</span></button></div>`;
 }).join('');
 const typeRows = Object.keys(typeStats).map(t => `<div class="cRow"><button onclick="drillType('${jsAttr(t)}')"><strong>${esc(t)}</strong><small style="margin-left:auto">${typeStats[t].done}/${typeStats[t].n}</small></button><button class="goPractice" onclick="drillType('${jsAttr(t)}')">练习 <span>›</span></button></div>`).join('');
 el('overviewView').innerHTML = `<div class="home">
<section class="bookHero" data-glass="2"><div class="bookText"><div class="fine">${chapters.length} 个章节　/　${total} 道题　·　${esc(cat.edition || '课程练习')}</div><h1>${esc(cat.name)}</h1><p>共 ${total} 道题，按 ${chapters.length} 个章节整理${Object.keys(typeStats).length ? `，覆盖 ${Object.keys(typeStats).length} 种题型` : ''}。</p>
<div class="flexa"><button class="go" onclick="setView('bank')">开始刷题 <span>→</span></button>${last ? `<button class="softLink" onclick="resumeLastStudy()">继续上次练习</button>` : ''}</div></div>${pageArt(cat.id)}</section>
<div class="homeGrid"><div>
<h2>章节目录<small>${chapters.length} 章 · 共 ${total} 题</small></h2>
<div class="rows" data-glass="2">${chRows}</div></div>
<div><h2>学习进度</h2><div class="rows statBox" data-glass="2"><div class="flexa"><strong>${pc}%</strong><small>已掌握 ${got} / ${total} 题</small></div><div class="meter"><div style="width:${pc}%"></div></div>
${accLine}<button class="softLink" onclick="setView('wrong',{chapter:'all'})">复习错题与收藏 →</button></div>
<h2>按题型练习<small>${Object.keys(typeStats).length} 种题型</small></h2><div class="rows" data-glass="2">${typeRows}</div>
</div></div></div>`;
 updateTopCrumb(); updateWrongBadge(); renderGlobalHud(); renderMobileDock();
 const treeEl = el('railTree');
 if (treeEl) {
  const pChs = chapters.filter(isPaperChapter);
  const nonPaperChs = chapters.filter(ch => !isPaperChapter(ch) && questions.some(q => q.chapter === ch));
  const chHtml = nonPaperChs.map(ch => {
   const chQs = questions.filter(q => q.chapter === ch);
   const chDone = chQs.filter(q => r.done && r.done[q.id]).length;
   return `<button class="chap-btn" onclick="jumpToPractice('${jsAttr(ch)}')"><span>${esc(ch)}</span><span class="chap-meta">${chDone}/${chQs.length}</span></button>`;
  }).join('');
  const pHtml = pChs.map(pCh => `<button class="chap-btn" onclick="setView('papers',{chapter:'${jsAttr(pCh)}'})"><span>${esc(formatPaperShort(pCh))}</span><span class="chap-meta">试卷</span></button>`).join('');
  treeEl.innerHTML = `<div class="stat-panel"><div class="stat-row"><span>学科掌握度</span><span class="stat-num" id="progText">${got} / ${total}</span></div><div class="prog-track"><div class="prog-bar" id="progBar" style="width:${pc}%"></div></div></div>${pHtml ? `<div class="aside-label">整卷练习</div>${pHtml}` : ''}<div class="aside-label">分章直达</div>${chHtml}`;
 }
}
function renderOverview(){
 if (state.view && state.view !== 'overview') return;
 afterNavigation();
 const s0 = curSubject();
 if (s0 && s0.__stub) {
  const cat = __catalogCache.get(s0.id);
  if (cat) {
   __attemptMark('catalog'); __attemptMark('targetData');
   const rr = renderCatalogOverview(cat, curRec());
   __attemptMark('render');
   __scheduleContentReady('overview', 'ok');
   return rr;
  }
  /* 目录尚未就绪（极少见，如清单刷新后缓存失效）：补拉目录并显示占位，不拉整科 */
  const box = el('overviewView');
  const nm = s0.name || s0.id;
  if (box) box.innerHTML = `<div class="home"><section class="bookHero" data-glass="2"><div class="bookText"><div class="fine">正在加载</div><h1>${esc(nm)}</h1><p>正在加载学科目录…</p><div class="meter" style="max-width:280px"><div style="width:45%"></div></div></div>${pageArt(s0.id)}</section></div>`;
  showToast('正在加载「' + nm + '」目录…');
  loadSubjectCatalog(s0.id).then(() => { if (state.view === 'overview' && state.subjectId === s0.id) renderOverview(); }).catch(err => {
   if (state.view !== 'overview' || state.subjectId !== s0.id) return;
   const msg = (err && err.message) || '请检查网络';
   if (box) box.innerHTML = `<div class="home"><section class="bookHero" data-glass="2"><div class="bookText"><div class="fine">加载失败 · 学习进度已保留</div><h1>${esc(nm)}</h1><p>学科目录暂时无法加载：${esc(msg)}</p><div class="flexa"><button class="go" onclick="setView('overview')">重试加载目录 <span>→</span></button></div></div>${pageArt(s0.id)}</section></div>`;
   showToast('学科目录加载失败，请重试');
   __attemptMark('render');
   __scheduleContentReady('error', 'error');
  });
  return;
 }
 const s=curSubject(),r=curRec(),K=s.knowledgeBase||[];
 if(!K.length){
  __attemptMark('catalog'); __attemptMark('targetData');
  const rr = renderQuizOverview(s,r);
  __attemptMark('render');
  __scheduleContentReady('overview', 'ok');
  return rr;
 }
 const phy=s.id==='phys_c2',j=s.id==='java',all=lessons(),read=all.filter(z=>z.k&&allDone()[z.k]).length;
 const papers=s.chapters.filter(isPaperChapter),total=s.questions.length,got=s.questions.filter(q=>r.done[q.id]).length,chosen=s.questions.filter(q=>isChoiceQuestion(q)&&r.userAns[q.id]),ok=chosen.filter(q=>isChoiceRight(q,r.userAns[q.id])).length;
 const wrongCnt=s.questions.filter(q=>isQuestionWrong(q,r)).length,favCnt=s.questions.filter(q=>r.fav[q.id]).length;
 const lastLessonTopic=r.lastLesson?topic(r.lastLesson):null;
 const target=lastLessonTopic||topic(phy?'5.1':'1.1'),last=s.questions.find(q=>q.id===r.lastQid);
 const title=s.name;
 const intro=phy?'从电荷与力开始，逐步读懂场、光与量子。':j?'读一段代码，跟着变量走一遍，再自己写出来。':'从一张表开始，逐章练习关系模型和 SQL。';
 const tracks=phy?[['判断','电磁与光学核心概念',['5.2','6.1','8.1','11.10','11.13','15.11']],['简答','概念原理与实验说理',['6.3','6.5','7.4','8.4','11.2','15.5']],['计算','重点计算与实验',['6.2','8.3','6.6','11.8','11.9','11.18','15.10']]]:j?[['阅读','跟着输出找执行顺序',['2.6','2.12','4.9','6.10','7.15']],['设计','从构造、继承到抽象类与接口',['3.9','4.2','4.4','4.14','4.16']],['编程','数组/List/Map/Random 与 Tab 输出',['2.20','6.6','6.8','6.12','7.12','7.16']]]:[];
 const pc=total?Math.round(100*got/total):0;
 el('topProgFill').style.width=pc+'%';
 el('overviewView').innerHTML=`<div class="home">
<section class="bookHero" data-glass="2"><div class="bookText"><div class="fine">${K.length} 章　/　${all.length} 节　 · 　${s.id==="db"?"复习手册":"零基础精讲"}</div><h1>${title}</h1><p>${lastLessonTopic?'上次读到 '+esc(lastLessonTopic.title):intro}</p>
<div class="flexa"><button class="go" onclick="${target?`goLesson('${target.k}')`:`setView('kb')`}">${lastLessonTopic?'继续阅读':'开始学习'} <span>→</span></button>${last?`<button class="softLink" onclick="resumeLastStudy()">继续上次练习</button>`:papers.length?`<button class="softLink" onclick="setView('papers')">打开综合练习卷</button>`:`<button class="softLink" onclick="setView('bank')">分章练习</button>`}</div></div>${pageArt(s.id)}</section>
 <div class="homeGrid"><div>
 ${tracks.length?`<h2>${phy?'高频核心专题':'按题型练习'}<small>${phy?'电磁学与光学量子并重':'按知识点回看'}</small></h2><div class="rows tracks" data-glass="2">${tracks.map(([type,desc,keys],i)=>`<details><summary><b>${type}</b><span>${desc}</span><span class="plus"></span></summary>${keys.map(k=>topic(k)?`<button class="trackLink" onclick="goLesson('${k}')"><span>${esc(topic(k).name)}</span><small>${topic(k).pageRef||k}  ›</small></button>`:'').join('')}</details>`).join('')}</div>`:''}
 <h2>章节目录<small>${K.length} 章 · ${all.length} 小节</small></h2>
 <div class="rows" data-glass="2">${K.map((c,i)=>`<div class="cRow"><button onclick="openChapter('${c.id}')"><small>${esc(c.num)}</small><strong>${esc(c.title)}</strong>${s.id==="db"?"":`<small style="margin-left:auto">${c.sections.filter(z=>allDone()[z.k]).length}/${c.sections.length}</small>`}</button><button class="goPractice" onclick="jumpToPractice('${jsAttr(c.practiceChapter)}')">练习 <span>›</span></button></div>`).join('')}</div></div>
 <div><h2>学习进度</h2><div class="rows statBox" data-glass="2"><div class="flexa"><strong>${pc}%</strong><small>已掌握 ${got} / ${total} 题</small></div><div class="meter"><div style="width:${pc}%"></div></div>
 ${s.id!=='db'?`<p>已学小节 <b>${read} / ${all.length}</b></p>`:''}<p>客观题正确率 <b>${chosen.length?Math.round(ok/chosen.length*100)+'%':'暂无记录'}</b>（已答 ${chosen.length} 题）</p><p>错题 <b>${wrongCnt}</b> 题 · 收藏 <b>${favCnt}</b> 题</p><button class="softLink" onclick="setView('wrong',{chapter:'all'})">复习错题与收藏 →</button></div>
 ${papers.length?`<h2>整卷练习<small>每卷 100 分</small></h2><div class="rows" data-glass="2">${papers.map(ch=>`<button class="pRow" onclick="setView('papers',{chapter:'${jsAttr(ch)}'})"><span>${paperName(ch)}</span><small>${r.paperStates[ch]?.submitted?'已交卷':s.questions.filter(q=>q.chapter===ch).length+' 题'}　›</small></button>`).join('')}</div>
 <p class="note">${phy?'按整卷结构分配练习分值：判断 20 分，简答 30 分，实验 10 分，计算 40 分。':(s.examBlueprint||[]).map(b=>b.name+' '+b.desc).join('　')}</p>`:''}
 </div></div></div>`;
 renderRailTree();updateTopCrumb();updateWrongBadge();renderGlobalHud();renderMobileDock();
 el('railTree').innerHTML=`<div class="aside-label">章节速查</div>`+K.map(c=>`<button class="chap-btn" onclick="openChapter('${c.id}')"><span>${esc(c.practiceChapter||c.title)}</span></button>`).join('');
 __attemptMark('catalog'); __attemptMark('targetData'); __attemptMark('render');
 __scheduleContentReady('overview', 'ok');
}


function readerQuiz(z){
 const loadedQ = (z && z.qid) ? __questionLoadedById(state.subjectId, z.qid) : null;
 if (z && z.qid && !loadedQ && __subjectManifest) {
  return `<h4>自己试一试</h4><div class="feedback" role="status"><button class="pill-btn" onclick="loadSelfTest(this,'${jsAttr(z.k || '')}')">加载本节自测题</button><small class="note" style="display:block;margin-top:6px;">题库尚未加载，点击后按需获取，不影响正文阅读。</small></div>`;
 }
 const q=loadedQ || curSubject().questions.find(q=>q.id===z.qid);
 if(!q||q.__mq)return '';
 const pick=curRec().userAns[q.id],yes=pick===q.answer;
 return `<h4>自己试一试</h4><div>${renderInline(z.ask)}</div><div class="miniChoices ${q.options.length===2?'judge':''}">${q.options.map((opt,i)=>`<button class="${pick===opt[0]?(yes?'pass':'miss'):''}" onclick="miniPick(this,'${z.k}','${opt[0]}')">${renderInline(opt)}</button>`).join('')}</div>${pick?`<div class="feedback" role="status"><strong>${yes?'答对了':'再看一下'}，应选 ${q.answer}。</strong> ${renderInline((q.analysis||'').match(/^【(?:本题解析|判断理由)】([^\n]+)/)?.[1] || z.reason || q.analysis || '暂无解析')}</div>`:''}`
}
function loadSelfTest(btn, k) {
 __startAttempt();
 if (!__subjectManifest) { if (state.view === 'kb') reader(); return; }
 const s = curSubject();
 const z = (s.knowledgeBase || []).flatMap(c => c.sections || []).find(sec => sec.k === k);
 const qid = z && z.qid;
 if (!qid) { if (state.view === 'kb') reader(); return; }
 const rerender = () => {
  if (state.view === 'kb') {
   if (k) {
    const c = (s.knowledgeBase || []).find(ch => (ch.sections || []).some(z2 => z2.k === k));
    if (c && __kbChapterIsLoaded(c)) { state.kbChapterId = c.id; state.lesson = k; }
   }
   reader();
  }
 };
 if (__questionLoadedById(state.subjectId, qid)) { rerender(); return; }
 if (!__hasLoadedSubject(state.subjectId)) {
  const pr = __runAfterSubjectLoaded(() => loadSelfTest(btn, k), '正在加载本节自测题…');
  return pr;
 }
 if (btn) { btn.disabled = true; btn.textContent = '正在加载自测题…'; }
 const meta = (s.questions || []).find(q => q.id === qid);
 const blocks = meta && meta.__mq && meta.block ? [meta.block] : [];
 if (!blocks.length) {
  showToast('未找到该自测题所在题块');
  if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = '加载本节自测题'; }
  return;
 }
 const seq = __subjSwitchSeq = (__subjSwitchSeq || 0) + 1;
 showToast('正在加载本节自测题…');
 loadQuestionBlocks(s.id, blocks).then(() => {
  if (seq !== __subjSwitchSeq || state.subjectId !== s.id) return;
  rerender();
 }, err => {
  if (seq !== __subjSwitchSeq || state.subjectId !== s.id) return;
  if (__isCancelError(err)) return;
  showToast('自测题加载失败：' + ((err && err.message) || '请检查网络') + '，已保留当前页面，可再次点击重试');
  if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = '加载本节自测题'; }
 });
}
function __topicQuestionCount(s, k) {
 if (s && !s.__stub && Array.isArray(s.questions) && s.questions.length) {
  return String(s.questions.filter(q => q.topic === k && !isPaperChapter(q.chapter)).length);
 }
 const cat = s && __catalogCache.get(s.id);
 if (cat && cat.topicCounts && typeof cat.topicCounts[k] === 'number') return String(cat.topicCounts[k]);
 return '待计算';
}
function miniPick(btn,k,v){
 const z=topic(k),r=curRec();if(!z)return;const id=z.qid,q=curSubject().questions.find(item=>item.id===id);if(!q)return;
 r.userAns[id]=v;if(q.answer===v){r.done[id]=true;delete r.manualWrong[id]}else delete r.done[id];
 saveRecords();btn.closest('.miniQ').innerHTML=readerQuiz(z);updateWrongBadge();renderMobileDock();
}
function readStep(btn,n){
 const box=btn.closest('.walk'),z=topic(box.dataset.k);if(!z||!z.trace)return;const seq=z.trace.steps;
 let i=Math.min(seq.length,Math.max(0,+box.dataset.i+n));box.dataset.i=i;
 box.querySelector('.walkout').innerHTML=seq.slice(0,i).map((a,j)=>`<p>${j+1}　${esc(a)}</p>`).join('');
 box.querySelector('.flexa button').disabled=i===0;box.querySelector('.flexa button:last-child').disabled=i===seq.length;box.querySelector('small').textContent=i+' / '+seq.length
}
function markRead(btn,k){
 const done=allDone();if(done[k])delete done[k];else done[k]=true;
 saveRecords();btn.textContent=done[k]?'✓ 已学完':'标记学完';btn.setAttribute('aria-pressed',!!done[k]);showToast(done[k]?'已记录本节进度':'已取消标记')
}
let concise=false
function shortRead(){concise=!concise;reader();window.scrollTo(0,0)}
function movePart(btn,target){btn.closest('article').querySelector('.'+target)?.scrollIntoView({block:'start'})}
function memo(a,k){(curRec().studyNotes ||= {})[k]=a.value;saveRecords()}
function front(z){
 let a=z.activity,g=z.guide
 const h=z.how?['基本概念','原理分析','进一步理解','改变条件后']:['基本概念',g[0]]
 if(z.how&&g.length)h[a.length]=g[0];const ps=z.how?[...a,...g.slice(1)]:[a[0],...g.slice(1)]
 return '<div class="route">'+[['basics','讲解'],...(z.textbook.length?[['extend','原理与辨析']]:[]),['exp','示例'],...(z.cases.length?[['morecase','例题']]:[]),['miniQ','自测'],['mynotes','笔记']].map(([k,t])=>'<button onclick="movePart(this,\''+k+'\')">'+t+'</button>').join('')+'</div><section class="basics">'+ps.map((v,i)=>(h[i]?'<h3>'+esc(h[i])+'</h3>':'')+'<p>'+renderInline(v)+'</p>').join('')+'</section>'
}
function workbook(z){
 const [a,b,pairs]=z.activity,f=formatRichText
 return (z.how?'':('<h3>对照实验</h3><p class="hint">两个版本分别保存为 Main.java 编译运行（兼容主流 JDK 8/17/21）。展开结果可核对本页记录的输出。</p>'+pairs.map(([code,out],i)=>'<h4>程序 '+(i?'B':'A')+'</h4>'+f('```java\n'+code+'\n```')+'<details class="ref"><summary>查看运行结果<span class="plus"></span></summary><pre>'+esc(out)+'</pre></details>').join('')+'<p>'+renderInline(b)+'</p>'))
}
function originalText(z){const f=formatRichText;return (z.textbook||[]).map(([h,t,r,p,k,e])=>{
 const rHtml=r&&String(r).trim()?'<h4>解题步骤</h4>'+f(r):'';
 const pHtml=Array.isArray(p)&&p.length?'<h4>易错辨析</h4>'+f(p.map(x=>'- '+x).join('\n')):'';
 const eHtml=e&&String(e).trim()?'<h4>典型应用</h4>'+f(e):'';
 const kHtml=Array.isArray(k)&&k.length?'<h4>小结</h4>'+f(k.map(x=>'- '+x).join('\n')):'';
 return '<section class="kb-body extend"><h3>'+renderInline(h)+'</h3>'+f(t)+rHtml+pHtml+eHtml+kHtml+'</section>';
}).join('')}
function originalMainOnly(z){const f=formatRichText;return (z.textbook||[]).map(([h,t,r,p,k,e])=>{
 const eHtml=e&&String(e).trim()?'<h4>典型应用</h4>'+f(e):'';
 return '<section class="kb-body extend"><h3>'+renderInline(h)+'</h3>'+f(t)+eHtml+'</section>';
}).join('')}
function originalSideKit(z){const f=formatRichText;return (z.textbook||[]).map(([h,t,r,p,k])=>{
 const parts=[];
 if(r&&String(r).trim())parts.push('<div class="reading-side-card"><h4>解题步骤</h4><div class="kb-body">'+f(r)+'</div></div>');
 if(Array.isArray(p)&&p.length)parts.push('<div class="reading-side-card is-warn"><h4>易错辨析</h4><div class="kb-body">'+f(p.map(x=>'- '+x).join('\n'))+'</div></div>');
 if(Array.isArray(k)&&k.length)parts.push('<div class="reading-side-card"><h4>本节小结</h4><div class="kb-body">'+f(k.map(x=>'- '+x).join('\n'))+'</div></div>');
 return parts.join('');
}).join('')}
function examples(z){
 const f=formatRichText
 return z.cases.map(([t,o,a,b,sub],i)=>'<section class="kb-body morecase"><h3>例题精读 '+(i+1)+'</h3>'+f(t)+o.map(x=>f(x)).join('')+sub.map(x=>f(x.stem)).join('')+'<h4>解题思路</h4>'+f(b)+sub.map(x=>f(x.analysis)+f(x.answer)).join('')+f(a)+'</section>').join('')
}
function mynotes(z){return '<section class="mynotes"><h3>我的笔记</h3><textarea aria-label="本节笔记" placeholder="用自己的话复述这节课，记下还没弄懂的地方…" oninput="memo(this,\''+z.k+'\')">'+esc(curRec().studyNotes?.[z.k]||'')+'</textarea><small>自动保存在本浏览器，导出学习进度可一起备份。</small></section>'}
function chapterText(z){
 let [title,parts]=z.primer
 return '<section class="primer"><div class="fine">本章基础</div><h2>'+esc(title)+'</h2>'+parts.map(([h,...ps])=>'<h3>'+renderInline(h)+'</h3>'+ps.map(x=>'<p>'+renderInline(x)+'</p>').join('')).join('')+'</section><div class="fine">第一节</div><h2>'+esc(z.name)+'</h2>'
}

function topicCard(c,z,i){
 const nLabel=__topicQuestionCount(curSubject(), z.k),trace=z.trace;
 const refs=(z.ref||[]).map(([name,body])=>`<details class="ref"><summary>${esc(name)}<span class="plus"></span></summary><div class="kb-body">${formatRichText(body)}</div></details>`).join('');
 const isDual=state.kbLayout==='dual'&&!concise;
 const expHtml=`<div class="kb-body exp"><h3>${z.how?"公式与应用":"代码示例"}</h3>${z.how?`<p>${renderInline(z.why)}</p>${z.diagram?renderDiagramHtml(z.diagram):''}<ol class="teach">${z.how.map(a=>`<li>${renderInline(a)}</li>`).join('')}</ol>`:formatRichText(z.content)}</div>`;
 const labOut=z.how&&!concise?labHTML(z.k):"";
 const workedOut=z.exampleSteps?`<div class="worked"><h4>一起算一遍</h4><b>${renderInline(z.exampleSteps[0])}</b>${z.exampleSteps.slice(1).map(a=>`<p>${renderInline(a)}</p>`).join('')}</div>`:'';
 const walkOut=trace?`<div class="walk" data-i="0" data-k="${z.k}"><h4>跟着程序走</h4>${formatRichText('```java\n'+trace.src+'\n```')}<div class="walkout" aria-live="polite"></div><div class="flexa"><button class="pill-btn" disabled onclick="readStep(this,-1)">上一步</button><small>0 / ${trace.steps.length}</small><button class="pill-btn primary" onclick="readStep(this,1)">下一步</button></div></div>`:'';
 const wbOut=concise?"":workbook(z);
 const exOut=concise?"":examples(z);
 const endRow=`<div class="endrow"><button class="pill-btn" aria-pressed="${!!allDone()[z.k]}" onclick="markRead(this,'${z.k}')">${allDone()[z.k]?'✓ 已学完':'标记学完'}</button><button class="pill-btn primary" onclick="drillTopic('${z.k}')">本节练习 · ${nLabel === '待计算' ? '题量待计算' : nLabel + ' 题'}</button></div>`;
 const pitOut=(!isDual&&z.pitfalls?.length&&!(z.textbook&&z.textbook.length))?`<details class="ref"><summary>容易出错的地方<span class="plus"></span></summary>${z.pitfalls.map(a=>`<p>${renderInline(a)}</p>`).join('')}</details>`:'';
 const headHtml=`<div class="fine">${esc(c.num)}　·　${esc(z.k)}　·　${z.scope==="teacher"?"核心重点":"基础与拓展"}${z.pageRef?'　·　'+z.pageRef:''}</div>${!concise&&z.primer?chapterText(z):'<h2>'+esc(z.name)+'</h2>'}<p class="lead">${renderInline(z.summary)}</p>`;
 if(isDual){
   const mainCol=front(z)+originalMainOnly(z)+expHtml+wbOut+endRow+refs;
   const sideCol=originalSideKit(z)+labOut+workedOut+walkOut+exOut+`<div class="miniQ">${readerQuiz(z)}</div>`+mynotes(z);
   return `<article class="reading" data-glass="2" id="kbsec-${i}">${headHtml}<div class="reading-grid"><div class="reading-main">${mainCol}</div><aside class="reading-side">${sideCol}</aside></div></article>`;
 }
 return `<article class="reading" data-glass="2" id="kbsec-${i}">${headHtml}${concise?"":front(z)+originalText(z)}${expHtml}${labOut}${workedOut}${walkOut}${wbOut}${exOut}<div class="miniQ">${readerQuiz(z)}</div>${mynotes(z)}${endRow}${pitOut}${refs}</article>`
}
function bind_mode_switch_sliders(root) {
  if (!window.XZSlider) return;
  (root || document).querySelectorAll('.mode-switch').forEach(sw => window.XZSlider.bind(sw, '.mode-btn', '.mode-btn.active', 'is-blue'));
}
/* ===== 宽度/栏数快捷分段：按实际可用空间决定可见档位（返修 1：B05/B06） =====
   - 三档生效宽度全相同（窄屏/手机）：隐藏快捷段，只留「排版」入口并提示偏好将在更宽视窗生效；
   - 只有两档不同（如 1176px 下加宽=铺满）：隐藏冗余档，只显示有效档；
   - 空间充分（≥1320 / 全屏）：三档全显示。 */
/* 实际生效布局：单双栏阈值 1060px（与 CSS .kb-dual-only 一致）；窄屏不能只依赖保存的双栏偏好 */
function kbEffectiveLayout() {
  return (state.kbLayout === 'dual' && window.innerWidth >= 1060) ? 'dual' : 'single';
}
function kbEffectiveWidth(level, layout) {
  const A = Math.max(0, window.innerWidth - 8);
  const dual = layout === 'dual';
  const cap = level === 'normal' ? (dual ? 1080 : 860) : (level === 'wide' ? (dual ? 1320 : 1180) : Infinity);
  return Math.min(cap, A);
}
function kbWidthLevelsVisible() {
  const layout = kbEffectiveLayout();
  const levels = ['normal', 'wide', 'full'];
  const effs = levels.map(l => Math.round(kbEffectiveWidth(l, layout)));
  const kept = [];
  levels.forEach((l, i) => { if (!kept.length || effs[i] > effs[levels.indexOf(kept[kept.length - 1])]) kept.push(l); });
  return { kept, effs, narrowAllSame: kept.length <= 1 };
}
function kbActiveWidthLevel(kept) {
  const layout = kbEffectiveLayout();
  const effPref = Math.round(kbEffectiveWidth(state.kbWidth || 'wide', layout));
  return kept.find(l => Math.round(kbEffectiveWidth(l, layout)) === effPref) || kept[kept.length - 1];
}
function buildKbLayoutBarHtml() {
  const { kept, narrowAllSame } = kbWidthLevelsVisible();
  const layout = kbEffectiveLayout();
  const labels = { normal: '标准', wide: '加宽', full: '铺满' };
  const activeLevel = kbActiveWidthLevel(kept);
  let widthSeg = '';
  if (!narrowAllSame && kept.length > 1) {
    widthSeg = '<div class="ai-seg kb-seg lg-track" data-glass="1" title="调节知识库阅读宽度">' +
      kept.map(l => `<button class="ai-seg-btn ${l === activeLevel ? 'active' : ''}" aria-pressed="${l === activeLevel}" onclick="setPref('kbWidth','${l}')">${labels[l]}</button>`).join('') +
      '</div>';
  }
  const dualActive = layout === 'dual';
  const dualSeg = `<div class="ai-seg kb-seg lg-track kb-dual-only" data-glass="1" title="切换单栏或双栏对照排版"><button class="ai-seg-btn ${!dualActive ? 'active' : ''}" aria-pressed="${!dualActive}" onclick="setPref('kbLayout','single')">单栏</button><button class="ai-seg-btn ${dualActive ? 'active' : ''}" aria-pressed="${dualActive}" onclick="setPref('kbLayout','dual')">双栏</button></div>`;
  return `<div class="kb-layout-ctrls">${widthSeg}${dualSeg}</div>`;
}
/* 只切宽度时原地更新选中态与 aria-pressed（不重建 DOM，焦点与滑块保留） */
let __kbSegKey = '';
function refreshKbLayoutBar() {
  if (state.view !== 'kb') return;
  const box = el('kbContainer');
  const ctrls = box && box.querySelector('.kb-layout-ctrls');
  if (!ctrls) return;
  const { kept, narrowAllSame } = kbWidthLevelsVisible();
  const activeLevel = kbActiveWidthLevel(kept);
  const key = (narrowAllSame ? 'narrow' : kept.join(',')) + '|' + activeLevel + '|' + kbEffectiveLayout();
  if (key === __kbSegKey) return;
  __kbSegKey = key;
  // 只替换宽度分段节点（内容、焦点、偏好、双栏分段都不动）
  const oldSeg = [...ctrls.children].find(c => c.title && c.title.includes('宽度'));
  if (oldSeg) { try { oldSeg.__xzSlider && oldSeg.__xzSlider.destroy(); } catch (e) {} oldSeg.remove(); }
  const wrap = document.createElement('div');
  wrap.innerHTML = buildKbLayoutBarHtml();
  const newCtrls = wrap.firstElementChild;
  const newWidth = [...newCtrls.children].find(c => c.title && c.title.includes('宽度'));
  if (newWidth) ctrls.insertBefore(newWidth, ctrls.firstChild);
  const oldDual = [...ctrls.children].find(c => c.title && c.title.includes('单栏或双栏'));
  const newDual = [...newCtrls.children].find(c => c.title && c.title.includes('单栏或双栏'));
  if (oldDual && newDual && oldDual.getAttribute('aria-label') !== newDual.getAttribute('aria-label')) {
    // 双栏分段 active 仅在布局实际变化时需要更新；这里按需替换 active 状态即可
  }
  bind_kb_seg_sliders(ctrls);
  if (window.XZSlider) window.XZSlider.syncAll();
}
let __kbResizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(__kbResizeTimer);
  __kbResizeTimer = setTimeout(refreshKbLayoutBar, 120);
}, { passive: true });

function updateKbLayoutSegs() {
  const box = el('kbContainer');
  if (!box) return;
  const { kept } = kbWidthLevelsVisible();
  const layout = kbEffectiveLayout();
  const activeLevel = kbActiveWidthLevel(kept);
  box.querySelectorAll('.kb-seg button').forEach(b => {
    const oc = b.getAttribute('onclick') || '';
    const mW = oc.match(/setPref\('kbWidth','(\w+)'\)/);
    const mL = oc.match(/setPref\('kbLayout','(\w+)'\)/);
    let on = false;
    if (mW) on = (mW[1] === activeLevel);
    else if (mL) on = (mL[1] === layout);
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  if (window.XZSlider) window.XZSlider.syncAll();
}
/* 切栏需要重排时：记录焦点 + 最近可见锚点 + 输入值，重绘后恢复（返修 2：B07/B09） */
function captureKbFocusAndAnchor() {
  const ae = document.activeElement;
  const out = {
    focusOnclick: ae && ae.getAttribute ? ae.getAttribute('onclick') : null,
    focusText: ae && ae.textContent ? ae.textContent.trim() : null,
    anchorId: null, anchorTop: 0,
    inputs: [...document.querySelectorAll('#kbContainer textarea[id], #kbContainer input[id]')].map(i => ({ id: i.id, v: i.value }))
  };
  const secs = [...document.querySelectorAll('#kbContainer [id^="kbsec-"]')];
  const vis = secs.find(s => s.getBoundingClientRect().bottom > 80);
  if (vis) { out.anchorId = vis.id; out.anchorTop = vis.getBoundingClientRect().top; }
  return out;
}
function restoreKbFocusAndAnchor(snap) {
  if (!snap) return;
  requestAnimationFrame(() => {
    (snap.inputs || []).forEach(({ id, v }) => { const i = document.getElementById(id); if (i && !i.value) i.value = v; });
    if (snap.anchorId) {
      const a = document.getElementById(snap.anchorId);
      if (a) { const delta = a.getBoundingClientRect().top - snap.anchorTop; if (Math.abs(delta) > 1) window.scrollBy(0, delta); }
    }
    if (snap.focusText) {
      const all = [...document.querySelectorAll('#kbContainer button')];
      const t = (snap.focusOnclick && all.find(b => b.getAttribute('onclick') === snap.focusOnclick)) || all.find(b => b.textContent.trim() === snap.focusText && b.offsetParent);
      if (t) t.focus({ preventScroll: true });
    }
  });
}
function bind_kb_seg_sliders(root){
  if (!window.XZSlider) return;
  root.querySelectorAll('.kb-seg').forEach(seg => window.XZSlider.bind(seg, '.ai-seg-btn', '.ai-seg-btn.active', 'is-blue'));
}
function __questionSearchHitSet(idx, kw) {
 if (!idx || !Array.isArray(idx.q)) return null;
 if (__searchIdSetCache && __searchIdSetCache.idx === idx && __searchIdSetCache.kw === kw) return __searchIdSetCache.set;
 const set = new Set();
 for (const x of idx.q) if (x && typeof x.text === 'string' && x.text.includes(kw)) set.add(x.id);
 __searchIdSetCache = { idx, kw, set };
 return set;
}
function __kbSearchHits(idx, kw) {
 const hits = [];
 for (const ch of ((idx && idx.kb) || [])) {
  for (const sec of (ch.sections || [])) {
   if (sec && typeof sec.text === 'string' && sec.text.includes(kw)) {
    hits.push({ chId: ch.id, chNum: ch.num, chTitle: ch.title, sIdx: sec.sIdx || 0, k: sec.k, title: sec.title, summary: sec.summary, pageRef: sec.pageRef });
   }
  }
 }
 return hits;
}
function __renderSearchLoading(kind, kw) {
 if (kind === 'kb') {
  const box = el('kbContainer');
  const nm = (curSubject() || {}).name || '';
  if (box) box.innerHTML = `<div class="home" id="sdSearchLoading"><section class="bookHero" data-glass="2"><div class="bookText"><div class="fine">全文搜索 · 按需加载索引</div><h1>正在加载搜索索引…</h1><p>首次搜索需要获取《${esc(nm)}》的搜索索引，完成后自动显示“${esc(kw)}”的匹配结果。</p><div class="meter" style="max-width:280px"><div style="width:45%"></div></div></div></section></div>`;
  const crumb = el('topCrumb');
  if (crumb) crumb.textContent = '知识库检索 · 正在加载索引…';
  renderRailTree(); renderMobileDock(); renderGlobalHud();
 } else {
  currentFiltered = [];
  const qbox = el('qContainer');
  if (qbox) qbox.innerHTML = `<div class="q-card study-state" data-glass="2" id="sdSearchLoading"><p>正在加载搜索索引…</p><small>首次搜索需要获取本学科搜索索引，完成后自动筛选题目。</small></div>`;
  const ri = el('resultInfo');
  if (ri) ri.textContent = '正在加载搜索索引…';
  renderMobileDock(); renderGlobalHud();
 }
}
function __renderSearchError(kind, sid, err, prev) {
 const msg = (err && err.message) || '请检查网络';
 const retry = `<div class="study-state-acts"><button class="pill-btn primary" onclick="retrySearchIndex()">重试加载索引</button><button class="pill-btn" onclick="clearUnifiedSearch()">清除搜索</button></div>`;
 if (kind === 'kb') {
  const box = el('kbContainer');
  const restore = prev && prev.html && !prev.html.includes('sdSearchLoading') ? prev.html : '';
  if (box) box.innerHTML = `<div class="home" id="sdSearchError"><div class="rows statBox study-state" data-glass="2"><p>搜索索引加载失败：${esc(msg)}</p>${retry}</div></div>` + restore;
  const crumb = el('topCrumb');
  if (crumb) crumb.textContent = '知识库检索 · 加载失败';
 } else {
  const qbox = el('qContainer');
  const restore = prev && prev.html && !prev.html.includes('sdSearchLoading') ? prev.html : '';
  if (qbox) qbox.innerHTML = `<div class="q-card study-state" data-glass="2" id="sdSearchError"><p>搜索索引加载失败：${esc(msg)}</p>${retry}</div>` + restore;
  const ri = el('resultInfo');
  if (ri) ri.textContent = '搜索索引加载失败';
 }
 showToast('搜索索引加载失败，可点击重试');
 __attemptMark('targetData');
 __attemptMark('render');
 __scheduleContentReady('error', 'error');
}
function __requestSearchIndex(kind, sid, kw) {
 const key = sid + ':' + kind;
 if (__searchUiPending.has(key)) { __renderSearchLoading(kind, kw); return; }
 const isKb = kind === 'kb';
 const indexKind = isKb ? 'kb' : 'q';
 const prev = {
  html: isKb ? ((el('kbContainer') && el('kbContainer').innerHTML) || '') : ((el('qContainer') && el('qContainer').innerHTML) || '')
 };
 __renderSearchLoading(kind, kw);
 let pr;
 try { pr = loadSearchIndex(sid, indexKind); }
 catch (e) { pr = Promise.reject(e); }
 __searchUiPending.set(key, pr);
 pr.then(() => {
  __searchUiPending.delete(key);
  if (state.subjectId !== sid) return; // 迟到索引不得覆盖切科后的搜索
  if (kind === 'kb') {
   if (state.view !== 'kb' || !(state.kbSearchKw || '').trim()) return;
   renderKB();
  } else {
   if (!['bank', 'papers', 'wrong'].includes(state.view) || !(state.searchKw || '').trim()) return;
   renderBank();
  }
 }, err => {
  __searchUiPending.delete(key);
  if (state.subjectId !== sid) return;
  if (__isCancelError(err)) return;
  if (kind === 'kb') {
   if (state.view !== 'kb' || !(state.kbSearchKw || '').trim()) return;
   __renderSearchError('kb', sid, err, prev);
  } else {
   if (!['bank', 'papers', 'wrong'].includes(state.view) || !(state.searchKw || '').trim()) return;
   __renderSearchError('bank', sid, err, prev);
  }
 });
}
function retrySearchIndex() {
 __startAttempt();
 if (state.view === 'kb') renderKB();
 else if (['bank', 'papers', 'wrong'].includes(state.view)) renderBank();
}
function __renderKbSearchView(s) {
 const kw = (state.kbSearchKw || '').trim().toLowerCase();
 const idx = __searchIndexReadyFor(s, 'kb');
 if (!idx) { __requestSearchIndex('kb', s.id, kw); return; }
 const hits = __kbSearchHits(idx, kw);
 const box = el('kbContainer');
 const prog = __searchProgressMap.get(__searchCacheKey(s.id, 'kb'));
 const progBanner = prog && !prog.done ? `<div class="note" style="margin:0 0 10px;padding:7px 12px;border-radius:10px;background:var(--accent-soft,rgba(37,99,235,.08));font-size:12px;">已秒出标题/摘要匹配，正在分块补全全文检索（${prog.loaded}/${prog.total}）…</div>` : '';
 __attemptMark('catalog'); __attemptMark('targetData');
 if (box) box.innerHTML = `<div class="home"><h2>找到 ${hits.length} 个小节<button class="softLink" onclick="clearKbSearch()">清除搜索</button></h2>${progBanner}<div class="rows" data-glass="2">${hits.map(h => `<button class="sHit" onclick="openKbSearchHit('${jsAttr(h.chId)}','${jsAttr(h.k || '')}',${Number(h.sIdx) || 0})"><b>${esc(h.title)}</b><p>${esc(h.summary || h.pageRef || (h.chNum ? h.chNum + ' ' + h.chTitle : ''))}</p></button>`).join('') || `<p class="note">${prog && !prog.done ? '标题中暂未匹配，正在继续检索正文分块…' : `未检索到包含“${esc(kw)}”的内容，试试搜索更短的词或输入小节编号。`}</p>`}</div></div>`;
 renderRailTree(); updateTopCrumb(hits.length); renderMobileDock(); renderGlobalHud();
 __attemptMark('render');
 __scheduleContentReady('kb', hits.length ? 'ok' : 'empty');
}
function reader(){
 afterNavigation();
 if ((state.kbSearchKw || '').trim()) { __renderKbSearchView(curSubject()); return; }
 const c=curSubject().knowledgeBase.find(c=>c.id===state.kbChapterId)||curSubject().knowledgeBase[0],r=curRec(),box=el('kbContainer');
 document.querySelectorAll('#kbExpandSwitch .mode-btn').forEach(b=>b.classList.toggle('active',b.dataset.kbm===state.kbExpandMode));
 const filt=z=>state.kbScopeFilter==='all'||z.scope===state.kbScopeFilter;
 let list=c.sections.filter(filt),now=list.find(z=>z.k===state.lesson)||list[0],all=lessons().filter(filt),index=all.indexOf(now);
 const kbLayoutBar=buildKbLayoutBarHtml();
 const nav=`<div class="bookNav"><button onclick="shortRead()" class="pill-btn">${concise?"展开精讲":"切换速记"}</button><button class="softLink" onclick="openKbOutlineSheet()">☰　${esc(c.title)}</button>${kbLayoutBar}<select aria-label="小节范围" onchange="setKbScopeFilter(this.value)">${[['all','全部小节'],['teacher','核心重点'],['extra','其他小节']].map(([v,l])=>`<option value="${v}" ${v===state.kbScopeFilter?'selected':''}>${l}</option>`).join('')}</select><button class="softLink" onclick="jumpToPractice('${jsAttr(c.practiceChapter)}')">本章练习 →</button></div>`;
 if(!now){box.innerHTML=nav+`<div class="reading study-state" data-glass="2"><p>本章没有符合条件的小节。</p><div class="study-state-acts"><button class="softLink" onclick="setKbScopeFilter('all')">显示全章</button> ${all.length?`<button class="softLink" onclick="moveLesson('${all[0].k}')">前往符合条件的章节</button>`:''}</div></div>`;renderRailTree();updateTopCrumb();__attemptMark('catalog');__attemptMark('targetData');__attemptMark('render');__scheduleContentReady('kb','empty');return}
 __attemptMark('catalog');__attemptMark('targetData');
 state.lesson=now.k;r.lastLesson=now.k;saveRecords();
 const many=state.kbExpandMode==='all',first=many?all.indexOf(list[0]):index,last=many?all.indexOf(list.at(-1)):index;
 box.innerHTML=nav+(c.sections[0]===now||many?`<p class="intro">${esc(c.intro)}</p>`:'')+(many?list:[now]).map(z=>topicCard(c,z,c.sections.indexOf(z))).join('')+((now===c.sections.at(-1)||many)&&c.finish?`<p class="intro">${esc(c.finish)}</p>`:'')+
 `<div class="endrow nextrow"><button class="pill-btn" onclick="moveLesson('${all[first-1]?.k}')" ${first===0?'disabled':''}>← 上一${many?'章':'节'}</button><button class="pill-btn primary" onclick="${all[last+1]?`moveLesson('${all[last+1].k}')`:`setView('overview')`}">${all[last+1]?'下一'+(many?'章':'节'):'回到主页'} →</button></div>`;
 bind_kb_seg_sliders(box);
  { const __lv = kbWidthLevelsVisible(); __kbSegKey = (__lv.narrowAllSame ? 'narrow' : __lv.kept.join(',')) + '|' + kbActiveWidthLevel(__lv.kept) + '|' + kbEffectiveLayout(); }
  box.querySelectorAll('.lab').forEach(updateLab);
 el('topProgFill').style.width=((c.sections.indexOf(now)+1)/c.sections.length*100)+'%';
 renderRailTree();updateTopCrumb();renderMobileDock();renderGlobalHud();
 const links=el('railTree').querySelectorAll('.kb-side-sec-btn');links.forEach((b,i)=>{b.classList.toggle('readingNow',c.sections[i]===now);b.hidden=!filt(c.sections[i])});
 const active=el('railTree').querySelector('.readingNow');if(active)el('railTree').scrollTop=Math.max(0,active.offsetTop-el('railTree').offsetTop-100);
 // 分块预取：空闲时静默加载相邻上一章/下一章讲义，切章零等待
 __scheduleIdleTask(() => {
   const sCur = curSubject();
   const kbAll = (sCur && Array.isArray(sCur.knowledgeBase)) ? sCur.knowledgeBase : [];
   const curIdx = kbAll.findIndex(ch => ch && ch.id === c.id);
   if (curIdx < 0) return;
   [kbAll[curIdx + 1], kbAll[curIdx - 1]].forEach(nb => {
     if (!nb || !nb.id || __kbChapterIsLoaded(nb)) return;
     const pk = sCur.id + '::' + nb.id;
     if (__kbPrefetchDone.has(pk)) return;
     __kbPrefetchDone.add(pk);
     loadKbChapter(sCur.id, nb.id).catch(() => { __kbPrefetchDone.delete(pk); });
   });
 }, 650);
 __attemptMark('render');
 __scheduleContentReady('kb', 'ok');
}
function moveLesson(k){
 __startAttempt();
 const s=curSubject();
 const c=s && (s.knowledgeBase||[]).find(c=>(c.sections||[]).some(z=>z.k===k));if(!c)return;
 __subjSwitchSeq = (__subjSwitchSeq || 0) + 1;
 if (!__kbChapterIsLoaded(c) && __subjectManifest) return __runAfterKbLoaded(state.subjectId, c.id, () => moveLesson(k), '正在加载讲义章节…');
 state.kbChapterId=c.id;state.lesson=k;state.kbSearchKw='';syncSearchInputs();reader();window.scrollTo(0,0)
}


const labData={
'11.4':[['波长','nm',400,700,10,600],['缝距','mm',.2,.8,.05,.4],['屏距','m',1,2,.1,2]],
'11.10':[['波长','nm',400,700,10,550],['曲率半径','m',.5,2,.1,1],['暗环级次','级',1,6,1,3]],
'11.13':[['缝宽','mm',.1,.6,.02,.2],['波长','nm',400,700,10,500]],
'11.8':[['膜折射率','',1.1,1.59,.01,1.4],['波长','nm',400,700,10,560]],
'11.16':[['刻线密度','条/mm',100,600,10,500],['照亮宽度','mm',5,25,1,10]],
'11.18':[['两轴夹角','°',0,90,1,30]],
'15.3':[['波长','nm',300,760,5,620],['逸出功','eV',1.5,4,.05,2.4]],
'15.10':[['后段振幅倍数','',1,5,1,2]]
};
function labHTML(k){return labData[k] ? `<section class="lab" data-k="${k}"><h4>动手调一调</h4>${labData[k].map(([name,u,min,max,step,v])=>`<label>${name}<input type="range" min="${min}" max="${max}" step="${step}" value="${v}" oninput="updateLab(this.closest('.lab'))"><output></output></label>`).join('')}<div class="labResult" aria-live="polite"></div></section>`:''}
function updateLab(box){
 const k=box.dataset.k,[a,b,c]=[...box.querySelectorAll('input')].map((input,i)=>{input.nextElementSibling.textContent=input.value+' '+labData[k][i][1];return +input.value});
 let caption='',chart='',f=v=>v.toFixed(2);
 const bar=(val,left,right)=>`<div class="fraction"><div style="width:${val*100}%"></div></div><div class="endrow"><small>${left}</small><small>${right}</small></div>`;
 if(k==='11.4'||k==='11.13'){
 const dbl=k==='11.4',dx=dbl?a*c/b/1000:b/a/1000;
 const bands=Array.from({length:480},(_,i)=>{
 let u=Math.PI*(i-240)/20/dx,Y=dbl?Math.cos(u)**2:u===0?1:(Math.sin(u)/u)**2;
 return `<rect x="${i}" width="1.01" height="65" opacity="${Math.sqrt(Y).toFixed(3)}"/>`
 }).join('');
 chart=`<svg viewBox="0 0 480 65" aria-label="条纹示意图" style="background:#0d1c39" fill="#d0e5ff">${bands}</svg>`;
 caption=dbl?`相邻亮纹相距 ${f(dx)} mm。试着拉大缝距，看亮纹怎样靠拢。`:`焦距 1 m，中央全宽 ${f(2*dx)} mm。两侧第一暗纹各距中心 ${f(dx)} mm。`
 }else if(k==='11.10'){
 let r=Math.sqrt(a*b*c/1000);
 let circles=Array.from({length:240},(_,i)=>`<circle cx="113" cy="90" r="${(i+1)*.4}" stroke-width=".55" stroke="#b3d9ff" opacity="${(Math.sin(Math.PI*((i+1)*.4/28)**2/(a*b/1000))**2).toFixed(3)}"/>`).join('');
 chart=`<svg viewBox="0 0 420 180" style="background:#0d1c39" fill="none">${circles}<circle cx="113" cy="90" r="${r*28}" stroke="#ffaf57" stroke-dasharray="3 3"/><path d="M113 90h${r*28}" stroke="#ffaf57" stroke-width="2"/><g fill="white" font-size="14"><text x="245" y="68">第 ${c} 级暗环</text><text x="245" y="99">r = ${r.toFixed(3)} mm</text><text x="245" y="130">D = ${(2*r).toFixed(3)} mm</text></g></svg>`;
 caption='反射光示意。橙色虚线跟随选中的暗环，改变级次，比较相邻两环的距离。'
 }else if(k==='11.8')caption=`空气 → 膜 → 玻璃（1.60）。最薄增透层为 ${b} ÷ (4 × ${a}) = ${f(b/(4*a))} nm。`;
 else if(k==='11.16')caption=`600 nm 光的二级光谱，N = ${a*b}，分辨本领为 ${2*a*b}，最小波长差约 ${(300/(a*b)).toFixed(3)} nm。`;
 else if(k==='11.18'){let I=.5*Math.cos(a*Math.PI/180)**2;chart=bar(I,'出射光','未透过');caption=`自然光入射，第一片后还剩 50%，第二片后还剩原来的 ${f(I*100)}%。`}
 else if(k==='15.3'){let E=1240/a;caption=`光子能量约 ${E.toFixed(3)} eV。${E+1e-10<b?'低于逸出功，不能逸出。':`可以逸出，最大初动能约 ${(E-b).toFixed(3)} eV。`}`}
 else if(k==='15.10'){let t=2/(2+a*a);chart=bar(t,'前段 '+f(100*t)+'%','后段 '+f(100-100*t)+'%');caption=`前段长 2 nm，后段长 1 nm。两段的概率比为 2 ∶ ${a*a}。`}
 box.querySelector('.labResult').innerHTML=chart+caption;
}
function addFigures(){
 const fig=(key,cap,body)=>PHYSICS_DIAGRAMS[key]={cap,svg:`<svg viewBox="0 0 440 162" fill="var(--text)" font-size="13" xmlns="http://www.w3.org/2000/svg">${body}</svg>`};
 fig('newtonring','透镜与平板间的空气层及反射暗环',`<path d="M12 22H232Q122 180 12 22" fill="var(--accent-soft)" stroke="var(--accent)"/><path d="M10 101H234v16H10Z" stroke="var(--text)" fill="none"/><text x="94" y="54">平凸透镜</text><text x="40" y="93">空气膜</text><text x="93" y="139">接触点</text><path d="M122 101v24" stroke="var(--accent)"/><circle cx="337" cy="77" r="3"/>${Array.from({length:9},(_,i)=>`<circle cx="337" cy="77" r="${22*Math.sqrt(i+1)}" fill="none" stroke="var(--text-sec)" stroke-width="2"/>`).join('')}`);
 fig('grating','光栅常数等于相邻透光缝中心距',`<path stroke="var(--text)" stroke-width="46" d="M82 46v72M172 46v72M262 46v72M352 46v72"/><path stroke="var(--accent)" fill="none" d="M127 119V31H217V119 M105 113v18h44v-18m0 18h46v-18"/><text x="147" y="22">d = a + b</text><text x="121" y="148">a</text><text x="165" y="148">b</text>`);
 fig('michelson','两束光分别往返，移动一面镜会改变去程和回程',`<path d="M30 84H384M180 19v119" fill="none" stroke="var(--accent)" stroke-width="3"/><path d="M148 116l64-64M148 18h64M384 55v60" stroke="var(--text)" stroke-width="5"/><text x="14" y="71">光源</text><text x="228" y="22">固定镜</text><text x="340" y="42">移动镜</text><text x="205" y="113">分光板</text><text x="162" y="155">观察端</text>`);
 fig('photoelectric','遏止电压随频率线性增加，阈值以下无光电子',`<path d="M45 12V128H412" fill="none" stroke="var(--text)"/><path d="M144 128L372 16" stroke="var(--accent)" stroke-width="3"/><circle cx="144" cy="128" r="4"/><text x="8" y="22">U止</text><text x="400" y="148">ν</text><text x="116" y="151">ν₀ = W/h</text><text x="149" y="57">斜率 h/e</text>`);
 fig('concentric_shell','同心导体球与导体球壳：内壁感应 −q，金属体内 E=0，外部按高斯定理分区',`<circle cx="150" cy="82" r="68" fill="var(--accent-soft)" stroke="var(--text)" stroke-width="2"/><circle cx="150" cy="82" r="50" fill="var(--surface)" stroke="var(--text)" stroke-width="1.8"/><circle cx="150" cy="82" r="24" fill="var(--accent)" fill-opacity="0.22" stroke="var(--accent)" stroke-width="2"/><text x="150" y="86" text-anchor="middle" font-weight="700" fill="var(--accent)">+q</text><text x="190" y="62" font-size="11" fill="var(--err)">−q(内壁)</text><text x="223" y="42" font-size="11" fill="var(--accent)">+q(外壁)</text><line x1="150" y1="82" x2="174" y2="82" stroke="var(--text)" stroke-dasharray="3 2"/><text x="248" y="46" font-size="12">① r&lt;R₁：金属球内 E=0</text><text x="248" y="70" font-size="12">② R₁&lt;r&lt;R₂：E=kq/r²</text><text x="248" y="94" font-size="12">③ R₂&lt;r&lt;R₃：金属壳内 E=0</text><text x="248" y="118" font-size="12">④ r&gt;R₃：由总电量决定 E</text><text x="248" y="142" font-size="11" fill="var(--muted)">求电势由外向内分段积分</text>`);
 fig('rod_nonuniform','长直载流导线旁金属棒切割非均匀磁场（沿径向取微元 dr 积分）',`<line x1="60" y1="14" x2="60" y2="148" stroke="var(--accent)" stroke-width="3"/><polygon points="60,10 55,22 65,22" fill="var(--accent)"/><text x="24" y="34" font-weight="700" fill="var(--accent)">I</text><line x1="130" y1="82" x2="310" y2="82" stroke="var(--text)" stroke-width="5" stroke-linecap="round"/><text x="122" y="104" font-weight="700" fill="var(--err)">a(高电势)</text><text x="302" y="104" font-weight="700">b</text><line x1="220" y1="78" x2="220" y2="34" stroke="var(--err)" stroke-width="2"/><polygon points="220,28 215,39 225,39" fill="var(--err)"/><text x="230" y="46" fill="var(--err)" font-weight="700">v 向上</text><text x="150" y="48" font-size="14" fill="var(--muted)">×  ×  ×  ×  B(r)=μ₀I/(2πr) 向里</text><line x1="60" y1="128" x2="130" y2="128" stroke="var(--text-sec)" stroke-dasharray="4 3"/><text x="86" y="146" font-size="12">r₁</text><line x1="130" y1="128" x2="310" y2="128" stroke="var(--accent)" stroke-dasharray="4 3"/><text x="208" y="146" font-size="12" fill="var(--accent)">棒长 L (远端 r₂=r₁+L)</text>`);
 fig('hall_effect','霍尔效应：载流子受洛伦兹力偏转，横向电场力与磁力平衡得 U_H = IB/(nqd)',`<rect x="70" y="48" width="230" height="66" rx="4" fill="var(--accent-soft)" stroke="var(--text)" stroke-width="1.8"/><line x1="28" y1="81" x2="68" y2="81" stroke="var(--accent)" stroke-width="2.5"/><polygon points="70,81 61,76 61,86" fill="var(--accent)"/><text x="22" y="70" fill="var(--accent)" font-weight="700">I</text><text x="145" y="86" font-size="13" fill="var(--muted)">×   B 沿厚度 d 方向   ×</text><line x1="322" y1="48" x2="322" y2="114" stroke="var(--err)" stroke-width="1.6"/><text x="330" y="85" fill="var(--err)" font-weight="700">宽度 b (测 U_H)</text><text x="132" y="38" font-size="12" fill="var(--err)">上侧积累电荷 (+ / −)</text><text x="132" y="136" font-size="12" fill="var(--accent)">下侧积累异号电荷 (− / +)</text>`);
}
addFigures()

function setKbExpandMode(mode) { state.kbExpandMode = mode; deskStorage.setItem('sd_kb_expand', mode); renderKB(); }
function setKbScopeFilter(val) { state.kbScopeFilter = val; renderKB(); }
function setBankScopeFilter(val) { state.scopeFilter = val; resetPracticeClock(true); state.focusIdx = 0; state.page = 0; renderBank(); }
function switchKbKitTab(secKey, tabId) {
  state.kbTabMap[secKey] = tabId;
  const card = document.getElementById(`kit-${secKey}`);
  if (!card) { renderKB(); return; }
  card.querySelectorAll('.kb-kit-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));
  card.querySelectorAll('.kb-kit-panel').forEach(p => { p.style.display = p.dataset.panel === tabId ? 'block' : 'none'; });
}
function renderQuizKbEmpty(s){
 const box=document.getElementById('kbContainer');
 if(box)box.innerHTML=`<div class="home"><div style="text-align:center;padding:56px 20px;"><div class="fine">知识库</div><h2 style="margin:8px 0 0;">「${esc(s.name)}」暂无知识库讲义</h2><p class="note" style="max-width:560px;margin:10px auto 20px;">本学科只提供题目、答案与解析，没有配套的知识点章节。可以直接进入分章练习，结合每题解析复习考点。</p><button class="pill-btn primary" onclick="setView('bank')">前往分章练习 →</button></div></div>`;
 renderRailTree();updateTopCrumb(0);renderMobileDock();renderGlobalHud();
 const chapters=(s.chapters && s.chapters.length)?s.chapters:(((__catalogCache.get(s.id)||{}).chapters)||[]);
 const treeEl=document.getElementById('railTree');
 if(treeEl)treeEl.innerHTML=`<div class="aside-label">章节目录</div>`+chapters.map(ch=>`<button class="chap-btn" onclick="jumpToPractice('${jsAttr(ch)}')"><span>${esc(ch)}</span></button>`).join('');
 __attemptMark('catalog'); __attemptMark('targetData'); __attemptMark('render');
 __scheduleContentReady('kb', 'empty');
}
function renderKB() {
 afterNavigation();
  const kbSubj = curSubject();
  if (!(kbSubj.knowledgeBase && kbSubj.knowledgeBase.length)) { renderQuizKbEmpty(kbSubj); return; }
  if ((state.kbSearchKw || '').trim()) { __renderKbSearchView(kbSubj); return; }
  const targetChId = __kbResolveTargetChapter(kbSubj, null);
  const targetCh = __kbChapterById(kbSubj, targetChId);
  if (targetCh && !__kbChapterIsLoaded(targetCh)) { __requestKbChapterRender(kbSubj.id, targetChId); return; }
  if (targetCh && state.kbChapterId !== targetChId) state.kbChapterId = targetChId;
  if(kbSubj.id!=='db')return reader();
  const s = curSubject();
  __attemptMark('catalog'); __attemptMark('targetData');
  document.querySelectorAll('#kbExpandSwitch .mode-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.kbm === state.kbExpandMode));

  const container = document.getElementById('kbContainer');
  const idx = s.knowledgeBase.findIndex(c => c.id === state.kbChapterId), ch = s.knowledgeBase[idx >= 0 ? idx : 0];
  if (!ch) return;
  state.kbChapterId = ch.id;
  const isCore = ch.examLevel === '核心必考' || ch.scope === 'teacher', jumpBtn = `<button class="pill-btn primary" onclick="jumpToPractice('${jsAttr(ch.practiceChapter)}')">刷本章</button>`;
  const subjHasScope = s.knowledgeBase.some(c => c.scope === 'teacher' || c.scope === 'extra');
  const hasSecScope = ch.sections.some(sec => sec.scope === 'teacher' || sec.scope === 'extra');
  const allIndexed = ch.sections.map((sec, sIdx) => ({ sec, sIdx }));
  const tAll = allIndexed.filter(x => x.sec.scope === 'teacher');
  const eAll = allIndexed.filter(x => x.sec.scope !== 'teacher');
  const visibleIndexed = hasSecScope
    ? (state.kbScopeFilter === 'teacher' ? tAll : (state.kbScopeFilter === 'extra' ? eAll : allIndexed))
    : allIndexed;

  const secPills = visibleIndexed.map(({ sec, sIdx }) => {
    const pCls = sec.scope === 'teacher' ? ' is-teacher' : (sec.scope === 'extra' ? ' is-extra' : '');
    const pPre = sec.scope === 'teacher' ? '🎯 ' : (sec.scope === 'extra' ? '📖 ' : '');
    return `<button class="kb-sec-pill${pCls}" onclick="scrollToKbSec('kbsec-${sIdx}')">${pPre}${escapeHtml(sec.title)}</button>`;
  }).join('');

  const kbScopeBarHtml = subjHasScope ? `
    <div class="scope-bar">
      <span class="scope-bar-lbl">重点范围筛选（本章 ${tAll.length} 节重点 / ${eAll.length} 节补充）</span>
      <div class="scope-pills">
        <button class="scope-pill ${state.kbScopeFilter === 'all' ? 'active' : ''}" onclick="setKbScopeFilter('all')">全部小节 (${allIndexed.length})</button>
        <button class="scope-pill is-teacher ${state.kbScopeFilter === 'teacher' ? 'active' : ''}" onclick="setKbScopeFilter('teacher')">核心重点 (${tAll.length})</button>
        <button class="scope-pill is-extra ${state.kbScopeFilter === 'extra' ? 'active' : ''}" onclick="setKbScopeFilter('extra')">其他题目 (${eAll.length})</button>
      </div>
    </div>` : '';

  let sectionsBodyHtml = '';
  if (hasSecScope) {
    const tSecs = visibleIndexed.filter(x => x.sec.scope === 'teacher');
    const eSecs = visibleIndexed.filter(x => x.sec.scope !== 'teacher');
    if (tSecs.length) {
      sectionsBodyHtml += `<div class="kb-group-banner is-teacher"><span>🎯 核心重点（${tSecs.length} 节）</span><span class="kb-group-sub">优先学、优先背、必拿分</span></div>`;
      sectionsBodyHtml += tSecs.map(({ sec, sIdx }) => renderKbSectionCard(ch, sec, '', `kbsec-${sIdx}`, `${ch.id}-${sIdx}`)).join('');
    }
    if (eSecs.length) {
      sectionsBodyHtml += `<div class="kb-group-banner is-extra"><span>📖 拓展选学 · 补充入门（${eSecs.length} 节）</span><span class="kb-group-sub">仅防选择题，快速眼熟即可，不要花太多时间</span></div>`;
      sectionsBodyHtml += eSecs.map(({ sec, sIdx }) => renderKbSectionCard(ch, sec, '', `kbsec-${sIdx}`, `${ch.id}-${sIdx}`)).join('');
    }
    if (!tSecs.length && !eSecs.length) {
      const nextTeacher = s.knowledgeBase.find(c => c.scope === 'teacher');
      sectionsBodyHtml = `<div class="kb-sec-card study-state" data-glass="2"><p>本章全部属于${ch.scope === 'teacher' ? '核心重点' : '拓展选学（补充入门）'}，当前筛选下暂无显示小节。</p><div class="study-state-acts"><button class="pill-btn primary" onclick="setKbScopeFilter('all')">显示本章全部小节</button>${state.kbScopeFilter === 'teacher' && nextTeacher ? `<button class="pill-btn outline" onclick="selectKbChapter('${jsAttr(nextTeacher.id)}')">跳到重点章</button>` : ''}</div></div>`;
    }
  } else {
    sectionsBodyHtml = ch.sections.map((sec, sIdx) => renderKbSectionCard(ch, sec, '', `kbsec-${sIdx}`, `${ch.id}-${sIdx}`)).join('');
  }

  const eyebrowLabel = ch.scope === 'teacher' ? '🎯 ' + ch.examLevel : (ch.scope === 'extra' ? '📖 ' + ch.examLevel : ch.examLevel);
  container.innerHTML = `
    ${kbScopeBarHtml}
    <div class="kb-header-card" data-glass="2">
      <div class="kb-header-top">
        <div style="flex:1;min-width:240px;">
          <div class="kb-eyebrow ${isCore ? 'is-core' : ''}"><strong>${escapeHtml(eyebrowLabel)}</strong>${ch.examWeight ? `<span>· ${escapeHtml(ch.examWeight)}</span>` : ''}</div>
          <h2 class="kb-ch-title">${escapeHtml(ch.num)} ${escapeHtml(ch.title)}</h2>
          <p class="kb-exam-note">${escapeHtml(ch.examNote || '')}</p>
        </div>
        <div>${jumpBtn}</div>
      </div>
      ${secPills ? `<div class="kb-sec-pills">${secPills}</div>` : ''}
    </div>
    ${sectionsBodyHtml}
    <div class="kb-footer-nav">
      <button class="pill-btn" onclick="stepKbChapter(-1)" ${idx <= 0 ? 'disabled style="opacity:.45;"' : ''}>上一章</button>
      ${jumpBtn}
      <button class="pill-btn" onclick="stepKbChapter(1)" ${idx >= s.knowledgeBase.length - 1 ? 'disabled style="opacity:.45;"' : ''}>下一章</button>
    </div>
  `;
  document.getElementById('topProgFill').style.width = `${Math.round(((idx + 1) / s.knowledgeBase.length) * 100)}%`;
  renderRailTree(); updateTopCrumb(); renderMobileDock(); renderGlobalHud();
  __attemptMark('render');
  __scheduleContentReady('kb', 'ok');
}

function renderKbSectionCard(ch, sec, chapterPrefix, anchorId, secKey) {
  const secPracticeBtn = sec.practiceKeyword ? `<button class="pill-btn" style="height:30px;padding:0 12px;font-size:12px;" onclick="jumpToPractice('${jsAttr(ch.practiceChapter)}','${jsAttr(sec.practiceKeyword)}')">刷本节</button>` : '';
  const scopeTag = sec.scope === 'teacher' ? '<span class="tag tag-teacher" style="margin-right:8px;">🎯 核心重点</span>' : (sec.scope === 'extra' ? '<span class="tag tag-extra" style="margin-right:8px;">📖 补充入门</span>' : '');
  const prefixTag = (chapterPrefix ? `<span class="tag tag-id" style="margin-right:8px;">${escapeHtml(chapterPrefix)}</span>` : '') + scopeTag;
  const focusSpan = sec.examFocus ? `<span class="kb-focus-chip">考点：${escapeHtml(sec.examFocus)}</span>` : '';
  const summarySpan = sec.summary ? `<span>${escapeHtml(sec.summary)}</span>` : '';

  const panels = [];
  if (sec.sop && sec.sop.trim()) panels.push({ id: 'sop', label: '步骤', dot: '', html: formatRichText(sec.sop) });
  if (sec.example && sec.example.trim()) panels.push({ id: 'example', label: '例题', dot: 'ok', html: formatRichText(sec.example) });
  if (Array.isArray(sec.pitfalls) && sec.pitfalls.length) panels.push({ id: 'pitfalls', label: `易错 (${sec.pitfalls.length})`, dot: 'warn', html: `<ul>${sec.pitfalls.map(p => `<li>${renderInline(p)}</li>`).join('')}</ul>` });
  if (Array.isArray(sec.keyPoints) && sec.keyPoints.length) panels.push({ id: 'keyPoints', label: `关键词 (${sec.keyPoints.length})`, dot: '', html: `<ul>${sec.keyPoints.map(p => `<li>${renderInline(p)}</li>`).join('')}</ul>` });

  let kitHtml = '';
  if (panels.length) {
    if (state.kbExpandMode === 'all') {
      kitHtml = `<div class="kb-kit-all">${panels.map(p => `<div class="kb-kit-sec"><div class="kb-kit-lbl"><span class="kb-kit-dot ${p.dot}"></span>${escapeHtml(p.label)}</div><div class="kb-body">${p.html}</div></div>`).join('')}</div>`;
    } else {
      const savedTab = state.kbTabMap[secKey], activeId = panels.some(p => p.id === savedTab) ? savedTab : panels[0].id;
      kitHtml = `<div class="kb-kit" id="kit-${secKey}"><div class="kb-kit-tabs">${panels.map(p => `<button class="kb-kit-tab ${p.id === activeId ? 'active' : ''}" data-tab="${p.id}" onclick="switchKbKitTab('${secKey}','${p.id}')">${escapeHtml(p.label)}</button>`).join('')}</div>${panels.map(p => `<div class="kb-kit-panel" data-panel="${p.id}" style="display:${p.id === activeId ? 'block' : 'none'};">${p.html}</div>`).join('')}</div>`;
    }
  }
  const secScopeCls = sec.scope === 'teacher' ? ' is-teacher' : (sec.scope === 'extra' ? ' is-extra' : '');
  return `<article class="kb-sec-card${secScopeCls}" data-glass="2" ${anchorId ? `id="${anchorId}"` : ''}><div class="kb-sec-head"><h3 class="kb-sec-title">${prefixTag}${escapeHtml(sec.title)}</h3>${secPracticeBtn}</div>${(focusSpan || summarySpan) ? `<div class="kb-sec-meta">${focusSpan}${summarySpan}</div>` : ''}${sec.diagram ? renderDiagramHtml(sec.diagram) : ''}<div class="kb-body">${formatRichText(sec.content)}</div>${kitHtml}</article>`;
}

function selectKbChapter(id, anchorSecIdx) {
  __startAttempt();
  const s = curSubject();
  const ch = __kbChapterById(s, id);
  __subjSwitchSeq = (__subjSwitchSeq || 0) + 1;
  if (ch && !__kbChapterIsLoaded(ch) && __subjectManifest) {
    return __runAfterKbLoaded(state.subjectId, id, () => selectKbChapter(id, anchorSecIdx), '正在加载讲义章节…');
  }
  state.kbChapterId = id; state.kbSearchKw = ''; syncSearchInputs(); closeMobSidebar(); renderKB();
  if (typeof anchorSecIdx === 'number') setTimeout(() => scrollToKbSec(`kbsec-${anchorSecIdx}`), 30);
  else window.scrollTo({ top: 0, behavior: 'smooth' });
}
function stepKbChapter(delta) { const kb = curSubject().knowledgeBase; const idx = kb.findIndex(c => c.id === state.kbChapterId); const next = Math.max(0, Math.min(kb.length - 1, idx + delta)); if (next !== idx) selectKbChapter(kb[next].id); }
function scrollToKbSec(anchorId) { closePrefsModal();closeMobSidebar();
 if(curSubject().id!=='db'){
 const c=curSubject().knowledgeBase.find(c=>c.id===state.kbChapterId),z=c.sections[+anchorId.split('-').pop()];
 if(z){if(z.scope!==state.kbScopeFilter)state.kbScopeFilter='all';if(state.kbExpandMode!=='all'||!document.getElementById(anchorId))moveLesson(z.k);if(state.kbExpandMode!=='all')return;}
 }
  const el = document.getElementById(anchorId); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
function clearKbSearch() { __startAttempt(); __subjSwitchSeq = (__subjSwitchSeq || 0) + 1; state.kbSearchKw = ''; syncSearchInputs(); renderKB(); }

/* ================= 3. 题库、整卷与局部零闪烁刷新 ================= */
function getBaseList() {
  const s = curSubject(), rec = curRec();
  if (state.view === 'wrong') {
    return s.questions.filter(q => {
      const wrong = isQuestionWrong(q, rec), fav = !!rec.fav[q.id];
      let hit = state.wrongScope === 'wrongOnly' ? wrong : (state.wrongScope === 'favOnly' ? fav : (wrong || fav));
      if (hit && state.wrongCauseFilter && state.wrongCauseFilter !== 'all') {
        const wm = rec.wrongMeta && rec.wrongMeta[q.id];
        hit = !!(wm && wm.cause === state.wrongCauseFilter);
      }
      return hit;
    });
  }
  if (state.view === 'papers') return s.questions.filter(q => isPaperChapter(q.chapter));
  if (state.view === 'bank') return s.questions.filter(q => !isPaperChapter(q.chapter));
  return s.questions;
}
function getQuestionLevelRank(q) {
  const lv = String(q.level || '');
  if (lv) {
    if (lv.includes('Lv.1') || lv === '1') return 1;
    if (lv.includes('Lv.2') || lv === '2') return 2;
    if (lv.includes('Lv.3') || lv === '3') return 3;
  }
  return q.freq === '基础' ? 1 : (q.freq === '必考' ? 2 : 3);
}
function getQuestionFreqRank(q) {
  return q.freq === '必考' ? 1 : (q.freq === '基础' ? 2 : 3);
}
function getFilteredList(baseList) {
  const rec = curRec(), kw = state.searchKw.trim().toLowerCase();
  let searchHitIds = null;
  if (kw) {
    const idx = __searchIndexReadyFor(curSubject(), 'q');
    if (idx) searchHitIds = __questionSearchHitSet(idx, kw);
  }
  const freqArr = Array.isArray(state.freqFilter) ? state.freqFilter : [];
  const levelArr = Array.isArray(state.levelFilter) ? state.levelFilter : [];
  const typeArr = Array.isArray(state.typeFilter) ? state.typeFilter : [];
  const inPaperNow = (state.view === 'papers' || isPaperChapter(state.chapter)) && state.view !== 'wrong';
  const filtered = baseList.filter(q => {
    if(state.view==='bank'&&state.onlyTopic&&q.topic!==state.onlyTopic)return false;
    if (Array.isArray(state.sessionIds) && state.sessionIds.length && !state.sessionIds.includes(q.id)) return false;
    if (state.chapter !== 'all' && q.chapter !== state.chapter) return false;
    if (!inPaperNow && state.scopeFilter && state.scopeFilter !== 'all' && q.scope && q.scope !== state.scopeFilter) return false;
    if (freqArr.length) {
      const fVal = q.freq === '跳过' ? '拓展' : q.freq;
      if (!freqArr.includes(fVal)) return false;
    }
    if (levelArr.length && !levelArr.includes(q.level)) return false;
    if (typeArr.length && !typeArr.includes(q.type)) return false;
    if (state.statusFilter === 'done' && !rec.done[q.id]) return false;
    if (state.statusFilter === 'todo' && rec.done[q.id]) return false;
    if (kw) {
      if (searchHitIds) {
        if (!searchHitIds.has(q.id)) return false;
      } else {
        const subText = Array.isArray(q.subquestions) ? q.subquestions.map(sq => `${sq.label} ${sq.stem} ${sq.answer} ${sq.analysis}`).join(' ') : '';
        const blob = `${q.id} ${q.chapter} ${q.stem} ${q.answer} ${q.analysis} ${subText}`.toLowerCase();
        if (!blob.includes(kw)) return false;
      }
    }
    return true;
  });
  const inPaperLocked = (state.view === 'papers' || isPaperChapter(state.chapter)) && state.view !== 'wrong';
  if (inPaperLocked || state.sortMode === 'default') return filtered;
  const s = curSubject(), typesOrder = getSubjectTypes(s), chOrder = s.chapters || [];
  return filtered.map((q, i) => ({ q, i })).sort((a, b) => {
    const qa = a.q, qb = b.q;
    if (state.sortMode === 'levelAsc') {
      const ld = getQuestionLevelRank(qa) - getQuestionLevelRank(qb);
      if (ld !== 0) return ld;
      const ta = typesOrder.indexOf(qa.type), tb = typesOrder.indexOf(qb.type);
      if (ta !== tb) return (ta < 0 ? 99 : ta) - (tb < 0 ? 99 : tb);
    } else if (state.sortMode === 'typeGroup') {
      const ta = typesOrder.indexOf(qa.type), tb = typesOrder.indexOf(qb.type);
      if (ta !== tb) return (ta < 0 ? 99 : ta) - (tb < 0 ? 99 : tb);
      const ld = getQuestionLevelRank(qa) - getQuestionLevelRank(qb);
      if (ld !== 0) return ld;
    } else if (state.sortMode === 'todoFirst') {
      const ra = isQuestionWrong(qa, rec) ? 0 : (rec.done[qa.id] ? 2 : 1);
      const rb = isQuestionWrong(qb, rec) ? 0 : (rec.done[qb.id] ? 2 : 1);
      if (ra !== rb) return ra - rb;
      const ld = getQuestionLevelRank(qa) - getQuestionLevelRank(qb);
      if (ld !== 0) return ld;
    } else if (state.sortMode === 'freqFirst') {
      const fd = getQuestionFreqRank(qa) - getQuestionFreqRank(qb);
      if (fd !== 0) return fd;
      const ld = getQuestionLevelRank(qa) - getQuestionLevelRank(qb);
      if (ld !== 0) return ld;
    }
    const ca = chOrder.indexOf(qa.chapter), cb = chOrder.indexOf(qb.chapter);
    if (ca !== cb) return (ca < 0 ? 999 : ca) - (cb < 0 ? 999 : cb);
    return a.i - b.i;
  }).map(x => x.q);
}

function renderRailTree(baseList) {
  const s = curSubject(), rec = curRec(), treeEl = document.getElementById('railTree');
  if (!treeEl) return;
  const paperChs = (s.chapters || []).filter(c => isPaperChapter(c));

  if (state.view === 'kb') {
    const kw = (state.kbSearchKw || '').trim();
    const listHtml = s.knowledgeBase.map(ch => {
      const isAct = !kw && state.kbChapterId === ch.id;
      const subSecs = isAct ? `<div class="kb-side-secs">${ch.sections.map((sec, sIdx) =>
        `<button class="kb-side-sec-btn" onclick="scrollToKbSec('kbsec-${sIdx}')" title="${escapeHtml(sec.title)}">${escapeHtml(sec.title)}</button>`
      ).join('')}</div>` : '';
      const chMetaLbl = ch.scope === 'teacher' ? '重点' : (ch.scope === 'extra' ? '补充' : (ch.examLevel === '核心必考' ? '核心' : ch.examLevel === '重点掌握' ? '重点' : '了解'));
      const chMetaStyle = ch.scope === 'teacher' ? 'style="color:var(--err);font-weight:700;"' : (ch.scope === 'extra' ? 'style="opacity:.7;"' : '');
      return `<button class="chap-btn ${isAct ? 'active' : ''}" onclick="selectKbChapter('${ch.id}')"><span>${escapeHtml(ch.num)} ${escapeHtml(ch.title)}</span></button>${subSecs}`;
    }).join('');
    treeEl.innerHTML = `<div class="aside-label">知识章节 (${s.knowledgeBase.length})</div>${listHtml}`;
    return;
  }

  if (state.view === 'papers') {
    const html = paperChs.map(pCh => {
      const pQs = s.questions.filter(q => q.chapter === pCh);
      const ps = getPaperState(pCh);
      const isAct = state.chapter === pCh;
      const badge = ps.submitted ? `已交卷` : `${countPaperAnswered(pQs, rec, ps)}/${pQs.length}`;
      return `<button class="chap-btn ${isAct ? 'active' : ''}" onclick="selectChapter('${jsAttr(pCh)}')"><span>${escapeHtml(formatPaperShort(pCh))}</span><span class="chap-meta">${badge}</span></button>`;
    }).join('');
    treeEl.innerHTML = `<div class="aside-label">整卷练习 (${paperChs.length})</div>${html || '<div style="padding:8px;font-size:12px;color:var(--muted);">本学科暂无整卷</div>'}`;
    return;
  }

  const list = baseList || getBaseList();
  const nonPaperList = state.view === 'bank' ? list.filter(q => !isPaperChapter(q.chapter)) : list;
  const counts = {}, doneCounts = {};
  nonPaperList.forEach(q => { counts[q.chapter] = (counts[q.chapter] || 0) + 1; if (rec.done[q.id]) doneCounts[q.chapter] = (doneCounts[q.chapter] || 0) + 1; });
  const doneTotal = nonPaperList.filter(q => rec.done[q.id]).length;
  const pct = nonPaperList.length ? Math.round(doneTotal / nonPaperList.length * 100) : 0;

  if (state.view === 'overview') {
    const chHtml = (s.chapters || []).filter(c => !isPaperChapter(c)).map(ch => {
      const chQs = s.questions.filter(q => q.chapter === ch);
      const chDone = chQs.filter(q => rec.done[q.id]).length;
      return `<button class="chap-btn" onclick="jumpToPractice('${jsAttr(ch)}')"><span>${escapeHtml(ch)}</span><span class="chap-meta">${chDone}/${chQs.length}</span></button>`;
    }).join('');
    const pHtml = paperChs.map(pCh => `<button class="chap-btn" onclick="setView('papers',{chapter:'${jsAttr(pCh)}'})"><span>${escapeHtml(formatPaperShort(pCh))}</span><span class="chap-meta">试卷</span></button>`).join('');
    treeEl.innerHTML = `
      <div class="stat-panel">
        <div class="stat-row"><span>学科掌握度</span><span class="stat-num" id="progText">${doneTotal} / ${nonPaperList.length}</span></div>
        <div class="prog-track"><div class="prog-bar" id="progBar" style="width:${pct}%"></div></div>
      </div>
      ${pHtml ? `<div class="aside-label">整卷练习</div>${pHtml}` : ''}
      <div class="aside-label">分章直达</div>${chHtml}
    `;
    return;
  }

  if (state.view === 'bank' || state.view === 'wrong') {
    document.getElementById('topProgFill').style.width = `${pct}%`;
  }

  let html = `<button class="chap-btn ${state.chapter === 'all' ? 'active' : ''}" onclick="selectChapter('all')"><span>${state.view === 'wrong' ? '全部错题与收藏' : '全部章节'}</span><span class="chap-meta">${doneTotal}/${nonPaperList.length}</span></button>`;
  const orderedChs = (s.chapters && s.chapters.length ? s.chapters : Object.keys(counts)).filter(ch => state.view === 'wrong' || !isPaperChapter(ch));
  orderedChs.forEach(ch => {
    if (!counts[ch]) return;
    const label = isPaperChapter(ch) ? formatPaperShort(ch) : ch;
    html += `<button class="chap-btn ${state.chapter === ch ? 'active' : ''}" onclick="selectChapter('${jsAttr(ch)}')"><span>${escapeHtml(label)}</span><span class="chap-meta">${doneCounts[ch] || 0}/${counts[ch]}</span></button>`;
  });
  treeEl.innerHTML = `
    <div class="stat-panel">
      <div class="stat-row"><span>${state.view === 'wrong' ? '已巩固' : '章节进度'}</span><span class="stat-num" id="progText">${doneTotal} / ${nonPaperList.length}</span></div>
      <div class="prog-track"><div class="prog-bar" id="progBar" style="width:${pct}%"></div></div>
    </div>
    <div class="aside-label">${state.view === 'wrong' ? '错题分布' : '章节目录'}</div>
    ${html}
  `;
}

function selectChapter(ch) { __startAttempt(); state.onlyTopic=''; if(state.view==='papers') resetFilters(true);
  if (state.view === 'bank' && isPaperChapter(ch)) { __continueAttempt(() => setView('papers', { chapter: ch })); return; }
  if (state.view === 'bank' || state.view === 'wrong') resetPracticeClock(true);
  state.chapter = ch; state.focusIdx = 0; state.page = 0; closeMobSidebar(); applyPrefs(); renderBank(); window.scrollTo({ top: 0, behavior: 'smooth' });
}
function isQuestionOpen(q, inPaper) {
  if (inPaper) {
    const ps = getPaperState(state.chapter);
    if (ps.mode === 'exam') {
      if(!ps.submitted)return false;
      if (q.id in state.openMap) return !!state.openMap[q.id];
      return !!ps.submitted;
    }
    return (q.id in state.openMap) ? !!state.openMap[q.id] : (state.studyMode === 'study');
  }
  return (q.id in state.openMap) ? !!state.openMap[q.id] : (state.studyMode === 'study');
}
function isSubOpen(qid, idx, inPaper) {
  const k = `${qid}__${idx}`;
  if(inPaper&&getPaperState(state.chapter).mode==='exam'&&!getPaperState(state.chapter).submitted)return false;
  if (k in state.subOpenMap) return !!state.subOpenMap[k];
  if (inPaper) {
    const ps = getPaperState(state.chapter);
    if (ps.mode === 'exam') return !!ps.submitted;
  }
  return state.studyMode === 'study';
}

function renderFilterChips() {
  const chips = [];
  const inPaperLocked = (state.view === 'papers' || isPaperChapter(state.chapter)) && state.view !== 'wrong';
  if (state.sortMode !== 'default' && !inPaperLocked) {
    chips.push(`<span class="filter-chip">${escapeHtml(SORT_LABELS[state.sortMode] || state.sortMode)} <button onclick="state.sortMode='default';deskStorage.setItem('sd_sort','default');syncFilterInputs();renderBank()">×</button></span>`);
  }
  (Array.isArray(state.typeFilter) ? state.typeFilter : []).forEach(t => {
    chips.push(`<span class="filter-chip">${escapeHtml(t)} <button onclick="toggleFilterMulti('typeFilter','${jsAttr(t)}')">×</button></span>`);
  });
  (Array.isArray(state.levelFilter) ? state.levelFilter : []).forEach(lv => {
    chips.push(`<span class="filter-chip">${escapeHtml(lv)} <button onclick="toggleFilterMulti('levelFilter','${jsAttr(lv)}')">×</button></span>`);
  });
  (Array.isArray(state.freqFilter) ? state.freqFilter : []).forEach(fq => {
    chips.push(`<span class="filter-chip">${escapeHtml(fq)} <button onclick="toggleFilterMulti('freqFilter','${jsAttr(fq)}')">×</button></span>`);
  });
  if (state.scopeFilter && state.scopeFilter !== 'all' && !inPaperLocked) chips.push(`<span class="filter-chip">${state.scopeFilter === 'teacher' ? '核心重点' : '其他题目'} <button onclick="setBankScopeFilter('all')">×</button></span>`);
  if (state.statusFilter !== 'all') chips.push(`<span class="filter-chip">${state.statusFilter === 'done' ? '已掌握' : '未掌握'} <button onclick="state.statusFilter='all';syncFilterInputs();renderBank()">×</button></span>`);
  if (state.view === 'wrong' && state.wrongScope !== 'all') chips.push(`<span class="filter-chip">${state.wrongScope === 'wrongOnly' ? '仅错题' : '仅收藏'} <button onclick="state.wrongScope='all';syncFilterInputs();renderBank()">×</button></span>`);
  if (state.view === 'wrong' && state.wrongCauseFilter && state.wrongCauseFilter !== 'all') chips.push(`<span class="filter-chip">错因：${escapeHtml(WRONG_CAUSES[state.wrongCauseFilter] || state.wrongCauseFilter)} <button onclick="state.wrongCauseFilter='all';resetPracticeClock(true);syncFilterInputs();renderBank()">×</button></span>`);
  if (Array.isArray(state.sessionIds) && state.sessionIds.length) chips.push(`<span class="filter-chip">仅本次重练 (${state.sessionIds.length}) <button onclick="clearSessionOnlyFilter()">×</button></span>`);
  if (state.pageSize !== 'all' && !inPaperLocked) chips.push(`<span class="filter-chip">每页${escapeHtml(state.pageSize)} <button onclick="setPref('pageSize','all')">×</button></span>`);
  if (state.searchKw.trim()) chips.push(`<span class="filter-chip">${escapeHtml(state.searchKw.trim())} <button onclick="state.searchKw='';syncSearchInputs();syncFilterInputs();renderBank()">×</button></span>`);
  const activeCount = chips.length;
  if (activeCount >= 2) chips.push(`<span class="filter-chip" style="cursor:pointer;" onclick="resetFilters()">清空</span>`);
  document.getElementById('activeChipsWrap').innerHTML = chips.join('');
  const fb = document.getElementById('filterBar');
  if (fb) fb.classList.toggle('show', activeCount > 0 || state.view === 'wrong');
  const fBtn = document.getElementById('filterPopBtn');
  if (fBtn) {
    fBtn.textContent = activeCount ? `筛选 (${activeCount})` : '筛选';
    fBtn.classList.toggle('active', activeCount > 0);
  }
}

let currentFiltered = [];
const seqMap = {};

function groupItemsByType(items) {
  const groups = [], byType = new Map();
  items.forEach((q, idx) => { const t = q.type || '题目'; if (!byType.has(t)) { const g = { type: t, entries: [] }; byType.set(t, g); groups.push(g); } byType.get(t).entries.push({ q, globalIdx: idx }); });
  return groups;
}

let examTickTimer = null;
function getPaperState(paperCh) {
  const rec = curRec();
  if (!rec.paperStates) rec.paperStates = {};
  if (!rec.paperStates[paperCh]) {
    rec.paperStates[paperCh] = { mode: 'exam', submitted: false, submitAt: 0, elapsedSec: 0, timerRunning: true, timerMode: 'up', limitSec: 7200, objEarned: 0, objMax: 0, subjMax: 0, drafts: {}, selfScores: {} };
  }
  const ps = rec.paperStates[paperCh];
  if (!ps.drafts) ps.drafts = {};
  if (!ps.selfScores) ps.selfScores = {};
  if (!ps.mode) ps.mode = 'exam';
  if (!ps.timerMode) ps.timerMode = 'up';
  if (!ps.limitSec) ps.limitSec = 7200;
  return ps;
}
function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0'), ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}
function fmtExamTimerText(ps) {
  if (ps.timerMode === 'countdown') {
    const rem = Math.max(0, (ps.limitSec || 7200) - (ps.elapsedSec || 0));
    return `倒计时 ${fmtClock(rem)} ${ps.timerRunning ? '· 暂停' : '· 继续'}`;
  }
  return `用时 ${fmtClock(ps.elapsedSec)} ${ps.timerRunning ? '· 暂停' : '· 继续'}`;
}
function paintExamTimerPill(ps) {
  const pill = document.getElementById('examTimerPill');
  if (!pill) return;
  pill.textContent = fmtExamTimerText(ps);
  const low = ps.timerMode === 'countdown' && ((ps.limitSec || 7200) - (ps.elapsedSec || 0)) <= 900;
  pill.style.color = low ? 'var(--err)' : '';
  pill.style.borderColor = low ? 'var(--err-border)' : '';
}
function toggleExamTimerMode() {
  if (!isPaperChapter(state.chapter)) return;
  const ps = getPaperState(state.chapter);
  if (ps.submitted) return;
  ps.timerMode = ps.timerMode === 'countdown' ? 'up' : 'countdown';
  saveRecords();
  paintExamTimerPill(ps);
  const mbtn = document.getElementById('examTimerModeBtn');
  if (mbtn) mbtn.textContent = ps.timerMode === 'countdown' ? '切正计时' : '120分倒计时';
}
function ensureExamTimerTick() {
  if (examTickTimer) return;
  examTickTimer = setInterval(() => {
    const inPaper = (state.view === 'papers' || (state.view === 'bank' && isPaperChapter(state.chapter))) && isPaperChapter(state.chapter);
    if (!inPaper) return;
    if (__neededBlocksForQuestions((curSubject().questions || []).filter(q => q.chapter === state.chapter)).length) return; // 本卷题块完整前不启动计时
    const ps = getPaperState(state.chapter);
    if (ps.mode !== 'exam' || ps.submitted || !ps.timerRunning) return;
    const limitSec = (Number(ps.limitMin) || 120) * 60;
    if (ps.timerMode === 'countdown' && (ps.elapsedSec || 0) >= limitSec) {
      ps.timerRunning = false;
      saveRecords();
      paintExamTimerPill(ps);
      showToast('考试倒计时已结束');
      return;
    }
    ps.elapsedSec = (ps.elapsedSec || 0) + 1;
    if (ps.elapsedSec % 30 === 0) saveRecords();
    paintExamTimerPill(ps);
  }, 1000);
}
function toggleExamTimer() {
  if (!isPaperChapter(state.chapter)) return;
  const ps = getPaperState(state.chapter);
  if (ps.submitted) return;
  ps.timerRunning = !ps.timerRunning;
  saveRecords();
  paintExamTimerPill(ps);
}
function setPaperMode(mode) {
  if (!isPaperChapter(state.chapter)) return;
  __startAttempt();
  const s = curSubject(), ps = getPaperState(state.chapter);
  if (ps.submitted) return;
  ps.mode = mode === 'review' ? 'review' : 'exam';
  if (ps.mode === 'review') state.studyMode = 'study';
  if (ps.mode === 'exam') {
    if (!ps.submitted) {
      ps.timerRunning = true;
      s.questions.forEach(q => {
        if (q.chapter === state.chapter) {
          state.openMap[q.id] = false;
          if (Array.isArray(q.subquestions)) q.subquestions.forEach((_, idx) => { state.subOpenMap[`${q.id}__${idx}`] = false; });
        }
      });
    }
    if (state.studyMode === 'study') state.studyMode = 'quiz';
  }
  saveRecords();
  applyPrefs();
  renderBank();
}
function saveExamDraft(qid, val) {
  if (!isPaperChapter(state.chapter)) return;
  const ps = getPaperState(state.chapter);
  if (val && val.trim()) ps.drafts[qid] = val; else delete ps.drafts[qid];
  const mast=document.getElementById('paperMasthead');if(mast)mast.outerHTML=buildPaperMastheadHtml();
  const q=currentFiltered.find(x=>x.id===qid);const sc=q&&el('secBox-'+q.type);
  if(sc){const entries=currentFiltered.filter(x=>x.type===q.type);sc.textContent=countPaperAnswered(entries,curRec(),ps)+' / '+entries.length+' 题'}
  curRec().lastQid=qid;curRec().lastChapter=state.chapter;
  saveRecords();
}
function getQuestionMaxPts(q) {
  const m = String(q.score || '').match(/\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : 0;
}
function countPaperAnswered(items, rec, ps) {
  let cnt = 0;
  items.forEach(q => {
    if (isChoiceQuestion(q)) { if (rec.userAns[q.id]) cnt++; }
    else if ((ps.drafts && ps.drafts[q.id] && ps.drafts[q.id].trim()) || (rec.userReasons && rec.userReasons[q.id])) cnt++;
  });
  return cnt;
}
function confirmSubmitExamPaper() {
  if (!isPaperChapter(state.chapter)) return;
  const s = curSubject(), rec = curRec(), ps = getPaperState(state.chapter);
  if (ps.submitted) return;
  const paperQs = s.questions.filter(q => q.chapter === state.chapter);
  const answered = countPaperAnswered(paperQs, rec, ps);
  const unanswered = paperQs.length - answered;
  if (unanswered > 0) {
    openConfirmModal({
      title: '确认交卷批改',
      message: `本卷共 ${paperQs.length} 题，已作答 ${answered} 题，还有 ${unanswered} 题未填写。确定现在交卷批改吗？`,
      confirmText: '确认交卷',
      danger: false,
      onConfirm: submitExamPaper
    });
    return;
  }
  submitExamPaper();
}
function submitExamPaper() {
  if (!isPaperChapter(state.chapter)) return;
  const s = curSubject(), rec = curRec(), ps = getPaperState(state.chapter);
  const paperQs = s.questions.filter(q => q.chapter === state.chapter);
  if(ps.submitted)return;
  state.typeFilter=[];state.freqFilter=[];state.levelFilter=[];state.statusFilter='all';state.searchKw='';state.studyMode='quiz';deskStorage.setItem(isMobile()?'sd_mode_mob':'sd_mode_desk','quiz');syncSearchInputs();applyPrefs();
  let objEarned = 0, objMax = 0, objRightCnt = 0, objTotalCnt = 0, subjMax = 0;
  paperQs.forEach(q => {
    const pts = getQuestionMaxPts(q) || 2;
    if (isChoiceQuestion(q)) {
      objMax += pts; objTotalCnt++;
      const picked = rec.userAns[q.id], pure = choiceAnswerNorm(q);
      if (isChoiceRight(q, picked)) {
        objEarned += pts; objRightCnt++;
        rec.done[q.id] = true;
        if (rec.manualWrong) delete rec.manualWrong[q.id];
      } else {
        delete rec.done[q.id];
      }
      state.openMap[q.id] = true;
    } else {
      subjMax += pts;
      state.openMap[q.id] = true;
      if (Array.isArray(q.subquestions)) q.subquestions.forEach((_, idx) => { state.subOpenMap[`${q.id}__${idx}`] = true; });
    }
  });
  ps.mode = 'exam';
  ps.submitted = true;
  ps.timerRunning = false;
  ps.submitAt = Date.now();
  ps.objEarned = objEarned;
  ps.objMax = objMax;
  ps.subjMax = subjMax;
  saveRecords();
  renderBank();
  showToast(`已交卷！客观题得分 ${objEarned} / ${objMax} 分（对 ${objRightCnt}/${objTotalCnt} 题），请自评主观题`);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function selfGradeSubj(qid, pts, isMastered) {
  if (!isPaperChapter(state.chapter)) return;
  const rec = curRec(), ps = getPaperState(state.chapter);
  ps.selfScores[qid] = pts;
  if (isMastered) {
    rec.done[qid] = true;
    if (rec.manualWrong) delete rec.manualWrong[qid];
  } else if (pts === 0) {
    if (!rec.manualWrong) rec.manualWrong = {};
    rec.manualWrong[qid] = true;
    delete rec.done[qid];
  } else {
    delete rec.done[qid];
  }
  saveRecords();
  patchSingleCard(qid);
}
function resetPaperExamNow() {
  if (!isPaperChapter(state.chapter)) return;
  const s = curSubject(), rec = curRec();
  const paperQs = s.questions.filter(q => q.chapter === state.chapter);
  paperQs.forEach(q => {
    delete rec.userAns[q.id]; delete rec.done[q.id];
    if (rec.manualWrong) delete rec.manualWrong[q.id];
    if (rec.userReasons) delete rec.userReasons[q.id];
    state.openMap[q.id] = false;
    if (Array.isArray(q.subquestions)) q.subquestions.forEach((_, idx) => { state.subOpenMap[`${q.id}__${idx}`] = false; });
  });
  const prevTimer = rec.paperStates[state.chapter] || {};
  rec.paperStates[state.chapter] = { mode: 'exam', submitted: false, submitAt: 0, elapsedSec: 0, timerRunning: true, timerMode: prevTimer.timerMode === 'countdown' ? 'countdown' : 'up', limitSec: prevTimer.limitSec || 7200, objEarned: 0, objMax: 0, subjMax: 0, drafts: {}, selfScores: {} };
  state.studyMode = 'quiz';
  deskStorage.setItem(isMobile() ? 'sd_mode_mob' : 'sd_mode_desk', 'quiz');
  saveRecords();
  applyPrefs();
  renderBank();
  showToast('已重置本卷，进入全新闭卷自测');
}
function confirmResetPaperExam() {
  openConfirmModal({
    title: '重考本卷确认',
    message: `确定清空本套试卷的作答、草稿与评分，重新开始闭卷自测吗？`,
    confirmText: '重新自测',
    danger: false,
    onConfirm: resetPaperExamNow
  });
}

function buildPaperMastheadHtml() {
  const s = curSubject(), rec = curRec(), ps = getPaperState(state.chapter);
  const paperChs = (s.chapters || []).filter(c => isPaperChapter(c));
  const wholePaper=s.questions.filter(q=>q.chapter===state.chapter);
  const doneCnt = wholePaper.filter(q => rec.done[q.id]).length;
  const answeredCnt = countPaperAnswered(wholePaper, rec, ps);
  const totalPts = wholePaper.reduce((acc, q) => acc + (parseInt(q.score || '0', 10) || 0), 0);
  const groups = groupItemsByType(wholePaper);
  const headCols = groups.map(g => {
    const m = getPaperSectionMeta(g.type, g.entries);
    return `<th onclick="scrollToPart('part-${jsAttr(g.type)}')" title="点击跳转至${escapeHtml(m.title)}">${escapeHtml(m.title)}</th>`;
  }).join('');
  const scoreCols = groups.map(g => {
    const pts = g.entries.reduce((acc, e) => acc + (parseInt(e.q.score || '0', 10) || 0), 0);
    return `<td>${pts} 分</td>`;
  }).join('');
  const doneCols = groups.map(g => {
    const gDone = g.entries.filter(e => rec.done[e.q.id]).length;
    return `<td>${ps.mode === 'exam' && !ps.submitted ? `作答 ${g.entries.filter(e => isChoiceQuestion(e.q) ? !!rec.userAns[e.q.id] : !!(ps.drafts[e.q.id] || rec.userReasons[e.q.id])).length}/${g.entries.length}` : `掌握 ${gDone}/${g.entries.length}`}</td>`;
  }).join('');

  const paperSwitchPills = paperChs.length > 1 ? `<div class="exam-paper-tabs">${paperChs.map(pCh => `<button class="pill-btn ${state.chapter === pCh ? 'primary' : 'outline'}" style="height:29px;padding:0 13px;font-size:12px;" onclick="selectChapter('${jsAttr(pCh)}')">${escapeHtml(formatPaperShort(pCh))}</button>`).join('')}</div>` : '';

  let bannerHtml = '';
  if (ps.submitted) {
    let subjEarned = 0, subjGradedCnt = 0, subjTotalCnt = 0;
    wholePaper.forEach(q => {
      if (!isChoiceQuestion(q)) {
        subjTotalCnt++;
        if (q.id in ps.selfScores) { subjEarned += Number(ps.selfScores[q.id]) || 0; subjGradedCnt++; }
      }
    });
    const objE = Number(ps.objEarned || 0), objM = Number(ps.objMax || 0), subjM = Number(ps.subjMax || 0);
    const totalScore = objE + subjEarned;
    bannerHtml = `
      <div class="exam-score-banner">
        <div class="exam-score-main">
          <div class="exam-score-val">${totalScore} <span class="exam-score-den">/ ${totalPts || 100} 分</span></div>
          <div class="exam-score-sub">客观实得 ${objE}/${objM} 分 · 主观自评 ${subjEarned}/${subjM} 分（已评 ${subjGradedCnt}/${subjTotalCnt} 题）· 用时 ${fmtClock(ps.elapsedSec)}</div>
        </div>
        <div class="exam-score-acts">
          <button class="pill-btn outline" onclick="openExportModal('paper')">导出试卷</button>
          <button class="pill-btn primary" onclick="confirmResetPaperExam()">重考本卷</button>
        </div>
      </div>
    `;
  } else {
    const modeToggle = `
      <div class="mode-switch" data-glass="1">
        <button class="mode-btn ${ps.mode === 'exam' ? 'active' : ''}" onclick="setPaperMode('exam')">闭卷自测</button>
        <button class="mode-btn ${ps.mode === 'review' ? 'active' : ''}" onclick="setPaperMode('review')">核对精读</button>
      </div>
    `;
    const timerLow = ps.timerMode === 'countdown' && ((ps.limitSec || 7200) - (ps.elapsedSec || 0)) <= 900;
    const timerBtn = ps.mode === 'exam' ? `<button class="pill-btn outline" id="examTimerPill"${timerLow ? ' style="color:var(--err);border-color:var(--err-border);"' : ''} onclick="toggleExamTimer()">${fmtExamTimerText(ps)}</button><button class="pill-btn" id="examTimerModeBtn" style="height:30px;padding:0 10px;font-size:11.5px;" onclick="toggleExamTimerMode()">${ps.timerMode === 'countdown' ? '切正计时' : '120分倒计时'}</button>` : '';
    const rightActs = ps.mode === 'exam'
      ? `${timerBtn}<span class="result-info">已作答 ${answeredCnt}/${wholePaper.length}</span><button class="pill-btn primary" onclick="confirmSubmitExamPaper()">交卷批改</button>`
      : `<button class="pill-btn" onclick="toggleAllAns(false)">纯卷模式</button><button class="pill-btn" onclick="toggleAllAns(true)">展开全解</button><button class="pill-btn" onclick="openExportModal('paper')">导出试卷</button><button class="pill-btn" onclick="confirmRedoCurrentList()">重置</button>`;
    bannerHtml = `
      <div class="exam-mode-bar">
        <div class="toolbar-row">${modeToggle}</div>
        <div class="toolbar-row">${rightActs}</div>
      </div>
    `;
  }

  return `
    <div class="exam-head" id="paperMasthead">
      ${paperSwitchPills}
      <h2 class="exam-head-title">《${escapeHtml(s.shortName || s.name)}》${escapeHtml(formatPaperShort(state.chapter))}</h2>
      <p class="exam-head-meta">${totalPts ? `满分 ${totalPts} 分 · ` : ''}共 ${wholePaper.length} 题 · 已掌握 ${doneCnt} 题</p>
      <div class="exam-score-tbl-wrap">
        <table class="exam-score-tbl">
          <thead><tr><th style="width:54px;cursor:default;">题号</th>${headCols}<th>总分</th></tr></thead>
          <tbody>
            <tr><td style="font-weight:700;">分值</td>${scoreCols}<td>${totalPts || 100} 分</td></tr>
            <tr><td style="font-weight:700;">进度</td>${doneCols}<td style="font-weight:700;color:var(--accent);">${ps.mode === 'exam' && !ps.submitted ? `${answeredCnt}/${wholePaper.length}` : `${doneCnt}/${wholePaper.length}`}</td></tr>
          </tbody>
        </table>
      </div>
      ${s.id==='java'?'<p class="note">题型和总分沿用整卷结构，分步评分仅供练习自评。</p>':'<p class="note">判断题请写出理由，简答与计算题请写出过程。自动分数只核对判断与选择题，交卷后请逐题对照解析。</p>'}
      ${wholePaper.length!==currentFiltered.length?`<button class="softLink" onclick="resetFilters(false)">正在筛选，交卷将批改全卷 · 显示全部</button>`:''}${bannerHtml}
    </div>
  `;
}

function syncReasonHeights(scopeEl) {
  const root = scopeEl || document;
  root.querySelectorAll('textarea.reason-input').forEach(el => { if (el.value) autoGrowReason(el); });
}

function patchSingleCard(id) {
  if (state.view === 'wrong') { renderBank(); return; }
  if (state.studyMode === 'focus') { renderBank(); return; }
  const q = currentFiltered.find(x => x.id === id);
  const el = document.getElementById(`card-${id}`);
  if (!q || !el) { renderBank(); return; }
  const seq = seqMap[id] || (currentFiltered.indexOf(q) + 1);
  const inPaper = (state.view === 'papers' || isPaperChapter(state.chapter)) && state.view !== 'wrong';
  el.outerHTML = renderQuestionCard(q, seq, inPaper);
  syncReasonHeights(document.getElementById(`card-${id}`));
  const mast = document.getElementById('paperMasthead');
  if (mast) mast.outerHTML = buildPaperMastheadHtml();
  if (inPaper) {
    const rec = curRec(), ps = getPaperState(state.chapter);
    groupItemsByType(currentFiltered).forEach(g => {
      const box = document.getElementById(`secBox-${g.type}`);
      if (box) {
        const gCnt = (ps.mode === 'exam' && !ps.submitted)
          ? g.entries.filter(e => isChoiceQuestion(e.q) ? !!rec.userAns[e.q.id] : !!(ps.drafts[e.q.id] || rec.userReasons[e.q.id])).length
          : g.entries.filter(e => rec.done[e.q.id]).length;
        box.textContent = `${gCnt} / ${g.entries.length} 题`;
      }
    });
  }
  renderRailTree(getBaseList());
  updateWrongBadge();
  renderGlobalHud();
  renderMobileDock();
  if (document.getElementById('answerSheet').classList.contains('open')) renderAnswerSheetGrid();
}

function __bankSig() {
 return JSON.stringify([state.subjectId, state.view, state.chapter, state.page, state.focusIdx, state.studyMode, state.searchKw, state.onlyTopic, state.scopeFilter, state.statusFilter, state.wrongScope, state.wrongCauseFilter, state.typeFilter, state.levelFilter, state.freqFilter, state.pageSize, state.sessionIds, state.sortMode]);
}
function __showBankBlocksLoading(kind) {
 const qbox = document.getElementById('qContainer');
 if (!qbox) return;
 if (kind === 'paper') qbox.innerHTML = `<div class="q-card study-state" data-glass="2" id="sdPaperLoading"><p>正在加载本卷题目…</p><small>题目完整加载后自动显示并开始计时。</small></div>`;
 else qbox.innerHTML = `<div class="q-card study-state" data-glass="2" id="sdBankLoading"><p>正在加载当前页题目…</p></div>`;
}
function __ensureBankBlocks(sid, blocks, sig, kind) {
 const sorted = blocks.slice().sort();
 const key = sid + '::' + kind + '::' + sorted.join(',') + '::' + sig;
 if (__bankPendingKey === key) { __showBankBlocksLoading(kind); return; }
 __bankPendingKey = key; __bankPendingSig = sig;
 __showBankBlocksLoading(kind);
 loadQuestionBlocks(sid, sorted).then(() => {
  if (__bankPendingKey === key) { __bankPendingKey = ''; __bankPendingSig = ''; }
  if (state.subjectId !== sid) return; // 切科后迟到响应忽略
  if (__bankSig() !== sig) return; // 切页/切章/切卷/筛选变化：忽略迟到响应（题块已缓存）
  if (!['bank', 'papers', 'wrong'].includes(state.view)) return;
  __attemptMark('targetData');
  renderBank();
 }, err => {
  if (__bankPendingKey === key) { __bankPendingKey = ''; __bankPendingSig = ''; }
  if (state.subjectId !== sid || __bankSig() !== sig) return;
  if (__isCancelError(err)) return;
  if (!['bank', 'papers', 'wrong'].includes(state.view)) return;
  const qbox = document.getElementById('qContainer');
  const msg = (err && err.message) || '请检查网络';
  if (qbox) qbox.innerHTML = `<div class="q-card study-state" data-glass="2" id="sdBankError"><p>题目加载失败：${escapeHtml(msg)}</p><div class="study-state-acts"><button class="pill-btn primary" onclick="retryBankBlocks()">重试加载题目</button></div></div>`;
  showToast('题目加载失败：' + msg + '，已保留当前进度，可点击重试');
  __attemptMark('targetData'); __attemptMark('render');
  __scheduleContentReady('error', 'error');
 });
}
function retryBankBlocks() { __startAttempt(); renderBank(); }
function retryKbChapterLoad() { __startAttempt(); renderKB(); }
function renderBank() {
 afterNavigation();
  if (state.view !== 'bank' && state.view !== 'papers' && state.view !== 'wrong') return;
  /* 题库搜索：首次输入关键词才按需加载当前科搜索索引；索引未就绪显示加载占位，不误报 0 结果 */
  const __bankKw = (state.searchKw || '').trim().toLowerCase();
  if (__bankKw) {
    const __sIdx = curSubject();
    if (!__searchIndexReadyFor(__sIdx, 'q')) {
      __requestSearchIndex('bank', __sIdx.id, __bankKw);
      return;
    }
  }
  const s = curSubject(), paperChs = (s.chapters || []).filter(c => isPaperChapter(c));
  if (state.view === 'papers') {
    if (!isPaperChapter(state.chapter) && paperChs.length) state.chapter = paperChs[0];
    if (isPaperChapter(state.chapter) && state.studyMode === 'study') {
      const psCur = getPaperState(state.chapter);
      if (!psCur.submitted && psCur.mode !== 'review') { psCur.mode = 'review'; saveRecords(); }
    }
  } else if (state.view === 'bank' && isPaperChapter(state.chapter)) {
    state.chapter = 'all';
  }
  document.body.classList.toggle('closedBook', isPaperExamLocked());
  const baseList = getBaseList();
  renderRailTree(baseList);
  currentFiltered = getFilteredList(baseList);
  currentFiltered.forEach((q, i) => { seqMap[q.id] = i + 1; });
  renderFilterChips();
  updateTopCrumb(currentFiltered.length);

  const rInfo = document.getElementById('resultInfo');
  const __qProg = state.searchKw.trim() ? __searchProgressMap.get(__searchCacheKey(curSubject().id, 'q')) : null;
  if (rInfo) {
    rInfo.textContent = (__qProg && !__qProg.done)
      ? `已匹配 ${currentFiltered.length} 题 · 正文补全中 (${__qProg.loaded}/${__qProg.total})…`
      : `共 ${currentFiltered.length} 题`;
  }
  const container = document.getElementById('qContainer');

  const inPaperTop = (state.view === 'papers' || isPaperChapter(state.chapter)) && state.view !== 'wrong';
  const chapScopePool = baseList.filter(q => state.chapter === 'all' || q.chapter === state.chapter);
  const showBankScopeBar = !state.onlyTopic && !inPaperTop && state.view === 'bank' && chapScopePool.some(q => q.scope === 'teacher' || q.scope === 'extra');
  const bankTCnt = showBankScopeBar ? chapScopePool.filter(q => q.scope === 'teacher').length : 0;
  const bankECnt = showBankScopeBar ? chapScopePool.filter(q => q.scope === 'extra').length : 0;
  const bankScopeBarHtml = state.onlyTopic?`<div class="topicBar"><button class="softLink" onclick="goLesson('${state.onlyTopic}')">← ${esc(topic(state.onlyTopic)?.name)}</button><button class="pill-btn" onclick="resetFilters(false)">全部练习</button></div>`:showBankScopeBar ? `
    <div class="scope-bar">
      <span class="scope-bar-lbl">重点范围快速切换</span>
      <div class="scope-pills">
        <button class="scope-pill ${state.scopeFilter === 'all' ? 'active' : ''}" onclick="setBankScopeFilter('all')">全部题目 (${chapScopePool.length})</button>
        <button class="scope-pill is-teacher ${state.scopeFilter === 'teacher' ? 'active' : ''}" onclick="setBankScopeFilter('teacher')">核心重点 (${bankTCnt})</button>
        <button class="scope-pill is-extra ${state.scopeFilter === 'extra' ? 'active' : ''}" onclick="setBankScopeFilter('extra')">其他题目 (${bankECnt})</button>
      </div>
    </div>` : '';

  if (!currentFiltered.length) {
    const kwTrim = state.searchKw.trim();
    let allChSearchBtn = '';
    if (kwTrim && state.view === 'bank' && state.chapter !== 'all') {
      const savedCh = state.chapter;
      state.chapter = 'all';
      const allHits = getFilteredList(baseList).length;
      state.chapter = savedCh;
      allChSearchBtn = `<div style="margin-top:12px;"><button class="pill-btn primary" onclick="selectChapter('all')">在全学科题库中搜索「${escapeHtml(kwTrim)}」${allHits ? `（找到 ${allHits} 题）` : ''}</button></div>`;
    }
    const emptyMsg = state.view === 'wrong'
      ? '错题本目前为空。答错的选择题/判断题，或点击“错题”/“收藏”的题目都会自动归集于此。'
      : (state.view === 'papers' ? '未找到符合条件的试题，请清除搜索或筛选。' : (kwTrim && state.chapter !== 'all' ? `当前章节「${escapeHtml(state.chapter)}」中未找到包含“${escapeHtml(kwTrim)}”的题目。` : '当前筛选条件下暂无题目，可点击上方“全部题目”或重置筛选条件。'));
    container.innerHTML = `${bankScopeBarHtml}<div class="q-card study-state" data-glass="2"><p>${emptyMsg}</p>${allChSearchBtn}${state.scopeFilter !== 'all' ? '<div class="study-state-acts"><button class="pill-btn primary" onclick="setBankScopeFilter(\'all\')">显示本章全部题目</button></div>' : ''}</div>`;
    renderGlobalHud(); renderMobileDock();
    __attemptMark('catalog'); __attemptMark('targetData'); __attemptMark('render');
    __scheduleContentReady(state.view === 'papers' ? 'paper' : 'practice', 'empty');
    return;
  }

  /* 题块按需加载：整卷取本卷全部题块；分章/错题/搜索列表只取当前页题块；单题只取当前题块 */
  {
    let pageItems = [];
    if (state.view === 'papers') {
      pageItems = (s.questions || []).filter(q => q.chapter === state.chapter);
    } else if (state.studyMode === 'focus') {
      const fi = Math.min(Math.max(state.focusIdx, 0), currentFiltered.length - 1);
      if (currentFiltered[fi]) pageItems = [currentFiltered[fi]];
    } else {
      const effSize = getEffectivePageSize(currentFiltered.length);
      const totalPages = Math.max(1, Math.ceil(currentFiltered.length / effSize));
      if (state.page >= totalPages) state.page = totalPages - 1;
      if (state.page < 0) state.page = 0;
      const start = state.page * effSize;
      pageItems = currentFiltered.slice(start, start + effSize);
    }
    const needBlocks = __neededBlocksForQuestions(pageItems);
    if (needBlocks.length) {
      __ensureBankBlocks(s.id, needBlocks, __bankSig(), state.view === 'papers' ? 'paper' : (state.studyMode === 'focus' ? 'focus' : 'page'));
      return;
    }
  }
  if (state.view === 'papers') ensureExamTimerTick(); // 本卷题块完整后才启动计时
  currentFiltered = currentFiltered.map(q => __resolveQuestionObj(s, q));

  const rec = curRec(), inPaper = (state.view === 'papers' || isPaperChapter(state.chapter)) && state.view !== 'wrong';

  if (state.studyMode === 'focus') {
    if (state.focusIdx >= currentFiltered.length) state.focusIdx = currentFiltered.length - 1;
    if (state.focusIdx < 0) state.focusIdx = 0;
    const curQ = currentFiltered[state.focusIdx];
    rec.lastQid = curQ.id; rec.lastChapter = state.chapter; saveRecords();
    const splitOn = isSplitActive();
    const qBody = splitOn ? renderSplitQuestion(curQ, state.focusIdx + 1, inPaper) : renderQuestionCard(curQ, state.focusIdx + 1, inPaper);
    const partLabel = inPaper ? ` · ${getPaperSectionMeta(curQ.type).title}` : (state.chapter === 'all' ? ` · ${curQ.chapter}` : '');
    const exitFocusBtn = `<button class="pill-btn" onclick="setStudyMode('quiz')">返回${inPaper ? '整卷' : '列表'}</button>`;
    const dockHtml = state.globalMode ? '' : `
      <div class="focus-dock">
        <div class="toolbar-row">
          <button class="pill-btn" onclick="stepFocus(-1)">上一题</button>
          <button class="pill-btn soft" onclick="openAnswerSheet()" style="font-variant-numeric:tabular-nums;">${state.focusIdx + 1} / ${currentFiltered.length}${escapeHtml(partLabel)}</button>
          <button class="pill-btn" onclick="stepFocus(1)">下一题</button>
        </div>
        <div class="toolbar-row">
          ${exitFocusBtn}
          <button class="pill-btn split-toggle-btn" onclick="toggleSplitLayout()">${state.splitLayout === 'split' ? '左题右解' : '居中单栏'}</button>
        </div>
      </div>
      <div class="kbd-hint"><span class="kbd-g"><kbd>← →</kbd>切题</span><span class="kbd-g"><kbd>Space</kbd>解析</span><span class="kbd-g"><kbd>A–D</kbd>选答</span><span class="kbd-g"><kbd>M</kbd>掌握</span><span class="kbd-g"><kbd>R</kbd>重做</span><span class="kbd-g"><kbd>F</kbd>收藏</span></div>
    `;
    /* 整卷单题：与列表/精读同构 —— 卷头 + 题目区都装进同一张 exam-paper-sheet 卷子卡，
       浮动 dock（上一题/下一题）留在卡外 */
    const focusStageHtml = `<div class="focus-stage ${splitOn ? 'is-split-viewport' : ''}">${qBody}</div>`;
    container.innerHTML = inPaper
      ? `<div class="exam-paper-sheet" data-glass="2"><div class="exam-sheet-main">${buildPaperMastheadHtml()}${focusStageHtml}</div></div>${dockHtml}`
      : `${bankScopeBarHtml}<div class="focus-stage ${splitOn ? 'is-split-viewport' : ''}">${qBody}${dockHtml}</div>`;
  } else if (inPaper) {
    const ps = getPaperState(state.chapter);
    const inExamUnsubmitted = ps.mode === 'exam' && !ps.submitted;
    const groups = groupItemsByType(currentFiltered);
    const sectionsHtml = groups.map(g => {
      const m = getPaperSectionMeta(g.type, g.entries);
      const gCnt = inExamUnsubmitted
        ? g.entries.filter(e => isChoiceQuestion(e.q) ? !!rec.userAns[e.q.id] : !!(ps.drafts[e.q.id] || rec.userReasons[e.q.id])).length
        : g.entries.filter(e => rec.done[e.q.id]).length;
      const allGroupOpen = g.entries.every(e => isQuestionOpen(e.q, true));
      const secActs = inExamUnsubmitted ? '' : `
          <div class="sec-div-acts">
            <button class="pill-btn" style="height:30px;padding:0 12px;font-size:12px;" onclick="toggleGroupAns('${jsAttr(g.type)}', ${!allGroupOpen})">${allGroupOpen ? '收起解析' : '全部看解析'}</button>
          </div>`;
      return `
        <div class="exam-sec-head" id="part-${escapeHtml(g.type)}">
          <div class="exam-sec-left">
            <div class="exam-sec-box">
              <div class="exam-sec-box-lbl">${inExamUnsubmitted ? '已作答' : '已掌握'}</div>
              <div class="exam-sec-box-val" id="secBox-${escapeHtml(g.type)}">${gCnt} / ${g.entries.length} 题</div>
            </div>
            <div>
              <h3 class="exam-sec-title">${escapeHtml(m.title)}</h3>
              <div class="exam-sec-sub">${escapeHtml(m.sub)}</div>
            </div>
          </div>
          ${secActs}
        </div>
        ${g.entries.map(e => renderQuestionCard(e.q, e.globalIdx + 1, true)).join('')}
      `;
    }).join('');
    container.innerHTML = `
      <div class="exam-paper-sheet" data-glass="2">
        <div class="exam-sheet-main">
          ${buildPaperMastheadHtml()}
          ${sectionsHtml}
        </div>
      </div>
    `;
  } else {
    const effSize = getEffectivePageSize(currentFiltered.length);
    const totalPages = Math.max(1, Math.ceil(currentFiltered.length / effSize));
    if (state.page >= totalPages) state.page = totalPages - 1;
    if (state.page < 0) state.page = 0;
    const start = state.page * effSize, slice = currentFiltered.slice(start, start + effSize);

    const groupSliceBy = (keyFn) => {
      const groups = [], map = new Map();
      slice.forEach((q, idx) => {
        const k = keyFn(q);
        if (!map.has(k)) { const g = { key: k, entries: [] }; map.set(k, g); groups.push(g); }
        map.get(k).entries.push({ q, globalIdx: start + idx });
      });
      return groups;
    };

    let bodyHtml = '';
    if (state.sortMode === 'levelAsc') {
      const lvOrder = ['Lv.1 基础', 'Lv.2 进阶', 'Lv.3 挑战', '基础巩固', '核心必考', '拓展拔高'];
      const lvLabel = q => q.level || (q.freq === '基础' ? '基础巩固' : (q.freq === '必考' ? '核心必考' : '拓展拔高'));
      const groups = groupSliceBy(lvLabel).sort((a, b) => (lvOrder.indexOf(a.key) + 1 || 99) - (lvOrder.indexOf(b.key) + 1 || 99));
      bodyHtml = groups.map((g, gIdx) => {
        const cn = SECTION_CN_NUMS[gIdx] || String(gIdx + 1);
        const totalInLv = currentFiltered.filter(q => lvLabel(q) === g.key).length;
        return `
          <div class="sec-divider">
            <div><h3 class="sec-div-title">${cn}、${escapeHtml(g.key)}</h3><div class="sec-div-sub">本阶共 ${totalInLv} 题</div></div>
          </div>
          ${g.entries.map(e => renderQuestionCard(e.q, e.globalIdx + 1)).join('')}
        `;
      }).join('');
    } else if ((state.chapter !== 'all' || state.sortMode === 'typeGroup') && (!Array.isArray(state.typeFilter) || state.typeFilter.length !== 1)) {
      const typesOrder = getSubjectTypes(curSubject());
      const groups = groupSliceBy(q => q.type || '题目');
      bodyHtml = groups.map(g => {
        const tIdx = typesOrder.indexOf(g.key);
        const cn = SECTION_CN_NUMS[tIdx >= 0 ? tIdx : 0] || String((tIdx >= 0 ? tIdx : 0) + 1);
        const totalInType = currentFiltered.filter(q => (q.type || '题目') === g.key).length;
        const subDesc = totalPages > 1 ? `本页 ${g.entries.length} / ${totalInType} 题` : `共 ${totalInType} 题`;
        const allGroupOpen = g.entries.every(e => isQuestionOpen(e.q, false));
        return `
          <div class="sec-divider">
            <div><h3 class="sec-div-title">${cn}、${escapeHtml(g.key)}</h3><div class="sec-div-sub">${subDesc}</div></div>
            <div class="sec-div-acts">
              <button class="pill-btn" style="height:30px;padding:0 12px;font-size:12px;" onclick="toggleGroupAns('${jsAttr(g.key)}', ${!allGroupOpen})">${allGroupOpen ? '收起解析' : '全部看解析'}</button>
            </div>
          </div>
          ${g.entries.map(e => renderQuestionCard(e.q, e.globalIdx + 1)).join('')}
        `;
      }).join('');
    } else if (state.chapter === 'all' && state.sortMode === 'default' && state.view === 'bank') {
      const groups = groupSliceBy(q => q.chapter || '未分章');
      bodyHtml = groups.map(g => {
        const totalInCh = currentFiltered.filter(q => (q.chapter || '未分章') === g.key).length;
        return `
          <div class="sec-divider">
            <div><h3 class="sec-div-title">${escapeHtml(g.key)}</h3><div class="sec-div-sub">${totalInCh} 题</div></div>
            <div class="sec-div-acts">
              <button class="pill-btn" style="height:30px;padding:0 12px;font-size:12px;" onclick="selectChapter('${jsAttr(g.key)}')">仅看本章</button>
            </div>
          </div>
          ${g.entries.map(e => renderQuestionCard(e.q, e.globalIdx + 1)).join('')}
        `;
      }).join('');
    } else {
      bodyHtml = slice.map((q, idx) => renderQuestionCard(q, start + idx + 1)).join('');
    }
    const pagerHtml = totalPages > 1 ? `<div class="pager"><button class="pill-btn" onclick="stepPage(-1)" ${state.page <= 0 ? 'disabled style="opacity:.45;"' : ''}>上一页</button><span class="result-info">第 ${state.page + 1} / ${totalPages} 页（第 ${start + 1}-${start + slice.length} / 共 ${currentFiltered.length} 题）</span><button class="pill-btn" onclick="stepPage(1)" ${state.page >= totalPages - 1 ? 'disabled style="opacity:.45;"' : ''}>下一页</button><button class="pill-btn primary" onclick="setPref('pageSize','all')">全部展开</button></div>` : '';
    container.innerHTML = bankScopeBarHtml + bodyHtml + pagerHtml;
    // 分块预取：空闲时静默预取下一页所需题块，翻页秒开
    if (totalPages > 1 && state.page < totalPages - 1) {
      const nextSlice = currentFiltered.slice((state.page + 1) * effSize, (state.page + 2) * effSize);
      const nextBlocks = __neededBlocksForQuestions(nextSlice);
      if (nextBlocks.length) {
        const sidPref = curSubject().id;
        __scheduleIdleTask(() => {
          const fresh = nextBlocks.filter(b => {
            const k = sidPref + '::' + b;
            if (__qbPrefetchDone.has(k)) return false;
            __qbPrefetchDone.add(k);
            return true;
          });
          if (fresh.length) loadQuestionBlocks(sidPref, fresh).catch(() => fresh.forEach(b => __qbPrefetchDone.delete(sidPref + '::' + b)));
        }, 700);
      }
    }
  }

  syncReasonHeights(container);
  updateWrongBadge(); renderGlobalHud(); renderMobileDock();
  if (document.getElementById('answerSheet').classList.contains('open')) renderAnswerSheetGrid();
  __attemptMark('catalog'); __attemptMark('targetData'); __attemptMark('render');
  __scheduleContentReady(state.view === 'papers' && isPaperChapter(state.chapter) ? 'paper' : 'practice', 'ok');
}

function buildQuestionCardFoot(q, isDone, isManualWrong, isFav, showRevealRow) {
  const recFoot = curRec(), wmFoot = recFoot.wrongMeta && recFoot.wrongMeta[q.id];
  const canMeta = !isPaperExamLocked() && (state.view === 'wrong' || isManualWrong || isQuestionWrong(q, recFoot));
  const metaBtnHtml = canMeta
    ? `<button class="tool-btn ${wmFoot && (wmFoot.cause || (wmFoot.note && wmFoot.note.trim())) ? 'active-warn' : ''}" onclick="openWrongMetaModal('${q.id}')" title="记录错因与个人备注">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/><path d="M5 6.2h6M5 8.4h3.5"/></svg><span class="tool-lbl">错因</span>
        </button>`
    : '';
  return `
    <div class="q-foot-bar">
      <div class="q-foot-left">${showRevealRow || ''}</div>
      <div class="q-tools">
        <button class="tool-btn ${isDone ? 'active-ok' : ''}" onclick="toggleDone('${q.id}')" title="标记已掌握">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 8.5 6.5 12 13 4.5"/></svg><span class="tool-lbl">${isDone ? '已会' : '掌握'}</span>
        </button>
        <button class="tool-btn ${isManualWrong ? 'active-err' : ''}" onclick="toggleManualWrong('${q.id}')" title="放入/移出错题本">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="8" cy="8" r="6"/><line x1="8" y1="5" x2="8" y2="8.5"/><circle cx="8" cy="11" r="0.6" fill="currentColor"/></svg><span class="tool-lbl">${isManualWrong ? '已收录' : '错题'}</span>
        </button>
        ${metaBtnHtml}
        <button class="tool-btn ${isFav ? 'active-warn' : ''}" onclick="toggleFav('${q.id}')" title="收藏本题">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><polygon points="8 2 9.9 5.9 14.2 6.5 11.1 9.5 11.8 13.8 8 11.8 4.2 13.8 4.9 9.5 1.8 6.5 6.1 5.9"/></svg><span class="tool-lbl">${isFav ? '已藏' : '收藏'}</span>
        </button>
        ${(curSubject().knowledgeBase || []).length ? `<button class="tool-btn" onclick="openRelatedKb('${q.id}')" title="侧滑速览关联知识点">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 3.5h5v9.5h-5zM8.5 3.5h5v9.5h-5z"/></svg><span class="tool-lbl">关联考点</span>
        </button>` : ''}
        <button class="tool-btn" onclick="openPromptModal('${q.id}')" title="复制 AI 提问口令">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 5.5v-2a1.5 1.5 0 0 1 1.5-1.5h5.5a1.5 1.5 0 0 1 1.5 1.5V9a1.5 1.5 0 0 1-1.5 1.5h-2"/><rect x="2" y="5.5" width="8.5" height="8.5" rx="1.5"/></svg><span class="tool-lbl">提问</span>
        </button>
      </div>
    </div>
  `;
}

function buildSubjSelfGradeHtml(q, inPaper, ps, isDone, isManualWrong) {
  if (inPaper && ps && ps.submitted && !isChoiceQuestion(q)) {
    const maxP = getQuestionMaxPts(q) || 10;
    const halfP = Math.round((maxP / 2) * 10) / 10;
    const curS = (ps.selfScores && (q.id in ps.selfScores)) ? ps.selfScores[q.id] : null;
    const draft = (ps.drafts && ps.drafts[q.id] || '').trim();
    const draftQuote = draft ? `<div class="reason-draft-quote"><strong>我的草稿：</strong>${escapeHtml(draft)}</div>` : '';
    return `${draftQuote}<div class="self-grade-bar"><span>主观题自评（满分 ${maxP} 分）：</span><div style="display:flex;gap:6px;flex-wrap:wrap;"><button class="pill-btn ${curS === maxP ? 'primary' : ''}" style="height:28px;padding:0 11px;font-size:12px;" onclick="selfGradeSubj('${q.id}',${maxP},true)">满分 (${maxP})</button><button class="pill-btn ${curS === halfP ? 'active' : ''}" style="height:28px;padding:0 11px;font-size:12px;" onclick="selfGradeSubj('${q.id}',${halfP},false)">半分 (${halfP})</button><button class="pill-btn ${curS === 0 ? 'danger' : ''}" style="height:28px;padding:0 11px;font-size:12px;" onclick="selfGradeSubj('${q.id}',0,false)">0 分</button><select aria-label="自评得分" onchange="if(this.value!=='')selfGradeSubj('${q.id}',+this.value,+this.value===${maxP})"><option value="">自选分数</option>${Array.from({length:maxP*2+1},(_,i)=>`<option value="${i/2}" ${curS===i/2?'selected':''}>${i/2} 分</option>`).join('')}</select></div></div>`;
  }
  if (!inPaper && !isChoiceQuestion(q)) {
    return `<div class="reason-check-bar"><span>主动回忆核对：</span><div style="display:flex;gap:6px;flex-wrap:wrap;"><button class="pill-btn ${isDone ? 'active' : ''}" style="height:28px;padding:0 11px;font-size:12px;" onclick="toggleDone('${q.id}')">${isDone ? '已标掌握' : '做对了·标掌握'}</button><button class="pill-btn ${isManualWrong ? 'active' : ''}" style="height:28px;padding:0 11px;font-size:12px;color:var(--err);" onclick="toggleManualWrong('${q.id}')">${isManualWrong ? '已收录题' : '不会·存错题'}</button></div></div>`;
  }
  return '';
}

function buildQuestionHeaderAndOptions(q, seqNum, inPaper) {
  const rec = curRec(), isFav = !!rec.fav[q.id], isDone = !!rec.done[q.id];
  const isManualWrong = !!(rec.manualWrong && rec.manualWrong[q.id]), isWrong = isQuestionWrong(q, rec);
  const wrongMeta = rec.wrongMeta && rec.wrongMeta[q.id];
  const showWrongMeta = !!(wrongMeta && (state.view === 'wrong' || isManualWrong || isWrong));
  const picked = rec.userAns[q.id], pureAns = (q.answer || '').trim().charAt(0).toUpperCase();
  const isStdChoice = isChoiceQuestion(q), isBianxi = q.type === '判断';
  const ps = inPaper ? getPaperState(state.chapter) : null;
  const inPaperExam = !!(ps && ps.mode === 'exam' && !ps.submitted);
  const showChapInTag = state.chapter === 'all' || state.view === 'wrong';
  const typeOnlyTag = !showChapInTag && !q.freq && !q.level && !q.score && q.type;
  const freqCls = q.freq === '必考' ? 'tag-core' : (q.freq === '基础' ? 'tag-base' : 'tag-skip');
  const freqLabel = q.freq === '必考' ? '必考' : (q.freq === '基础' ? '基础' : '拓展');
  const lvStr = String(q.level || '');
  const lvCls = lvStr.includes('Lv.1') ? 'tag-lv1' : (lvStr.includes('Lv.2') ? 'tag-lv2' : 'tag-lv3');

  const metaHtml = `
      <div class="q-meta">
        ${seqNum ? (inPaper ? `<span class="paper-q-num">${seqNum}.</span>` : `<span class="q-num-badge">第 ${seqNum} 题</span>`) : ''}
        <span class="q-id-txt">${q.id}</span>
        ${q.level ? `<span class="tag ${lvCls}">${escapeHtml(q.level)}</span>` : ''}
        ${q.score ? `<span class="tag tag-score">${escapeHtml(q.score)}</span>` : ''}
        ${showChapInTag ? `<span class="tag tag-muted">${escapeHtml(q.chapter)} · ${escapeHtml(q.type)}</span>` : (typeOnlyTag ? `<span class="tag tag-muted">${escapeHtml(q.type)}</span>` : '')}
        ${!q.level && q.sourceTag ? `<span class="tag tag-src">${escapeHtml(q.sourceTag)}</span>` : ''}
        ${!inPaper && q.scope === 'teacher' ? '<span class="tag tag-teacher">核心重点</span>' : (!inPaper && q.scope === 'extra' ? '<span class="tag tag-extra">补充入门</span>' : (!inPaper && q.freq ? `<span class="tag ${freqCls}">${freqLabel}</span>` : ''))}
        ${showWrongMeta && wrongMeta.cause ? `<span class="tag tag-cause">错因 · ${escapeHtml(WRONG_CAUSES[wrongMeta.cause] || wrongMeta.cause)}</span>` : ''}
      </div>
  `;

  const focusJumpBtn = state.studyMode !== 'focus'
    ? `<button class="tool-btn focus-entry-btn" onclick="focusThisQuestion('${q.id}')" title="切至单题专注视图"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M10 2.5h3.5V6M6 13.5H2.5V10M13.5 2.5l-4 4M2.5 13.5l4-4"/></svg><span>单题</span></button>`
    : '';

  const topHtml = `
    <div class="q-top">
      ${metaHtml}
      <div class="q-tools">${focusJumpBtn}</div>
    </div>
    <div class="q-stem">${formatRichText(q.stem)}</div>
    ${q.diagram ? renderDiagramHtml(q.diagram) : ''}
  `;

  let optHtml = '';
  const isCodeLine = txt => /(?:;|=>|\(\)|\{\}|\b(?:int|float|double|boolean|byte|short|long|char|String|System\.|public|class|void|SELECT|FROM|WHERE|INSERT|CREATE)\b|\.class\b|\.java\b)/i.test(txt) && !/[\u4e00-\u9fff]{6,}/.test(txt);
  if (Array.isArray(q.options) && q.options.length) {
    const isMultiNow = isMultiChoice(q), ansNorm = choiceAnswerNorm(q);
    const pickedLetters = normChoiceLetters(picked), ansLetters = normChoiceLetters(ansNorm);
    const isRevealed = state.studyMode === 'study' || (ps && ps.submitted) || state.openMap[q.id] === true;
    optHtml = `<div class="opts ${isBianxi ? 'is-tf' : ''}">` + q.options.map((opt, idx) => {
      const letter = CHOICE_LETTERS[idx] || String.fromCharCode(65 + idx);
      let cls = 'opt', statusText = '';
      if (isStdChoice && inPaperExam) {
        if (pickedLetters.includes(letter)) { cls += ' is-picked'; statusText = '已选'; }
      } else if (isStdChoice && isMultiNow) {
        if (isRevealed) {
          if (ansLetters.includes(letter)) { cls += ' correct'; statusText = pickedLetters.includes(letter) ? '正确' : '漏选'; }
          else if (pickedLetters.includes(letter)) { cls += ' wrong'; statusText = '误选'; }
        } else if (pickedLetters.includes(letter)) { cls += ' is-picked'; statusText = '已选'; }
      } else if (isStdChoice && (picked || isRevealed)) {
        if (letter === pureAns) { cls += ' correct'; statusText = isBianxi ? '应判此项' : '正确'; }
        else if (letter === picked) { cls += ' wrong'; statusText = '误选'; }
      }
      const cleanOpt = opt.replace(/^[A-H][.、．]\s*/, ''), clickHandler = isStdChoice ? `pickOpt('${q.id}','${letter}')` : `toggleAns('${q.id}')`;
      if (isCodeLine(cleanOpt)) cls += ' is-code-opt';
      return `<button class="${cls}" onclick="${clickHandler}"><span class="opt-badge">${letter}</span><span class="opt-text">${renderInline(cleanOpt)}</span>${statusText ? `<span class="opt-status">${statusText}</span>` : ''}</button>`;
    }).join('') + `</div>`;
  }

  let draftHtml = '';
  if (isBianxi) {
    const draft = (rec.userReasons && rec.userReasons[q.id]) || '';
    const lblHtml = inPaper ? `<span class="paper-reason-lbl">理由：</span>` : '';
    draftHtml = `<div class="reason-box-wrap">${lblHtml}<textarea class="reason-input" rows="1" placeholder="写下判定依据（选填）..." oninput="autoGrowReason(this);saveReasonDraft('${q.id}', this.value)">${escapeHtml(draft)}</textarea></div>`;
   } else if (!inPaper && !isStdChoice) {
    draftHtml=`<div class="reason-box-wrap"><textarea class="reason-input" rows="2" placeholder="写下你的答案或解题过程" oninput="autoGrowReason(this);saveReasonDraft('${q.id}',this.value)">${escapeHtml(rec.userReasons[q.id]||'')}</textarea></div>`;
  } else if (inPaperExam && !isStdChoice) {
    const pDraft = (ps && ps.drafts && ps.drafts[q.id]) || '';
    draftHtml = `<div class="reason-box-wrap"><textarea class="exam-draft-input reason-input" rows="2" placeholder="在这里作答，交卷后可对照解析自评" oninput="autoGrowReason(this);saveExamDraft('${q.id}', this.value)">${escapeHtml(pDraft)}</textarea></div>`;
  }
  const wmNoteHtml = showWrongMeta && wrongMeta.note && wrongMeta.note.trim() ? `<div class="wrong-note-quote"><strong>错因备注：</strong>${escapeHtml(wrongMeta.note.trim())}</div>` : '';
  return { topHtml, optHtml: optHtml + draftHtml + wmNoteHtml, isDone, isManualWrong, isFav, isWrong, isStdChoice, isBianxi, picked, ps, inPaperExam };
}

function buildBianxiCheckHtml(q) {
  const rec = curRec(), isDone = !!rec.done[q.id], isManualWrong = !!(rec.manualWrong && rec.manualWrong[q.id]);
  const draft = (rec.userReasons && rec.userReasons[q.id] || '').trim();
  const draftBlock = draft ? `<div class="reason-draft-quote"><strong>我的理由：</strong>${escapeHtml(draft)}</div>` : '';
  const statusHint = isManualWrong ? '<span style="color:var(--err);font-weight:700;">已记为理由未全</span>'
    : (isDone ? '<span style="color:var(--ok);font-weight:700;">判定与理由均掌握</span>' : '<span>核对理由要点：</span>');
  return `${draftBlock}<div class="reason-check-bar">${statusHint}<div style="display:flex;gap:6px;flex-wrap:wrap;"><button class="pill-btn ${isDone && !isManualWrong ? 'active' : ''}" style="height:28px;padding:0 11px;font-size:12px;" onclick="markBianxiReason('${q.id}', true)">理由也对</button><button class="pill-btn ${isManualWrong ? 'active' : ''}" style="height:28px;padding:0 11px;font-size:12px;color:var(--err);" onclick="markBianxiReason('${q.id}', false)">理由不对，入错题</button></div></div>`;
}

function renderSplitQuestion(q, seqNum, inPaper) {
  const { topHtml, optHtml, isDone, isManualWrong, isFav, isWrong, isStdChoice, isBianxi, picked, ps, inPaperExam } = buildQuestionHeaderAndOptions(q, seqNum, inPaper);
  const footHtml = buildQuestionCardFoot(q, isDone, isManualWrong, isFav, '');
  const hasSubq = Array.isArray(q.subquestions) && q.subquestions.length > 0;
  if (hasSubq) {
    const activeIdx = Math.min(q.subquestions.length - 1, Math.max(0, state.activeSubMap[q.id] || 0));
    const allOpen = q.subquestions.every((_, i) => isSubOpen(q.id, i, inPaper));
    const leftSubs = q.subquestions.map((sq, idx) => {
      const open = isSubOpen(q.id, idx, inPaper);
      return `<div class="subq-card${idx === activeIdx ? ' is-active' : ''}"><div class="subq-header"><div class="subq-title-wrap"><span class="subq-label">${escapeHtml(sq.label || `第(${idx + 1})问`)}</span><span class="subq-stem">${formatRichText(sq.stem)}</span></div><button class="reveal-btn" style="padding:6px 14px;font-size:12.5px;" onclick="focusSubInSplit('${q.id}', ${idx})">${open ? '收起此问' : '右侧看解析'}</button></div></div>`;
    }).join('');
    const rightBlocks = q.subquestions.map((sq, idx) => !isSubOpen(q.id, idx, inPaper) ? '' : `<div class="subq-card ${idx === activeIdx ? 'is-active' : ''}" id="split-sub-${q.id}-${idx}" style="margin-bottom:12px;"><div style="margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;"><span class="subq-label">${escapeHtml(sq.label || `第(${idx + 1})问`)}</span><button class="tool-btn" onclick="toggleSubAns('${q.id}', ${idx})">收起</button></div><div class="ans-banner"><span class="ans-banner-label">本问参考答案</span><span class="ans-banner-val">${formatRichText(sq.answer)}</span></div>${renderAnalysisBlocks(sq.analysis)}</div>`).join('');
    const hasOpenedAny = rightBlocks.trim().length > 0, topNote = (!inPaperExam && q.analysis && q.analysis.trim()) ? `<div style="margin-bottom:12px;">${renderAnalysisBlocks(q.analysis)}</div>` : '';
    const subjBar = buildSubjSelfGradeHtml(q, inPaper, ps, isDone, isManualWrong);
    return `<div class="split-board"${inPaper ? '' : ' data-glass="2"'}><section class="split-pane ${isWrong && !inPaperExam ? 'is-wrong' : (isDone && !inPaperExam ? 'is-done' : '')}">${topHtml}${optHtml}<div class="action-row" style="margin-bottom:12px;"><button class="reveal-btn" onclick="toggleCardAllSubs('${q.id}', ${!allOpen})">${allOpen ? '收起全部小问' : `展开全部 ${q.subquestions.length} 问`}</button></div><div class="subq-list">${leftSubs}</div>${footHtml}</section><section class="split-pane"><div class="split-pane-right-head"><span class="split-pane-title">分问答案与技术解析</span><button class="pill-btn" style="height:28px;padding:0 11px;font-size:12px;" onclick="toggleSplitLayout()">切至单栏</button></div>${hasOpenedAny ? subjBar : ''}${topNote}${hasOpenedAny ? rightBlocks : (inPaperExam ? `<div class="split-empty"><p>闭卷作答中，按小问在左侧作答，交卷后可逐问对照解析。</p></div>` : `<div class="split-empty"><p>左侧可对照题干与示意图思考步骤，点击任一小问或下方按钮在右侧查看推导。</p><button class="reveal-btn" style="margin-top:10px;" onclick="toggleCardAllSubs('${q.id}', true)">展开全部小问解析</button></div>`)}</section></div>`;
  }
  const open = isQuestionOpen(q, inPaper), showRedo = isStdChoice && !!picked && !inPaperExam;
  const selfBar = buildSubjSelfGradeHtml(q, inPaper, ps, isDone, isManualWrong);
  return `<div class="split-board"${inPaper ? '' : ' data-glass="2"'}><section class="split-pane ${isWrong && !inPaperExam ? 'is-wrong' : (isDone && !inPaperExam ? 'is-done' : '')}">${topHtml}${optHtml}<div class="action-row"><button class="reveal-btn" onclick="toggleAns('${q.id}')">${open ? '收起解析' : (isBianxi ? '核对判定与理由' : (inPaperExam ? '查看解析' : '查看解析'))}</button>${showRedo ? `<button class="redo-btn" onclick="redoOne('${q.id}')">重做本题</button>` : ''}</div>${footHtml}</section><section class="split-pane"><div class="split-pane-right-head"><span class="split-pane-title">${isBianxi ? '判定结论与理由解析' : '答案与解析'}</span><button class="pill-btn" style="height:28px;padding:0 11px;font-size:12px;" onclick="toggleSplitLayout()">切至单栏</button></div>${open ? `${isBianxi ? buildBianxiCheckHtml(q) : selfBar}<div class="ans-banner"><span class="ans-banner-label">参考答案</span><span class="ans-banner-val">${formatRichText(q.answer)}</span></div>${renderAnalysisBlocks(q.analysis)}` : `<div class="split-empty"><p>${inPaperExam ? '闭卷作答中，思考完成后可点击交卷统一批改。' : (isBianxi ? '先在左侧选择“正确 / 错误”并简述理由，再在此核对完整说理要点。' : '独立作答阶段。点击左侧选项或下方按钮即可对照解析。')}</p><button class="reveal-btn" style="margin-top:10px;" onclick="toggleAns('${q.id}')">查看答案与解析</button></div>`}</section></div>`;
}

function renderQuestionCard(q, seqNum, inPaper) {
  const { topHtml, optHtml, isDone, isManualWrong, isFav, isWrong, isStdChoice, isBianxi, picked, ps, inPaperExam } = buildQuestionHeaderAndOptions(q, seqNum, inPaper);
  const hasSubq = Array.isArray(q.subquestions) && q.subquestions.length > 0;
  let revealRowHtml = '', expandAreaHtml = '';
  if (hasSubq) {
    const allSubOpen = q.subquestions.every((_, idx) => isSubOpen(q.id, idx, inPaper));
    const subCards = q.subquestions.map((sq, idx) => {
      const open = isSubOpen(q.id, idx, inPaper);
      return `<div class="subq-card"><div class="subq-header"><div class="subq-title-wrap"><span class="subq-label">${escapeHtml(sq.label || `第(${idx + 1})问`)}</span><span class="subq-stem">${formatRichText(sq.stem)}</span></div><button class="reveal-btn" style="padding:5px 14px;font-size:12.5px;flex-shrink:0;" onclick="toggleSubAns('${q.id}', ${idx})">${open ? '收起本问' : '看解析'}</button></div><div class="subq-ans-panel ${open ? 'show' : ''}"><div class="ans-banner"><span class="ans-banner-label">本问参考答案</span><span class="ans-banner-val">${formatRichText(sq.answer)}</span></div>${renderAnalysisBlocks(sq.analysis)}</div></div>`;
    }).join('');
    const topOpen = isQuestionOpen(q, inPaper), hasTopNote = q.analysis && q.analysis.trim().length > 0;
    const anySubOpen = q.subquestions.some((_, idx) => isSubOpen(q.id, idx, inPaper));
    const selfBar = anySubOpen ? buildSubjSelfGradeHtml(q, inPaper, ps, isDone, isManualWrong) : '';
    revealRowHtml = `<button class="reveal-btn" onclick="toggleCardAllSubs('${q.id}', ${!allSubOpen})">${allSubOpen ? '收起全部' : `展开全部 ${q.subquestions.length} 问`}</button>${hasTopNote ? `<button class="redo-btn" onclick="toggleAns('${q.id}')">${topOpen ? '收起背景' : '背景提示'}</button>` : ''}`;
    expandAreaHtml = `${hasTopNote ? `<div class="ans-panel ${topOpen ? 'show' : ''}" style="margin-top:8px;margin-bottom:10px;">${renderAnalysisBlocks(q.analysis)}</div>` : ''}<div class="subq-list">${subCards}</div>${selfBar}`;
  } else {
    const open = isQuestionOpen(q, inPaper), showRedo = isStdChoice && !!picked && !inPaperExam;
    const selfBar = buildSubjSelfGradeHtml(q, inPaper, ps, isDone, isManualWrong);
    revealRowHtml = `<button class="reveal-btn" onclick="toggleAns('${q.id}')">${open ? '收起解析' : (inPaperExam ? '核对解析' : '看解析')}</button>${showRedo ? `<button class="redo-btn" onclick="redoOne('${q.id}')">重做</button>` : ''}`;
    expandAreaHtml = `<div class="ans-panel ${open ? 'show' : ''}">${isBianxi ? buildBianxiCheckHtml(q) : selfBar}<div class="ans-banner"><span class="ans-banner-label">参考答案</span><span class="ans-banner-val">${formatRichText(q.answer)}</span></div>${renderAnalysisBlocks(q.analysis)}</div>`;
  }
  const footHtml = buildQuestionCardFoot(q, isDone, isManualWrong, isFav, revealRowHtml);
  const stateCls = (inPaperExam ? '' : (isWrong ? 'is-wrong' : (isDone ? 'is-done' : ''))) + (inPaper ? ' is-paper-item' : '');
  return `<article class="q-card ${stateCls}" id="card-${q.id}"${inPaper ? '' : ' data-glass="2"'}>${topHtml}${optHtml}${footHtml}${expandAreaHtml}</article>`;
}

/* ================= 交互事件（全部局部增量更新） ================= */
function autoGrowReason(el) { el.style.height = 'auto'; el.style.height = Math.min(180, el.scrollHeight) + 'px'; }
function saveReasonDraft(id, val) {
  const rec = curRec(); if (!rec.userReasons) rec.userReasons = {};
  if (val.trim()) rec.userReasons[id] = val; else delete rec.userReasons[id];
  saveRecords();
}
function markBianxiReason(id, allRight) {
  const rec = curRec(); if (!rec.manualWrong) rec.manualWrong = {};
  if (allRight) { delete rec.manualWrong[id]; rec.done[id] = true; showToast('已确认判定与理由均掌握'); }
  else { rec.manualWrong[id] = true; delete rec.done[id]; showToast('已收进错题本，重点复盘物理理由'); }
  saveRecords(); patchSingleCard(id);
}
function toggleManualWrong(id) {
  const rec = curRec(); if (!rec.manualWrong) rec.manualWrong = {};
  if (rec.manualWrong[id]) { delete rec.manualWrong[id]; showToast('已从错题本移出'); }
  else { rec.manualWrong[id] = true; delete rec.done[id]; showToast('已加入错题本强化'); }
  saveRecords(); patchSingleCard(id);
}
function pickOpt(id, letter) {
  const rec = curRec(), q = curSubject().questions.find(x => x.id === id);
  const inPaper = (state.view === 'papers' || isPaperChapter(state.chapter)) && state.view !== 'wrong';
  const ps = inPaper ? getPaperState(state.chapter) : null;
  if(ps?.submitted){showToast('已交卷，重考后可以重新作答');return}
  const isMultiNow = !!(q && isMultiChoice(q));
  if (ps && ps.mode === 'exam' && !ps.submitted) {
    if (isMultiNow) {
      const set = new Set(normChoiceLetters(rec.userAns[id]).split('').filter(Boolean));
      if (set.has(letter)) set.delete(letter); else set.add(letter);
      const next = [...set].sort().join('');
      if (next) rec.userAns[id] = next; else delete rec.userAns[id];
    } else rec.userAns[id] = letter;
    rec.lastQid = id; rec.lastChapter = state.chapter;
    saveRecords(); patchSingleCard(id);
    return;
  }
  rec.lastQid = id; rec.lastChapter = state.chapter;
  if (isMultiNow) {
    const set = new Set(normChoiceLetters(rec.userAns[id]).split('').filter(Boolean));
    if (set.has(letter)) set.delete(letter); else set.add(letter);
    const next = [...set].sort().join('');
    if (next) rec.userAns[id] = next; else delete rec.userAns[id];
    const revealed = state.studyMode === 'study' || !!(state.openMap && state.openMap[id] === true);
    if (revealed && next && isChoiceRight(q, next)) { delete rec.manualWrong[id]; rec.done[id] = true; } else delete rec.done[id];
    saveRecords(); patchSingleCard(id);
    return;
  }
  rec.userAns[id] = letter; state.openMap[id] = true;
  if (q && isChoiceQuestion(q)) { if (isChoiceRight(q, letter)) { delete rec.manualWrong[id]; rec.done[id] = true; } else delete rec.done[id]; }
  else rec.done[id] = true;
  saveRecords(); patchSingleCard(id);
}
function focusThisQuestion(id) {
  const idx = currentFiltered.findIndex(q => q.id === id);
  if (idx >= 0) state.focusIdx = idx;
  setStudyMode('focus');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function redoOne(id) {
  const rec = curRec();
  delete rec.userAns[id]; delete rec.done[id]; if (rec.manualWrong) delete rec.manualWrong[id]; if (rec.userReasons) delete rec.userReasons[id];
  state.openMap[id] = false; saveRecords(); patchSingleCard(id); showToast('已重置本题，可重新作答');
}
function redoCurrentListNow() {
  if (!currentFiltered.length) return;
  const rec = curRec(), inPaper = state.view === 'papers' && isPaperChapter(state.chapter);
  const ps = inPaper ? getPaperState(state.chapter) : null;
  currentFiltered.forEach(q => {
    delete rec.userAns[q.id]; delete rec.done[q.id]; if (rec.manualWrong) delete rec.manualWrong[q.id];
    if (rec.userReasons) delete rec.userReasons[q.id];
    if (ps) { if (ps.drafts) delete ps.drafts[q.id]; if (ps.selfScores) delete ps.selfScores[q.id]; }
    state.openMap[q.id] = false;
    if (Array.isArray(q.subquestions)) q.subquestions.forEach((_, idx) => { state.subOpenMap[`${q.id}__${idx}`] = false; });
  });
  saveRecords(); renderBank(); showToast('已重置当前列表题目');
}
function confirmRedoCurrentList() {
  if (!currentFiltered.length) return;
  openConfirmModal({
    title: '重做当前列表确认',
    message: `确定要清空当前显示的 ${currentFiltered.length} 道题的作答与掌握记录吗？（手动收藏会保留，可随时重做）`,
    confirmText: '确认重置',
    danger: false,
    onConfirm: redoCurrentListNow
  });
}
function toggleAns(id) {
  const q = curSubject().questions.find(x => x.id === id); if (!q) return;
  const inPaper = (state.view === 'papers' || isPaperChapter(state.chapter)) && state.view !== 'wrong';
  state.openMap[id] = !isQuestionOpen(q, inPaper); patchSingleCard(id);
}
function toggleSubAns(qid, idx) {
  const k = `${qid}__${idx}`, inPaper = (state.view === 'papers' || isPaperChapter(state.chapter)) && state.view !== 'wrong';
  state.subOpenMap[k] = !isSubOpen(qid, idx, inPaper); patchSingleCard(qid);
}
function focusSubInSplit(qid, idx) {
  const inPaper = (state.view === 'papers' || isPaperChapter(state.chapter)) && state.view !== 'wrong';
  state.activeSubMap[qid] = idx; state.subOpenMap[`${qid}__${idx}`] = !isSubOpen(qid, idx, inPaper);
  renderBank();
  const target = document.getElementById(`split-sub-${qid}-${idx}`); if (target) target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function toggleCardAllSubs(qid, open) {
  const q = curSubject().questions.find(x => x.id === qid); if (!q || !Array.isArray(q.subquestions)) return;
  q.subquestions.forEach((_, idx) => { state.subOpenMap[`${qid}__${idx}`] = open; }); patchSingleCard(qid);
}
function toggleGroupAns(typeName, show) {
  currentFiltered.forEach(q => { if (q.type !== typeName) return; state.openMap[q.id] = show; if (Array.isArray(q.subquestions)) q.subquestions.forEach((_, idx) => { state.subOpenMap[`${q.id}__${idx}`] = show; }); });
  renderBank();
}
function toggleAllAns(show) {
  currentFiltered.forEach(q => { state.openMap[q.id] = show; if (Array.isArray(q.subquestions)) q.subquestions.forEach((_, idx) => { state.subOpenMap[`${q.id}__${idx}`] = show; }); });
  renderBank();
}
function toggleCurrentFocusAns() {
  const cur = currentFiltered[state.focusIdx]; if (!cur) return;
  const inPaper = (state.view === 'papers' || isPaperChapter(state.chapter)) && state.view !== 'wrong';
  if (Array.isArray(cur.subquestions) && cur.subquestions.length) { const allOpen = cur.subquestions.every((_, i) => isSubOpen(cur.id, i, inPaper)); toggleCardAllSubs(cur.id, !allOpen); }
  else toggleAns(cur.id);
}
function toggleDone(id) { const rec = curRec(); rec.done[id] = !rec.done[id]; if (rec.done[id] && rec.manualWrong) delete rec.manualWrong[id]; rec.lastQid = id; saveRecords(); patchSingleCard(id); }
function toggleFav(id) { const rec = curRec(); rec.fav[id] = !rec.fav[id]; saveRecords(); patchSingleCard(id); }
function stepFocus(delta) { if (!currentFiltered.length) return; __startAttempt(); state.focusIdx = (state.focusIdx + delta + currentFiltered.length) % currentFiltered.length; renderBank(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
function stepPage(delta) {
  const effSize = getEffectivePageSize(currentFiltered.length);
  const totalPages = Math.max(1, Math.ceil(currentFiltered.length / effSize));
  const next = Math.max(0, Math.min(totalPages - 1, state.page + delta));
  if (next !== state.page) { __startAttempt(); state.page = next; renderBank(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
}
function scrollToPart(anchorId) { const el = document.getElementById(anchorId); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

/* ================= 分组答题卡 ================= */
function openAnswerSheet() {
  if (state.view !== 'bank' && state.view !== 'papers' && state.view !== 'wrong') return;
  closeAllOverlays();
  renderAnswerSheetGrid();
  document.getElementById('answerSheet').classList.add('open');
  document.getElementById('backdrop').classList.add('open');
}
function closeAnswerSheet() { document.getElementById('answerSheet').classList.remove('open'); document.getElementById('backdrop').classList.remove('open'); }
function renderAnswerSheetGrid() {
  const rec = curRec(), inPaper = (state.view === 'papers' || isPaperChapter(state.chapter)) && state.view !== 'wrong';
  const ps = inPaper ? getPaperState(state.chapter) : null;
  const inPaperExam = !!(ps && ps.mode === 'exam' && !ps.submitted);
  let doneCnt = 0, mcqAnswered = 0, mcqRight = 0, favCnt = 0;
  currentFiltered.forEach(q => {
    if (rec.done[q.id]) doneCnt++; if (rec.fav[q.id]) favCnt++;
    if (isChoiceQuestion(q) && rec.userAns[q.id]) { mcqAnswered++; if (isChoiceRight(q, rec.userAns[q.id])) mcqRight++; }
  });
  const groups = groupItemsByType(currentFiltered);
  const html = groups.map(g => {
    const label = inPaper ? getPaperSectionMeta(g.type).title : g.type;
    const cells = g.entries.map(({ q, globalIdx }) => {
      const picked = rec.userAns[q.id], pureAns = choiceAnswerNorm(q), isStd = isChoiceQuestion(q);
      let cls = 'sheet-cell', st = '';
      if (inPaperExam) {
        const hasDraft = (ps.drafts && ps.drafts[q.id] && ps.drafts[q.id].trim()) || (rec.userReasons && rec.userReasons[q.id]);
        if ((isStd && picked) || (!isStd && hasDraft)) st = 'background:var(--accent-soft);border-color:var(--accent);color:var(--accent);';
      } else {
        if (rec.manualWrong && rec.manualWrong[q.id]) cls += ' is-err';
        else if (isStd && picked) cls += (isChoiceRight(q, picked) ? ' is-ok' : (isQuestionWrong(q, rec) ? ' is-err' : ''));
        else if (rec.done[q.id]) cls += ' is-ok';
      }
      if (rec.fav[q.id]) cls += ' is-fav';
      if (state.studyMode === 'focus' && globalIdx === state.focusIdx) cls += ' is-cur';
      return `<button class="${cls}" ${st ? `style="${st}"` : ''} onclick="jumpToIndex(${globalIdx})">${globalIdx + 1}</button>`;
    }).join('');
    return `<div class="sheet-group-lbl"><span>${escapeHtml(label)}</span><span>${g.entries.length} 题</span></div><div class="sheet-grid">${cells}</div>`;
  }).join('');
  document.getElementById('shDone').textContent = inPaperExam ? `${countPaperAnswered(currentFiltered, rec, ps)}/${currentFiltered.length}` : `${doneCnt}/${currentFiltered.length}`;
  document.getElementById('shAcc').textContent = inPaperExam ? '交卷出分' : (mcqAnswered ? `${Math.round(mcqRight / mcqAnswered * 100)}%` : '-');
  document.getElementById('shFav').textContent = favCnt;
  document.getElementById('sheetGridWrap').innerHTML = html || '<span style="color:var(--muted);font-size:13px;">暂无题目</span>';
}
function jumpToIndex(idx) {
  closeAnswerSheet();
  if (state.studyMode === 'focus') { state.focusIdx = idx; renderBank(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  else {
    if (state.view !== 'papers' && !isPaperChapter(state.chapter)) state.page = Math.floor(idx / getEffectivePageSize(currentFiltered.length));
    renderBank();
    const q = currentFiltered[idx];
    if (q) setTimeout(() => { const el = document.getElementById(`card-${q.id}`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 30);
  }
}

/* ================= 关联考点右抽屉 ================= */
function findRelatedKbMatches(q, s) {
 if(q.topic){const ch=s.knowledgeBase.find(c=>c.sections.some(z=>z.k===q.topic));if(ch){const sIdx=ch.sections.findIndex(z=>z.k===q.topic);return [{ch,sec:ch.sections[sIdx],sIdx,score:100}]}}
  const kb = s.knowledgeBase || [];
  if (!kb.length) return [];
  const subText = Array.isArray(q.subquestions) ? q.subquestions.map(sq => `${sq.stem} ${sq.analysis}`).join(' ') : '';
  const qText = `${q.stem || ''} ${q.analysis || ''} ${q.sourceTag || ''} ${subText}`.toLowerCase();
  const isChMatch = ch => !isPaperChapter(q.chapter) && ch.practiceChapter === q.chapter;
  const scored = [];
  kb.forEach(ch => {
    (ch.sections || []).forEach((sec, sIdx) => {
      let score = isChMatch(ch) ? 10 : 0;
      const kw = (sec.practiceKeyword || '').trim().toLowerCase();
      if (kw && qText.includes(kw)) score += 16;
      const kps = Array.isArray(sec.keyPoints) ? sec.keyPoints : [];
      kps.forEach(p => {
        const clean = String(p).replace(/[*`()（）【】]/g, ' ').trim().toLowerCase();
        clean.split(/[\s、，,/]+/).forEach(tok => { if (tok.length >= 2 && qText.includes(tok)) score += 6; });
      });
      const titleClean = `${sec.title || ''} ${sec.examFocus || ''}`.toLowerCase();
      titleClean.split(/[\s、，,：:()（）/]+/).forEach(tok => { if (tok.length >= 2 && qText.includes(tok)) score += 5; });
      if (score > 0) scored.push({ ch, sec, sIdx, score });
    });
  });
  scored.sort((a, b) => b.score - a.score);
  if (!scored.length) {
    const loadedCh = kb.find(c => __kbChapterIsLoaded(c) && c.sections && c.sections.length) || kb[0];
    if (loadedCh && loadedCh.sections && loadedCh.sections.length) {
      return [{ ch: loadedCh, sec: loadedCh.sections[0], sIdx: 0, score: 1 }];
    }
  }
  return scored.slice(0, 3);
}
function openRelatedKb(qid) {
  const s = curSubject(), q = s.questions.find(x => x.id === qid);
  if (!q) return;
  const drawer = document.getElementById('kbQuickDrawer');
  if (!drawer) return;
  closeAppearPopover();
  closeAnswerSheet();
  closePrefsModal();
  if (q.__mq && q.block && __subjectManifest) {
    if (!__questionLoadedById(s.id, qid)) {
      document.getElementById('kbQuickTitle').textContent = `关联考点 · ${q.id}`;
      const bodyLoading = document.getElementById('kbQuickBody');
      if (bodyLoading) bodyLoading.innerHTML = '<p style="color:var(--muted);padding:12px 0;">正在加载题目内容…</p>';
      drawer.classList.add('open');
      loadQuestionBlock(s.id, q.block).then(() => {
        if (state.subjectId === s.id) openRelatedKb(qid);
      }).catch(err => {
        if (bodyLoading) bodyLoading.innerHTML = `<p style="color:var(--muted);padding:12px 0;">题目加载失败：${escapeHtml((err && err.message) || '请检查网络')}</p><button class="pill-btn" onclick="openRelatedKb('${jsAttr(qid)}')">重试</button>`;
      });
      return;
    }
  }
  /* 按章分包后讲义正文未随题库加载：先加载与本题最相关的一章再展示关联考点 */
  if (__subjectManifest && (s.knowledgeBase || []).length) {
    const kbList = s.knowledgeBase;
    let cand = null;
    if (q.topic) cand = kbList.find(ch => (ch.sections || []).some(z => z.k === q.topic)) || null;
    if (!cand && !isPaperChapter(q.chapter)) cand = kbList.find(ch => ch.practiceChapter === q.chapter) || null;
    if (!cand) cand = kbList[0];
    if (cand && !__kbChapterIsLoaded(cand) && !__kbLoads.has(state.subjectId + '::' + cand.id)) {
      document.getElementById('kbQuickTitle').textContent = `关联考点 · ${q.id}`;
      const bodyLoading = document.getElementById('kbQuickBody');
      if (bodyLoading) bodyLoading.innerHTML = '<p style="color:var(--muted);padding:12px 0;">正在加载关联章节讲义…</p>';
      drawer.classList.add('open');
      loadKbChapter(state.subjectId, cand.id).then(() => {
        if (state.subjectId === s.id && state.view !== 'overview') openRelatedKb(qid);
      }).catch(err => {
        if (bodyLoading) bodyLoading.innerHTML = `<p style="color:var(--muted);padding:12px 0;">关联章节加载失败：${escapeHtml((err && err.message) || '请检查网络')}</p><button class="pill-btn" onclick="openRelatedKb('${jsAttr(qid)}')">重试</button>`;
      });
      return;
    }
  }
  const matches = findRelatedKbMatches(q, s);
  document.getElementById('kbQuickTitle').textContent = `关联考点 · ${q.id}`;
  const bodyEl = document.getElementById('kbQuickBody');
  if (!matches.length) {
    bodyEl.innerHTML = '<p style="color:var(--muted);padding:12px 0;">暂未匹配到章节知识点，可前往知识库检索关键词。</p>';
  } else {
    bodyEl.innerHTML = matches.map(({ ch, sec, sIdx }) => {
      const tb0 = (Array.isArray(sec.textbook) && sec.textbook.length) ? sec.textbook[0] : null;
      const bodyMd = tb0 && tb0[1] ? tb0[1] : (sec.content || '');
      const sopMd = tb0 && tb0[2] ? tb0[2] : (sec.sop || '');
      const pits = (tb0 && Array.isArray(tb0[3]) && tb0[3].length) ? tb0[3] : (Array.isArray(sec.pitfalls) ? sec.pitfalls : []);
      const kps = (tb0 && Array.isArray(tb0[4]) && tb0[4].length) ? tb0[4] : (Array.isArray(sec.keyPoints) ? sec.keyPoints : []);
      const diagHtml = sec.diagram ? renderDiagramHtml(sec.diagram) : '';
      const sopHtml = sopMd && String(sopMd).trim()
        ? `<div class="sec-block" style="margin-top:10px;"><div class="sec-title">解题步骤</div><div class="sec-body">${formatRichText(sopMd)}</div></div>` : '';
      const pitHtml = pits.length
        ? `<div class="sec-block is-errata" style="margin-top:10px;"><div class="sec-title">考场易错点</div><ul>${pits.map(p => `<li>${renderInline(p)}</li>`).join('')}</ul></div>` : '';
      const kpHtml = kps.length
        ? `<div class="sec-block" style="margin-top:10px;"><div class="sec-title">本节小结</div><ul>${kps.map(p => `<li>${renderInline(p)}</li>`).join('')}</ul></div>` : '';
      return `
        <div class="kb-quick-card" style="padding-bottom:16px;margin-bottom:16px;border-bottom:1px solid var(--border);">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:8px;">
            <div>
              <div style="font-size:11.5px;font-weight:700;color:var(--accent);">${escapeHtml(ch.num)} ${escapeHtml(ch.title)}</div>
              <h4 style="margin:2px 0 0;font-size:15.5px;color:var(--text);">${sec.scope === 'teacher' ? '<span class="tag tag-teacher" style="margin-right:6px;">核心重点</span>' : ''}${escapeHtml(sec.title)}</h4>
            </div>
            <button class="pill-btn primary" style="height:28px;padding:0 11px;font-size:12px;flex-shrink:0;" onclick="closeKbQuickDrawer();setView('kb',{kbChapterId:'${jsAttr(ch.id)}',anchorSecIdx:${sIdx}})">读这一节</button>
          </div>
          ${sec.summary ? `<div style="font-size:12.5px;color:var(--muted);margin-bottom:8px;">${escapeHtml(sec.summary)}</div>` : ''}
          ${diagHtml}
          <div class="kb-body">${formatRichText(bodyMd)}</div>
          ${sopHtml}${pitHtml}${kpHtml}
        </div>
      `;
    }).join('');
  }
  drawer.classList.add('open');
  if (window.innerWidth < 1024) document.getElementById('backdrop').classList.add('open');
}
function closeKbQuickDrawer() {
  const drawer = document.getElementById('kbQuickDrawer');
  if (drawer) drawer.classList.remove('open');
  document.getElementById('backdrop').classList.remove('open');
}

/* ================= 完整弹窗体系：无遮罩实时外观浮卡 + 筛选/学科/导出/提问/大图/确认 ================= */
let currentModalTab = 'filter';

function toggleAppearPopover(e) {
  if (e) e.stopPropagation();
  const pop = document.getElementById('appearPop');
  const open = !pop.classList.contains('open');
  closeAllOverlays();
  if (open) { buildAppearBody(); pop.classList.add('open'); document.getElementById('appearBtn').classList.add('active');
    // 滑块在容器可见后需要重同步一次，否则首次打开时选中块不显示（绑定发生在隐藏态）
    requestAnimationFrame(() => window.XZSlider?.syncAll());
  }
}
function closeAppearPopover() {
  document.getElementById('appearPop').classList.remove('open');
  document.getElementById('appearBtn').classList.remove('active');
}
function buildAppearBody() {
  const normDen = normalizeDensity(state.density);
  const narrowAllSame = kbWidthLevelsVisible().narrowAllSame;
  const canGlobal = state.view !== 'overview';
  window.XZSlider?.destroyWithin?.(document.getElementById('appearBody'));
  document.getElementById('appearBody').innerHTML = `
    <div class="pref-row pref-theme">
      <span class="pref-lbl">主题</span>
      <div class="seg lg-track" data-glass="1">
        <button class="${state.theme==='paper'?'active':''}" onclick="setPref('theme','paper')">浅灰</button>
        <button class="${state.theme==='sepia'?'active':''}" onclick="setPref('theme','sepia')">暖纸</button>
        <button class="${state.theme==='dark'?'active':''}" onclick="setPref('theme','dark')">深色</button>
      </div>
    </div>
    <div class="pref-row pref-size">
      <span class="pref-lbl">字号</span>
      <div class="seg lg-track" data-glass="1">
        <button class="${state.size==='sm'?'active':''}" onclick="setPref('size','sm')">小</button>
        <button class="${state.size==='md'?'active':''}" onclick="setPref('size','md')">标准</button>
        <button class="${state.size==='lg'?'active':''}" onclick="setPref('size','lg')">偏大</button>
        <button class="${state.size==='xl'?'active':''}" onclick="setPref('size','xl')">超大</button>
      </div>
    </div>
    <div class="pref-row">
      <span class="pref-lbl">密度</span>
      <div class="seg lg-track" data-glass="1">
        <button class="${normDen==='compact'?'active':''}" onclick="setPref('density','compact')">紧凑</button>
        <button class="${normDen==='balanced'?'active':''}" onclick="setPref('density','balanced')">均衡</button>
        <button class="${normDen==='spacious'?'active':''}" onclick="setPref('density','spacious')">宽松</button>
      </div>
    </div>
    <div class="pref-row">
      <span class="pref-lbl">知识库宽度</span>
      <div class="seg lg-track" data-glass="1">
        <button class="${state.kbWidth==='normal'?'active':''}" onclick="setPref('kbWidth','normal')">标准</button>
        <button class="${state.kbWidth==='wide'?'active':''}" onclick="setPref('kbWidth','wide')">加宽</button>
        <button class="${state.kbWidth==='full'?'active':''}" onclick="setPref('kbWidth','full')">铺满</button>
      </div>
      <small class="pref-hint"${narrowAllSame ? '' : ' hidden'}>当前可用宽度较窄，三档视觉一致；偏好将在更宽视窗生效</small>
    </div>
    ${window.innerWidth >= 1060 ? `
    <div class="pref-row">
      <span class="pref-lbl">知识库版式</span>
      <div class="seg lg-track" data-glass="1">
        <button class="${state.kbLayout==='single'?'active':''}" onclick="setPref('kbLayout','single')">单栏精读</button>
        <button class="${state.kbLayout==='dual'?'active':''}" onclick="setPref('kbLayout','dual')">双栏对照</button>
      </div>
    </div>` : ''}
    ${window.innerWidth >= 960 ? `
    <div class="pref-row">
      <span class="pref-lbl">单题布局</span>
      <div class="seg lg-track" data-glass="1">
        <button class="${state.splitLayout==='split'?'active':''}" onclick="setPref('splitLayout','split')">左题右解</button>
        <button class="${state.splitLayout==='single'?'active':''}" onclick="setPref('splitLayout','single')">单栏居中</button>
      </div>
    </div>` : ''}
    <div class="pref-row">
      <span class="pref-lbl">每页题量</span>
      <div class="seg lg-track" data-glass="1">
        <button class="${state.pageSize==='all'?'active':''}" onclick="setPref('pageSize','all')">全部</button>
        <button class="${state.pageSize==='50'?'active':''}" onclick="setPref('pageSize','50')">50</button>
        <button class="${state.pageSize==='100'?'active':''}" onclick="setPref('pageSize','100')">100</button>
        <button class="${state.pageSize==='20'?'active':''}" onclick="setPref('pageSize','20')">20</button>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding-top:6px;border-top:1px solid var(--border);">
      <button class="pill-btn pref-global ${state.globalMode ? 'active' : ''}" ${canGlobal ? '' : 'disabled title="进入知识库或练习后可用"'} style="justify-content:center;height:34px;font-size:12.5px;" onclick="closeAppearPopover();toggleGlobalMode()">${state.globalMode ? '退出全屏' : '沉浸全屏'}</button>
      <button class="pill-btn primary" style="justify-content:center;height:34px;font-size:12.5px;" onclick="closeAppearPopover();openExportModal()">导出试卷</button>
    </div>
  `;
  bind_appear_segs();
}
/* 排版面板的分段与快捷栏同款：轨道 L1 + 唯一蓝色 L3 滑块（slider.js 每容器只绑一次） */
function bind_appear_segs() {
  if (!window.XZSlider) return;
  document.querySelectorAll('#appearBody .seg').forEach(seg => window.XZSlider.bind(seg, 'button', 'button.active', 'is-blue'));
}

/* ================= P0：通用练习结算 ================= */
function canUsePracticeResult() {
  if (state.view === 'bank' || state.view === 'wrong') return true;
  if (state.view !== 'papers' || !isPaperChapter(state.chapter)) return false;
  const ps = getPaperState(state.chapter);
  return !ps.submitted && (ps.mode === 'review' || state.studyMode === 'study');
}
function practiceScopeLabel() {
  if (state.view === 'wrong') return state.chapter === 'all' ? '错题与收藏' : `错题本 · ${state.chapter}`;
  if (state.view === 'papers' && isPaperChapter(state.chapter)) return `整卷核对 · ${formatPaperShort(state.chapter)}`;
  if (state.onlyTopic) { const z = topic(state.onlyTopic); return `知识点 · ${z ? z.name : state.onlyTopic}`; }
  return state.chapter === 'all' ? '全部章节' : state.chapter;
}
function briefStemText(q, len) {
  let t = String(q && q.stem || '');
  t = t.replace(/```[\s\S]*?```/g, ' [代码] ').replace(/\$\$[\s\S]*?\$\$/g, ' [公式] ').replace(/\$[^$\n]*\$/g, ' [公式] ').replace(/`([^`]*)`/g, '$1').replace(/[*#>`]/g, '').replace(/\s+/g, ' ').trim();
  len = len || 78;
  return t.length > len ? t.slice(0, len) + '…' : t;
}
function computePracticeResult() {
  const rec = curRec(), list = currentFiltered.slice();
  const paperPs = (state.view === 'papers' && isPaperChapter(state.chapter)) ? getPaperState(state.chapter) : null;
  const wrongItems = [], unansweredItems = [];
  let mcqTotal = 0, mcqAnswered = 0, mcqCorrect = 0, subjTotal = 0, subjDone = 0, subjWeak = 0, subjDrafted = 0, answered = 0;
  list.forEach(q => {
    if (isChoiceQuestion(q)) {
      mcqTotal++;
      const picked = rec.userAns[q.id] || '', pure = choiceAnswerNorm(q);
      if (picked) {
        answered++; mcqAnswered++;
        if (isChoiceRight(q, picked)) mcqCorrect++;
        else wrongItems.push({ q, kind: 'choice', picked: normChoiceLetters(picked), pure });
      } else unansweredItems.push(q);
    } else {
      subjTotal++;
      const draft = !!(rec.userReasons && String(rec.userReasons[q.id] || '').trim()) || !!(paperPs && paperPs.drafts && String(paperPs.drafts[q.id] || '').trim());
      const done = !!rec.done[q.id], weak = !!(rec.manualWrong && rec.manualWrong[q.id]);
      if (draft || done || weak) answered++;
      if (weak) { subjWeak++; wrongItems.push({ q, kind: 'subjective' }); }
      else if (done) subjDone++;
      else if (draft) subjDrafted++;
      else unansweredItems.push(q);
    }
  });
  const total = list.length, unanswered = total - answered;
  const accuracy = mcqAnswered ? Math.round(mcqCorrect / mcqAnswered * 100) : null;
  const elapsedSec = Math.max(0, Math.round((Date.now() - (state.sessionStartAt || Date.now())) / 1000));
  const data = {
    scopeLabel: practiceScopeLabel(), total, answered, unanswered,
    mcqTotal, mcqAnswered, mcqCorrect, accuracy,
    subjTotal, subjDone, subjWeak, subjDrafted,
    wrongItems, unansweredItems, wrongIds: wrongItems.map(w => w.q.id), elapsedSec
  };
  rec.practiceSessions = Array.isArray(rec.practiceSessions) ? rec.practiceSessions : [];
  rec.practiceSessions.push({ ts: Date.now(), scope: data.scopeLabel, total, answered, accuracy, elapsedSec, wrongCount: wrongItems.length });
  if (rec.practiceSessions.length > 10) rec.practiceSessions = rec.practiceSessions.slice(-10);
  saveRecords();
  return data;
}
function buildPracticeResultHtml(d) {
  const accVal = d.accuracy === null ? '—' : `${d.accuracy}%`;
  const accSub = d.mcqAnswered ? `答对 ${d.mcqCorrect} / 已答 ${d.mcqAnswered} 题（客观题共 ${d.mcqTotal} 题）` : (d.mcqTotal ? `尚未作答客观题（共 ${d.mcqTotal} 题）` : '本范围没有客观选择题');
  const subjVal = d.subjTotal ? `${d.subjDone} / ${d.subjTotal}` : '—';
  const subjSub = d.subjTotal ? `待加强 ${d.subjWeak} · 待核对 ${d.subjDrafted}` : '本范围没有主观题';
  const wrongHtml = d.wrongItems.length
    ? `<div class="result-wrong-list">${d.wrongItems.map((w, i) => {
        const ans = w.kind === 'choice'
          ? `<span class="rwi-ans">你选 ${escapeHtml(w.picked)} · 正确答案 ${escapeHtml(w.pure)}</span>`
          : `<span class="rwi-ans">已标记待加强</span>`;
        return `<div class="result-wrong-item"><div class="rwi-head"><span>${i + 1}.</span><span class="rwi-id">${escapeHtml(w.q.id)}</span><span class="tag tag-muted">${escapeHtml(w.q.type || '')}</span>${ans}</div><div class="rwi-stem">${escapeHtml(briefStemText(w.q))}</div></div>`;
      }).join('')}</div>`
    : `<div class="result-empty">${(d.answered > 0) ? '本次没有记录到错题。' : '还没有作答记录，先完成几道题再结算吧。'}</div>`;
  const unansHtml = d.unanswered > 0
    ? `<div class="result-note">未作答 ${d.unanswered} 题：${d.unansweredItems.slice(0, 8).map(q => escapeHtml(q.id)).join('、')}${d.unanswered > 8 ? ' 等' : ''}</div>` : '';
  return `
    <div class="result-grid">
      <div class="result-card"><div class="rc-lbl">客观题正确率</div><div class="rc-val ${d.accuracy === null ? '' : (d.accuracy >= 80 ? 'accent' : (d.accuracy < 60 ? 'err' : 'warn'))}">${accVal}</div><div class="rc-sub">${accSub}</div></div>
      <div class="result-card"><div class="rc-lbl">已作答</div><div class="rc-val">${d.answered} / ${d.total}</div><div class="rc-sub">未作答 ${d.unanswered} 题</div></div>
      <div class="result-card"><div class="rc-lbl">主观题已掌握</div><div class="rc-val">${subjVal}</div><div class="rc-sub">${subjSub}</div></div>
      <div class="result-card"><div class="rc-lbl">本次用时</div><div class="rc-val">${fmtClock(d.elapsedSec)}</div><div class="rc-sub">分:秒</div></div>
    </div>
    ${d.subjTotal ? '<div class="result-note">主观题按“已标掌握 / 已收录错题 / 已写草稿待核对”统计，不计入客观题正确率。</div>' : ''}
    <div class="pref-row"><span class="pref-lbl">错题清单（${d.wrongItems.length}）</span>${wrongHtml}</div>
    ${unansHtml}
    <div class="result-note">结算结果只保存在本浏览器（保留最近 10 次摘要），不会影响题目原有掌握记录。</div>
    <div class="result-actions">
      <button class="pill-btn primary" ${d.wrongItems.length ? '' : 'disabled'} onclick="startSessionWrongRedo()">只重做错题 (${d.wrongItems.length})</button>
      <button class="pill-btn" onclick="closePracticeResult()">返回列表</button>
    </div>`;
}
let __practiceResultSeq = 0;
function openPracticeResult() {
  if (!canUsePracticeResult()) return;
  if (!currentFiltered.length) { showToast('当前列表暂无题目，无法结算'); return; }
  const sid = state.subjectId;
  const viewSnap = state.view;
  const seq = ++__practiceResultSeq;
  const data = computePracticeResult();
  const showResult = () => {
    window.__practiceWrongIds = data.wrongIds.slice();
    currentModalTab = 'practiceResult';
    openModalBox(`练习结算 · ${data.scopeLabel}`, buildPracticeResultHtml(data));
  };
  const wrongBlocks = __neededBlocksForQuestions(data.wrongItems.map(w => w.q));
  if (wrongBlocks.length && __subjectManifest) {
    showToast('正在加载错题详情…');
    loadQuestionBlocks(sid, wrongBlocks).then(() => {
      if (seq !== __practiceResultSeq || state.subjectId !== sid || state.view !== viewSnap || !canUsePracticeResult()) return;
      data.wrongItems.forEach(w => { w.q = __resolveQuestionObj(curSubject(), w.q); });
      showResult();
    }, () => {
      if (seq !== __practiceResultSeq || state.subjectId !== sid || state.view !== viewSnap || !canUsePracticeResult()) return;
      showResult();
    });
    return;
  }
  showResult();
}
function closePracticeResult() {
  closePrefsModal();
  state.sessionStartAt = Date.now();
}
function startSessionWrongRedo() {
  const ids = Array.isArray(window.__practiceWrongIds) ? window.__practiceWrongIds.slice() : [];
  closePrefsModal();
  if (!ids.length) { showToast('本次练习没有错题'); return; }
  state.sessionIds = ids;
  state.sessionStartAt = Date.now();
  state.page = 0; state.focusIdx = 0; state.openMap = {}; state.subOpenMap = {};
  renderBank();
  showToast(`已筛选本次 ${ids.length} 道错题，可重新作答`);
}
function clearSessionOnlyFilter() {
  state.sessionIds = null;
  resetPracticeClock(false);
  syncFilterInputs(); renderBank();
  if (document.getElementById('prefsModal').classList.contains('open') && currentModalTab === 'filter') buildFilterModalBody();
}

/* ================= P0：错题订正（错因标签 + 备注） ================= */
function openWrongMetaModal(qid) {
  const q = curSubject().questions.find(x => x.id === qid); if (!q) return;
  currentModalTab = 'wrongMeta';
  openModalBox(`错因与备注 · ${q.id}`, buildWrongMetaBody(qid));
}
function buildWrongMetaBody(qid) {
  const q = curSubject().questions.find(x => x.id === qid); if (!q) return '';
  const rec = curRec(), m = (rec.wrongMeta && rec.wrongMeta[qid]) || {};
  const btns = Object.entries(WRONG_CAUSES).map(([k, l]) => `<button class="fchip-opt ${m.cause === k ? 'active' : ''}" onclick="setWrongCause('${jsAttr(qid)}','${k}')">${escapeHtml(l)}</button>`).join('');
  return `
    <div class="pref-row"><span class="pref-lbl">题目</span><div class="wrong-meta-q">${escapeHtml(q.id)} · ${escapeHtml(q.type || '')} · ${escapeHtml(q.chapter || '')}<div class="wrong-meta-stem">${formatRichText(q.stem)}</div></div></div>
    <div class="pref-row"><span class="pref-lbl">错因标签（单选，再点一次取消）</span><div class="fchip-group">${btns}${m.cause ? `<button class="fchip-opt" onclick="setWrongCause('${jsAttr(qid)}','')">清除标签</button>` : ''}</div></div>
    <div class="pref-row"><span class="pref-lbl">个人备注</span><textarea class="wrong-meta-note" placeholder="记下错在哪一步、下次如何避免…" oninput="saveWrongNote('${jsAttr(qid)}',this.value)" onblur="renderBank()">${escapeHtml(m.note || '')}</textarea></div>
    <div style="display:flex;justify-content:flex-end;gap:8px;padding-top:8px;border-top:1px solid var(--border);">
      <button class="pill-btn primary" onclick="closeWrongMetaModal()">完成</button>
    </div>`;
}
function setWrongCause(qid, cause) {
  const rec = curRec(); rec.wrongMeta = rec.wrongMeta || {};
  const curM = Object.assign({}, rec.wrongMeta[qid] || {});
  if (!cause || curM.cause === cause) delete curM.cause; else curM.cause = cause;
  if (curM.cause || (curM.note && curM.note.trim())) rec.wrongMeta[qid] = curM; else delete rec.wrongMeta[qid];
  saveRecords();
  if (currentModalTab === 'wrongMeta') { const mb = document.getElementById('modalBody'); if (mb) mb.innerHTML = buildWrongMetaBody(qid); }
  renderBank();
}
function saveWrongNote(qid, val) {
  const rec = curRec(); rec.wrongMeta = rec.wrongMeta || {};
  const curM = Object.assign({}, rec.wrongMeta[qid] || {});
  if (val && val.trim()) curM.note = val; else delete curM.note;
  if (curM.cause || (curM.note && curM.note.trim())) rec.wrongMeta[qid] = curM; else delete rec.wrongMeta[qid];
  saveRecords();
}
function closeWrongMetaModal() {
  closePrefsModal();
  renderBank();
}

function openModalBox(title, bodyHtml, wide) {
  closeAllOverlays();
  document.getElementById('modalTitle').textContent = title;
  const modal = document.getElementById('prefsModal');
  modal.classList.toggle('is-wide', !!wide);
  document.getElementById('modalBody').innerHTML = bodyHtml;
  modal.classList.add('open');
  // 提问/导出等工具型弹层不灰化全屏（透明点击层仍可点外部关闭）
  document.getElementById('backdrop').classList.add('no-dim', 'open');
}

function openFilterModal() {
  currentModalTab = 'filter';
  closeAllOverlays();
  document.getElementById('prefsModal').classList.remove('is-wide');
  buildFilterModalBody();
  document.getElementById('prefsModal').classList.add('open');
  // 筛选时需要看着题列表调整条件 —— 不加灰色遮罩（透明点击层，点外部仍可关闭）
  document.getElementById('backdrop').classList.add('no-dim', 'open');
}
function setFilterProp(key, val) {
  state[key] = val; resetPracticeClock(true); state.focusIdx = 0; state.page = 0;
  if (key === 'sortMode') deskStorage.setItem('sd_sort', val);
  syncFilterInputs(); renderBank(); buildFilterModalBody();
}
function toggleFilterMulti(key, val) {
  if (val === 'all') { state[key] = []; }
  else {
    const arr = Array.isArray(state[key]) ? state[key].slice() : [];
    const idx = arr.indexOf(val);
    if (idx >= 0) arr.splice(idx, 1); else arr.push(val);
    state[key] = arr;
  }
  resetPracticeClock(true); state.focusIdx = 0; state.page = 0;
  syncFilterInputs(); renderBank();
  if (document.getElementById('prefsModal').classList.contains('open') && currentModalTab === 'filter') buildFilterModalBody();
}
function buildFilterModalBody() {
  const s = curSubject(), types = getSubjectTypes(s);
  const hitCount = getFilteredList(getBaseList()).length;
  const inPaperLocked = (state.view === 'papers' || isPaperChapter(state.chapter)) && state.view !== 'wrong';
  const typeArr = Array.isArray(state.typeFilter) ? state.typeFilter : [];
  const levelArr = Array.isArray(state.levelFilter) ? state.levelFilter : [];
  const freqArr = Array.isArray(state.freqFilter) ? state.freqFilter : [];
  const hasLevelOrFreq = s.questions.some(q => q.level || q.freq);
  document.getElementById('modalTitle').textContent = '筛选与排序';
  document.getElementById('modalBody').innerHTML = `
    <div class="pref-row">
      <span class="pref-lbl">刷题模式</span>
      <div class="seg lg-track" data-glass="1">
        <button class="${state.studyMode==='focus'?'active':''}" onclick="setStudyMode('focus');buildFilterModalBody()">单题</button>
        <button class="${state.studyMode==='quiz'?'active':''}" onclick="setStudyMode('quiz');buildFilterModalBody()">${isPaperChapter(state.chapter)?'整卷':'列表'}</button>
        <button class="${state.studyMode==='study'?'active':''}" onclick="setStudyMode('study');buildFilterModalBody()">精读</button>
      </div>
    </div>
    ${!inPaperLocked ? `
    <div class="pref-row">
      <span class="pref-lbl">排序</span>
      <div class="fchip-group">
        <button class="fchip-opt ${state.sortMode==='default'?'active':''}" onclick="setFilterProp('sortMode','default')">默认顺序</button>
        ${hasLevelOrFreq ? `<button class="fchip-opt ${state.sortMode==='levelAsc'?'active':''}" onclick="setFilterProp('sortMode','levelAsc')">由易到难</button>` : ''}
        <button class="fchip-opt ${state.sortMode==='typeGroup'?'active':''}" onclick="setFilterProp('sortMode','typeGroup')">按题型</button>
        <button class="fchip-opt ${state.sortMode==='todoFirst'?'active':''}" onclick="setFilterProp('sortMode','todoFirst')">未掌握优先</button>
        ${s.questions.some(q => q.freq) ? `<button class="fchip-opt ${state.sortMode==='freqFirst'?'active':''}" onclick="setFilterProp('sortMode','freqFirst')">重点优先</button>` : ''}
      </div>
    </div>
    <div class="pref-row">
      <span class="pref-lbl">每页题量</span>
      <div class="seg lg-track" data-glass="1">
        <button class="${state.pageSize==='all'?'active':''}" onclick="setPref('pageSize','all')">全部</button>
        <button class="${state.pageSize==='50'?'active':''}" onclick="setPref('pageSize','50')">50</button>
        <button class="${state.pageSize==='100'?'active':''}" onclick="setPref('pageSize','100')">100</button>
        <button class="${state.pageSize==='20'?'active':''}" onclick="setPref('pageSize','20')">20</button>
      </div>
    </div>` : ''}
    <div class="pref-row">
      <span class="pref-lbl">题型（可多选）</span>
      <div class="fchip-group">
        <button class="fchip-opt ${!typeArr.length?'active':''}" onclick="toggleFilterMulti('typeFilter','all')">全部</button>
        ${types.map(t => `<button class="fchip-opt ${typeArr.includes(t)?'active':''}" onclick="toggleFilterMulti('typeFilter','${jsAttr(t)}')">${escapeHtml(t)}</button>`).join('')}
      </div>
    </div>
    ${s.questions.some(q => q.level) ? `
    <div class="pref-row">
      <span class="pref-lbl">难度（可多选）</span>
      <div class="fchip-group">
        <button class="fchip-opt ${!levelArr.length?'active':''}" onclick="toggleFilterMulti('levelFilter','all')">全部</button>
        <button class="fchip-opt ${levelArr.includes('Lv.1 基础')?'active':''}" onclick="toggleFilterMulti('levelFilter','Lv.1 基础')">Lv.1 基础</button>
        <button class="fchip-opt ${levelArr.includes('Lv.2 进阶')?'active':''}" onclick="toggleFilterMulti('levelFilter','Lv.2 进阶')">Lv.2 进阶</button>
        <button class="fchip-opt ${levelArr.includes('Lv.3 挑战')?'active':''}" onclick="toggleFilterMulti('levelFilter','Lv.3 挑战')">Lv.3 挑战</button>
      </div>
    </div>` : ''}
    ${s.questions.some(q => q.freq) ? `<div class="pref-row">
      <span class="pref-lbl">考频（可多选）</span>
      <div class="fchip-group">
        <button class="fchip-opt ${!freqArr.length?'active':''}" onclick="toggleFilterMulti('freqFilter','all')">全部</button>
        <button class="fchip-opt ${freqArr.includes('必考')?'active':''}" onclick="toggleFilterMulti('freqFilter','必考')">必考</button>
        <button class="fchip-opt ${freqArr.includes('基础')?'active':''}" onclick="toggleFilterMulti('freqFilter','基础')">基础</button>
        <button class="fchip-opt ${freqArr.includes('拓展')?'active':''}" onclick="toggleFilterMulti('freqFilter','拓展')">拓展</button>
      </div>
    </div>` : ''}
    <div class="pref-row">
      <span class="pref-lbl">状态</span>
      <div class="fchip-group">
        <button class="fchip-opt ${state.statusFilter==='all'?'active':''}" onclick="setFilterProp('statusFilter','all')">全部</button>
        <button class="fchip-opt ${state.statusFilter==='todo'?'active':''}" onclick="setFilterProp('statusFilter','todo')">未掌握</button>
        <button class="fchip-opt ${state.statusFilter==='done'?'active':''}" onclick="setFilterProp('statusFilter','done')">已掌握</button>
      </div>
    </div>
    ${state.view === 'wrong' ? `
    <div class="pref-row">
      <span class="pref-lbl">错题范围</span>
      <div class="fchip-group">
        <button class="fchip-opt ${state.wrongScope==='all'?'active':''}" onclick="setFilterProp('wrongScope','all')">全部</button>
        <button class="fchip-opt ${state.wrongScope==='wrongOnly'?'active':''}" onclick="setFilterProp('wrongScope','wrongOnly')">仅错题</button>
        <button class="fchip-opt ${state.wrongScope==='favOnly'?'active':''}" onclick="setFilterProp('wrongScope','favOnly')">仅收藏</button>
      </div>
    </div>
    <div class="pref-row">
      <span class="pref-lbl">错因筛选</span>
      <div class="fchip-group">
        <button class="fchip-opt ${(!state.wrongCauseFilter||state.wrongCauseFilter==='all')?'active':''}" onclick="setFilterProp('wrongCauseFilter','all')">全部</button>
        ${Object.entries(WRONG_CAUSES).map(([k,l])=>`<button class="fchip-opt ${state.wrongCauseFilter===k?'active':''}" onclick="setFilterProp('wrongCauseFilter','${k}')">${l}</button>`).join('')}
      </div>
    </div>` : ''}
    <div style="display:flex;justify-content:space-between;align-items:center;padding-top:10px;border-top:1px solid var(--border);gap:10px;">
      <span class="result-info" style="font-weight:700;color:var(--text);">命中 ${hitCount} 题</span>
      <div style="display:flex;gap:8px;">
        <button class="pill-btn" onclick="resetFilters()">重置</button>
        <button class="pill-btn primary" onclick="closePrefsModal()">完成</button>
      </div>
    </div>
  `;
}

function openSubjectModal() {
  currentModalTab = 'subject';
  const subjCard = s => {
    const __loaded = Array.isArray(s.questions) && s.questions.length > 0 && !s.__stub;
    const __total = (s.__meta && typeof s.__meta.questions === 'number') ? s.__meta.questions : s.questions.length;
    const rec = getSubjRec(s.id), done = __loaded ? s.questions.filter(q => rec.done[q.id]).length : Object.keys(rec.done || {}).length, active = s.id === state.subjectId ? ' active' : '';
    return `<button class="subj-card${active}" onclick="switchSubject('${s.id}')"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;"><strong style="font-size:15px;color:var(--text);">${escapeHtml(s.name)}</strong><span class="tag tag-id">${done}/${__total} 题</span></div><div style="font-size:12.5px;color:var(--muted);">${escapeHtml(s.edition || '')}</div></button>`;
  };
  const primCards = SUBJECTS.filter(s => isPrimarySubjectId(s.id)).map(subjCard).join('');
  const otherSubs = SUBJECTS.filter(s => !isPrimarySubjectId(s.id));
  const otherCards = otherSubs.map(subjCard).join('');
  openModalBox('学科与进度', `
    <div class="pref-row"><span class="pref-lbl">主要学科</span>${primCards}</div>
    ${otherSubs.length ? `<div class="pref-row"><span class="pref-lbl">更多学科（${otherSubs.length}）</span>${otherCards}</div>` : ''}
    <div class="pref-row">
      <span class="pref-lbl">备份与恢复</span><p class="hint">本浏览器会自动记住上次学习的位置。更换设备、浏览器或网址前，请先导出进度，再到新站点导入。备份包含答题记录、草稿和笔记，界面位置仅保存在本地。</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <button class="pill-btn" style="justify-content:center;" onclick="exportProgress()">导出进度</button>
        <button class="pill-btn" style="justify-content:center;" onclick="document.getElementById('importFileInput').click()">导入恢复</button>
      </div>
    </div>
    <div class="pref-row">
      <span class="pref-lbl">重置已做题目</span>
      <p class="hint">从头再做一遍，保留收藏、讲义笔记、阅读进度和错题备注。</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px">
        <button class="pill-btn" style="justify-content:center" onclick="confirmPracticeReset(false)">仅重置当前学科</button>
        <button class="pill-btn" style="justify-content:center;color:var(--err)" onclick="confirmPracticeReset(true)">重置全部学科</button>
      </div>
    </div>
    <div style="padding-top:8px;border-top:1px solid var(--border);">
      <button class="pill-btn" style="width:100%;justify-content:center;color:var(--err);" onclick="confirmResetSubject()">彻底清空当前学科（含笔记和收藏）</button>
    </div>
  `);
}

function openPromptModal(id) {
  currentModalTab = 'prompt';
  const q = curSubject().questions.find(x => x.id === id);
  const shortStem = q ? q.stem.replace(/\s+/g, ' ').slice(0, 60) : '';
  const templates = [
    { label: '零基础讲透完整步骤', text: `请帮我零基础详细讲一下【${id}】这道题的完整解题思路与每一步依据：${shortStem}` },
    { label: '拆解公式符号与易错陷阱', text: `请重点拆解【${id}】用到的物理/技术公式中每个符号含义、适用条件与考场易错点：${shortStem}` },
    { label: '出 2 道同类变式题巩固', text: `我已经看了【${id}】，请围绕同一高频考点再给我出 2 道期末难度的变式巩固题并附答案解析：${shortStem}` }
  ];
  window.__promptTemplates = templates;
  openModalBox(`复制 AI 提问口令 · ${id}`, `
    <div class="pref-row">
      <span class="pref-lbl">点击下方任一提问方式，即刻复制并发给我追问</span>
      ${templates.map((t, i) => `
        <button class="subj-card" onclick="copyTextDirect(window.__promptTemplates[${i}].text);closePrefsModal()">
          <strong style="font-size:14px;color:var(--accent);display:block;margin-bottom:4px;">${escapeHtml(t.label)}</strong>
          <span style="font-size:12.5px;color:var(--text-sec);line-height:1.5;display:block;">${escapeHtml(t.text)}</span>
        </button>
      `).join('')}
    </div>
  `);
}

function openDiagramModal(key) {
  const d = PHYSICS_DIAGRAMS[key];
  if (!d) return;
  currentModalTab = 'diagram';
  openModalBox('物理光路与装置示意图放大查看', `
    <div style="background:var(--surface-sub);border-radius:14px;padding:18px;border:1px solid var(--border);text-align:center;">
      <div style="width:100%;max-width:680px;margin:0 auto;">${d.svg}</div>
      <div style="font-size:13px;color:var(--text-sec);margin-top:10px;line-height:1.6;">${escapeHtml(d.cap.replace('（点击可放大查看标注）', '').replace('（点击可放大）', ''))}</div>
    </div>
  `, true);
}

let pendingConfirmFn = null;
function openConfirmModal(opts) {
  currentModalTab = 'confirm';
  pendingConfirmFn = opts.onConfirm || null;
  openModalBox(opts.title || '操作确认', `
    <div style="font-size:14.5px;color:var(--text-sec);line-height:1.68;">${escapeHtml(opts.message || '')}</div>
    <div style="display:flex;justify-content:flex-end;gap:10px;padding-top:8px;">
      <button class="pill-btn" onclick="closePrefsModal()">取消</button>
      <button class="pill-btn ${opts.danger ? 'danger' : 'primary'}" onclick="const fn=pendingConfirmFn;pendingConfirmFn=null;closePrefsModal();if(fn)fn();">${escapeHtml(opts.confirmText || '确认')}</button>
    </div>
  `);
}
function confirmPracticeReset(everySubject) {
  const ids = everySubject ? SUBJECTS.map(s=>s.id) : [state.subjectId];
  const scope = everySubject ? '全部 '+ids.length+' 个学科' : curSubject().name;
  openConfirmModal({
    title:'重置已做题目 · '+scope,
    message:scope+' 的作答、掌握标记、错题列表、练习统计及试卷草稿、计时和成绩都会清除。保留收藏、讲义笔记、阅读进度、错因和备注。此操作无法撤销，建议先导出进度。',
    confirmText:everySubject?'确认重置全部学科':'确认重置本学科',
    danger:true,
    onConfirm:()=>resetPracticeRecords(ids,scope)
  });
}
function resetPracticeRecords(ids,scope){
  if(deskStorage.getItem(STORAGE_KEY)!==lastRecordJSON){
    showToast('其他页面已更新进度，请刷新后再重置');
    return;
  }
  const previous=allRecords;
  const next={...previous};
  for(const id of ids){
    if(!previous[id])continue;
    next[id]={...previous[id],done:{},userAns:{},userReasons:{},manualWrong:{},
      paperStates:{},practiceSessions:[],lastQid:'',lastChapter:'all'};
  }
  allRecords=next;
  if(!saveRecords()){
    allRecords=previous;
    showToast('重置未保存，原记录已保留');
    return;
  }
  clearTimeout(searchDebounceTimer);
  state.activeSubMap={};state.openMap={};state.subOpenMap={};
  state.sessionIds=null;state.sessionStartAt=Date.now();
  state.focusIdx=0;state.page=0;state.statusFilter='all';state.wrongCauseFilter='all';
  state.kbSearchKw='';state.searchKw='';state.chapter='all';
  currentFiltered=[];
  closeAllOverlays();
  setView('overview');syncSearchInputs();renderRailSubjBar();updateWrongBadge();
  window.scrollTo({top:0,behavior:'instant'});rememberScreen();
  showToast(scope+' 已重置，可以重新答题了');
}
function confirmResetSubject() {
  openConfirmModal({
    title: '清空当前学科记录',
    message: `确定要永久清空【${curSubject().name}】的全部记录，包括讲义笔记、阅读进度、收藏、错题备注及所有答题与试卷记录吗？此操作不可撤销。`,
    confirmText: '确认清空',
    danger: true,
    onConfirm: resetSubjectProgressNow
  });
}

function openKbOutlineSheet() {
  const ch = curSubject().knowledgeBase.find(c => c.id === state.kbChapterId) || curSubject().knowledgeBase[0];
  if (!ch) return;
  currentModalTab = 'outline';
  openModalBox(`${ch.num} ${ch.title} · 本章大纲`, ch.sections.map((sec, idx) =>
    `<button class="pill-btn" style="width:100%;justify-content:flex-start;padding:10px 14px;height:auto;" onclick="scrollToKbSec('kbsec-${idx}')">${escapeHtml(sec.title)}</button>`
  ).join(''));
}

function openPrefsModal(tab) {
  if (tab === 'filter') { openFilterModal(); return; }
  if (tab === 'subject') { openSubjectModal(); return; }
  toggleAppearPopover();
}
function closePrefsModal() {
  document.getElementById('prefsModal').classList.remove('open');
  document.getElementById('backdrop').classList.remove('open');
}

/* ================= 试卷输出引擎（隔离 PDF 打印 / Word .doc / Markdown .md） ================= */
const exportState = { scope: 'paper', withAns: false };

function getExportOptions() {
  const s = curSubject(), rec = curRec();
  const paperChs = (s.chapters || []).filter(c => isPaperChapter(c));
  const wrongCnt = s.questions.filter(q => isQuestionWrong(q, rec) || !!rec.fav[q.id]).length;
  const curCnt = (state.view === 'bank' || state.view === 'papers' || state.view === 'wrong') && currentFiltered.length ? currentFiltered.length : 0;
  const opts = [];
  paperChs.forEach((pCh, idx) => {
    const cnt = s.questions.filter(q => q.chapter === pCh).length;
    if (cnt) opts.push({ id: `paper:${idx}`, title: formatPaperShort(pCh), desc: `共 ${cnt} 题 · 100 分完整试卷` });
  });
  if (curCnt && !paperChs.some(p => p === state.chapter && curCnt === s.questions.filter(q => q.chapter === p).length)) {
    opts.push({ id: 'current', title: '当前筛选全部题目', desc: `共 ${curCnt} 题` });
  }
  opts.push({ id: 'all', title: `${s.shortName}全部题库`, desc: `共 ${s.questions.length} 题` });
  if (wrongCnt) opts.push({ id: 'wrong', title: '错题本与收藏', desc: `共 ${wrongCnt} 题` });
  return opts;
}

function getExportData(scope) {
  const s = curSubject(), rec = curRec(), paperChs = (s.chapters || []).filter(c => isPaperChapter(c));
  if (scope === 'paper' || String(scope).startsWith('paper:')) {
    const idx = scope === 'paper' ? Math.max(0, paperChs.indexOf(state.chapter)) : (parseInt(String(scope).split(':')[1], 10) || 0);
    const targetCh = paperChs[idx] || paperChs[0];
    if (targetCh) return { title: targetCh, subtitle: `${s.name} · ${formatPaperShort(targetCh)}`, isPaper: true, items: s.questions.filter(q => q.chapter === targetCh) };
  }
  if (scope === 'current' && (state.view === 'bank' || state.view === 'papers' || state.view === 'wrong') && currentFiltered.length) {
    const sub = state.chapter === 'all' ? '全部章节' : state.chapter;
    return { title: `${s.name} — ${sub}`, subtitle: `共 ${currentFiltered.length} 题`, isPaper: isPaperChapter(state.chapter), items: currentFiltered.slice() };
  }
  if (scope === 'wrong') {
    const items = s.questions.filter(q => isQuestionWrong(q, rec) || !!rec.fav[q.id]);
    return { title: `${s.name} — 错题与收藏`, subtitle: `共 ${items.length} 题`, isPaper: false, items };
  }
  return { title: `${s.name} — 完整题库`, subtitle: `${s.edition || ''} · 共 ${s.questions.length} 题`, isPaper: false, items: s.questions.slice() };
}

function openExportModal(preferredScope) {
  const opts = getExportOptions(), paperChs = (curSubject().chapters || []).filter(c => isPaperChapter(c));
  let resolvedPref = preferredScope;
  if (preferredScope === 'paper') {
    const activeIdx = paperChs.indexOf(state.chapter);
    resolvedPref = activeIdx >= 0 ? `paper:${activeIdx}` : (paperChs.length ? 'paper:0' : 'current');
  }
  if (resolvedPref && opts.some(o => o.id === resolvedPref)) exportState.scope = resolvedPref;
  else if (!opts.some(o => o.id === exportState.scope)) exportState.scope = opts[0].id;
  currentModalTab = 'export';
  closeAllOverlays();
  document.getElementById('prefsModal').classList.remove('is-wide');
  buildExportModalBody(opts);
  document.getElementById('prefsModal').classList.add('open');
  document.getElementById('backdrop').classList.add('open');
}

function buildExportModalBody(opts) {
  opts = opts || getExportOptions();
  document.getElementById('modalTitle').textContent = '试卷输出与打印中心';
  const scopeCards = opts.map(o => `<button class="export-card ${exportState.scope === o.id ? 'active' : ''}" onclick="exportState.scope='${o.id}';buildExportModalBody()"><strong>${escapeHtml(o.title)}</strong><span>${escapeHtml(o.desc)}</span></button>`).join('');
  document.getElementById('modalBody').innerHTML = `
    <div class="pref-row"><span class="pref-lbl">1. 选择要输出的题目范围</span><div class="export-opt-grid">${scopeCards}</div></div>
    <div class="pref-row">
      <span class="pref-lbl">2. 选择内容版本</span>
      <div class="seg lg-track" data-glass="1">
        <button class="${!exportState.withAns ? 'active' : ''}" onclick="exportState.withAns=false;buildExportModalBody()">纯题空白卷（自测打印）</button>
        <button class="${exportState.withAns ? 'active' : ''}" onclick="exportState.withAns=true;buildExportModalBody()">完整含答案与解析版</button>
      </div>
    </div>
    <div class="pref-row">
      <span class="pref-lbl">3. 选择输出格式（全部离线秒生成）</span>
      <div style="display:grid;gap:8px;">
        <button class="pill-btn primary" style="justify-content:center;height:40px;" onclick="triggerPrintPaper(exportState.scope, exportState.withAns)">打印 / 浏览器另存为 PDF（推荐）</button>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button class="pill-btn" style="justify-content:center;height:38px;" onclick="downloadWordPaper(exportState.scope, exportState.withAns)">导出 Word 试卷 (.doc)</button>
          <button class="pill-btn" style="justify-content:center;height:38px;" onclick="downloadMarkdownPaper(exportState.scope, exportState.withAns)">导出 Markdown (.md)</button>
        </div>
      </div>
      <div style="font-size:12px;color:var(--muted);line-height:1.5;">提示：“打印 / 另存为 PDF”会先关闭网页浮层与深色主题，输出纯净 A4 试卷版式；Word 与 Markdown 版会直接下载。</div>
    </div>
  `;
}

function resolvePrintSvgColors(html) {
  return html.replace(/var\(--accent-soft\)/g, '#eff6ff').replace(/var\(--accent\)/g, '#1a56db').replace(/var\(--err\)/g, '#c5221f').replace(/var\(--text-sec\)/g, '#334155').replace(/var\(--text\)/g, '#111827').replace(/var\(--muted\)/g, '#64748b').replace(/var\(--surface-hover\)/g, '#f1f5f9').replace(/var\(--surface\)/g, '#ffffff').replace(/var\(--border-strong\)/g, '#94a3b8').replace(/var\(--border\)/g, '#cbd5e1');
}

function buildPrintablePaperHtml(scope, withAns) {
  const data = getExportData(scope), items = data.items || [];
  if (!items.length) return '<p>当前范围暂无可输出题目。</p>';
  const totalPts = items.reduce((acc, q) => acc + (parseInt(q.score || '0', 10) || 0), 0);
  const groups = (scope === 'all' && !data.isPaper)
    ? (() => { const byCh = [], map = new Map(); items.forEach((q, idx) => { const ch = q.chapter || '未分章'; if (!map.has(ch)) { const g = { title: ch, sub: '', entries: [] }; map.set(ch, g); byCh.push(g); } map.get(ch).entries.push({ q, globalIdx: idx }); }); return byCh; })()
    : groupItemsByType(items).map((g, gIdx) => { const m = data.isPaper ? getPaperSectionMeta(g.type, g.entries) : { title: `${SECTION_CN_NUMS[gIdx] || (gIdx + 1)}、${g.type}`, sub: `共 ${g.entries.length} 题` }; return { title: m.title, sub: m.sub, entries: g.entries }; });

  const scoreTable = data.isPaper ? `<table class="pr-score-tbl"><tr><th>题号</th>${groups.map(g => `<th>${escapeHtml(g.title)}</th>`).join('')}<th>总分</th></tr><tr><td>分值</td>${groups.map(g => `<td>${g.entries.reduce((a, e) => a + (parseInt(e.q.score || '0', 10) || 0), 0)} 分</td>`).join('')}<td>${totalPts} 分</td></tr><tr><td>得分</td>${groups.map(() => '<td>&emsp;</td>').join('')}<td>&emsp;</td></tr></table>` : '';
  const headerHtml = `<div class="pr-header"><h1 class="pr-title">${escapeHtml(data.title)}（${withAns ? '教师精讲含解析版' : '纯题空白卷'}）</h1><p class="pr-sub">${escapeHtml(data.subtitle)}${totalPts ? ` · 满分 ${totalPts} 分` : ''}</p><div class="pr-meta-line"><span>专业班级：________________</span><span>姓名：____________</span><span>学号：______________</span></div>${scoreTable}</div>`;

  const renderPrintQuestion = (q, num) => {
    const scoreTag = q.score ? `（${escapeHtml(q.score)}）` : '', srcTag = q.sourceTag ? `<span class="pr-q-id">[${escapeHtml(q.sourceTag)}]</span>` : '';
    const optsHtml = Array.isArray(q.options) && q.options.length ? `<div class="pr-opts ${(q.type === '判断' || q.type === '多选') ? 'is-tf' : ''}">${q.options.map(o => `<div>${(q.type === '判断' || q.type === '多选') ? '□ ' : ''}${renderInline(o)}</div>`).join('')}</div>` : '';
    const hasSubq = Array.isArray(q.subquestions) && q.subquestions.length > 0;
    let blankHtml = '';
    if (!withAns && !hasSubq) {
      if (q.type === '判断') blankHtml = `<div class="pr-blank-space">判断正误并说明理由：</div>`;
      else if (q.type === '简答题' || q.type === '简答' || q.type === '实验题' || q.type === '计算题' || q.type === '简答与大题' || q.type === '大题' || q.type === '写程序题' || q.type === '阅读程序写执行结果' || q.type === '程序填空题' || q.type === '设计题' || q.type === '编程题') blankHtml = `<div class="pr-blank-space ${q.type === '计算题' || q.type === '实验题' || q.type === '写程序题' || q.type === '设计题' || q.type === '编程题' ? 'lg' : ''}">作答区：</div>`;
    }
    const subHtml = hasSubq ? q.subquestions.map((sq, idx) => `<div class="pr-subq"><div><strong>${escapeHtml(sq.label || `第(${idx + 1})问`)}</strong> ${formatRichText(sq.stem)}</div>${withAns ? `<div class="pr-ans-box"><div><strong>参考答案：</strong>${formatRichText(sq.answer)}</div>${sq.analysis ? `<div style="margin-top:4pt;">${renderAnalysisBlocks(sq.analysis)}</div>` : ''}</div>` : `<div class="pr-blank-space">答题留白：</div>`}</div>`).join('') : '';
    const ansHtml = (withAns && !hasSubq) ? `<div class="pr-ans-box"><div><strong>参考答案：</strong>${formatRichText(q.answer)}</div>${q.analysis ? `<div style="margin-top:4pt;">${renderAnalysisBlocks(q.analysis)}</div>` : ''}</div>` : '';
    return `<div class="pr-q"><div class="pr-q-head">${num}. ${scoreTag}${q.type === '判断' ? ' [ &emsp; ] ' : ''}<span class="pr-q-id">${escapeHtml(q.id)}</span>${srcTag}</div><div>${formatRichText(q.stem)}</div>${q.diagram ? renderDiagramHtml(q.diagram, true) : ''}${optsHtml}${blankHtml}${subHtml}${ansHtml}</div>`;
  };
  const bodyHtml = groups.map(g => `<div class="pr-sec-head">${escapeHtml(g.title)}${g.sub ? `<span class="pr-sec-sub">${escapeHtml(g.sub)}</span>` : ''}</div>${g.entries.map(e => renderPrintQuestion(e.q, e.globalIdx + 1)).join('')}`).join('');
  return resolvePrintSvgColors(headerHtml + bodyHtml);
}

function __withExportBlocks(scope, cb) {
  const sid = state.subjectId;
  let items = [];
  try { items = getExportData(scope).items || []; } catch (e) { items = []; }
  const blocks = __neededBlocksForQuestions(items);
  if (!blocks.length) { cb(); return; }
  showToast('正在加载导出题目…');
  loadQuestionBlocks(sid, blocks).then(() => {
    if (state.subjectId !== sid) { showToast('已切换学科，导出已取消'); return; }
    try { cb(); } catch (e) { console.warn('导出失败', e); showToast('导出失败，请重试'); }
  }, err => {
    showToast('导出题目加载失败：' + ((err && err.message) || '请检查网络') + '，可重试');
  });
}
function triggerPrintPaper(scope, withAns) { __withExportBlocks(scope, () => __triggerPrintPaperNow(scope, withAns)); }
function __triggerPrintPaperNow(scope, withAns) {
  closeAllOverlays();
  const root = document.getElementById('printRoot');
  root.innerHTML = buildPrintablePaperHtml(scope, !!withAns);
  void root.offsetHeight;
  const cleanup = () => { root.innerHTML = ''; window.removeEventListener('afterprint', cleanup); };
  window.addEventListener('afterprint', cleanup);
  window.print();
}
function printSheet(withAns) {
  const scope = (state.view === 'papers' || isPaperChapter(state.chapter)) ? 'paper' : ((state.view === 'bank' || state.view === 'wrong') && currentFiltered.length ? 'current' : 'all');
  triggerPrintPaper(scope, withAns);
}
function downloadBlobFile(filename, blob) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = filename; a.style.display = 'none';
  document.body.appendChild(a); a.click();
  setTimeout(() => { if (a.parentNode) a.parentNode.removeChild(a); URL.revokeObjectURL(url); }, 1500);
}
function downloadWordPaper(scope, withAns) { __withExportBlocks(scope, () => __downloadWordPaperNow(scope, withAns)); }
function __downloadWordPaperNow(scope, withAns) {
  const inner = buildPrintablePaperHtml(scope, !!withAns)
    .replace(/<div class="code-box-head">[\s\S]*?<\/div>/g, '')
    .replace(/<button class="code-copy-btn"[\s\S]*?<\/button>/g, '')
    .replace(/<span class="m-vec">([^<]+)<\/span>/g, '<strong>$1&#x20D7;</strong>');
  const data = getExportData(scope);
  const docHtml = `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="zh-CN"><head><meta charset="UTF-8" /><title>${escapeHtml(data.title)}</title><style>body{font-family:"SimSun","Microsoft YaHei",serif;font-size:10.5pt;line-height:1.65;color:#111;}.pr-header{text-align:center;border-bottom:2px solid #111;padding-bottom:8pt;margin-bottom:12pt;}.pr-title{font-size:16pt;font-weight:bold;margin:0 0 4pt;}.pr-sub{font-size:10pt;color:#444;margin:0 0 6pt;}.pr-meta-line{font-size:10pt;margin-bottom:6pt;}.pr-score-tbl,table.data-tbl{width:100%;border-collapse:collapse;margin:6pt 0 10pt;font-size:9.5pt;}.pr-score-tbl th,.pr-score-tbl td,table.data-tbl th,table.data-tbl td{border:1px solid #333;padding:4pt 7pt;text-align:left;}table.data-tbl th{background:#f1f5f9;}.pr-sec-head{font-size:12.5pt;font-weight:bold;background:#eef3fa;padding:5pt 8pt;border-left:4px solid #1a56db;margin:14pt 0 8pt;}.pr-sec-sub{font-size:9.5pt;font-weight:normal;color:#444;margin-left:6pt;}.pr-q{margin-bottom:12pt;padding-bottom:8pt;border-bottom:1px solid #d1d5db;}.pr-q-head{font-weight:bold;margin-bottom:4pt;}.pr-q-id{font-size:9pt;color:#666;margin-left:5pt;}.pr-opts{margin:4pt 0 6pt 14pt;}.pr-blank-space{height:48pt;border:1px dashed #94a3b8;padding:4pt 8pt;margin:6pt 0;color:#666;font-size:9pt;}.pr-blank-space.lg{height:90pt;}.pr-subq{margin:6pt 0 6pt 12pt;padding-left:8pt;border-left:2px solid #94a3b8;}.pr-ans-box{margin-top:6pt;padding:6pt 10pt;background:#f8fafc;border:1px solid #cbd5e1;}.sec-block{background:#ffffff;border:1px solid #e2e8f0;padding:5pt 8pt;margin-top:4pt;}.sec-title{font-weight:bold;color:#1a56db;margin-top:4pt;}.m-frac{display:inline-block;text-align:center;vertical-align:middle;margin:0 2px;font-size:9pt;}.m-num{display:block;border-bottom:1px solid #111;padding:0 3px;}.m-den{display:block;padding:0 3px;}.m-vec{font-weight:bold;}pre{background:#f4f6f8;border:1px solid #cbd5e1;padding:6pt;font-family:Consolas,monospace;font-size:9.5pt;white-space:pre-wrap;}.phys-fig{text-align:center;margin:8pt auto;}.phys-fig-cap{font-size:9pt;color:#555;}</style>` + '<' + '/head>\n<' + 'body>' + inner + '<' + '/body>\n<' + '/html>';
  const scopeTag = (scope === 'paper' || String(scope).startsWith('paper:')) ? formatPaperShort(data.title).replace(/[\\/:*?"<>|· ]+/g, '-') : (scope === 'current' && state.chapter !== 'all' ? state.chapter.replace(/[\\/:*?"<>|]/g, '') : (scope === 'wrong' ? '错题与收藏汇编' : '全学科题库输出'));
  const tag = withAns ? '含解析版' : '纯题空白卷', fname = `${curSubject().shortName}-${scopeTag}-${tag}.doc`;
  downloadBlobFile(fname, new Blob(['\ufeff', docHtml], { type: 'application/msword;charset=utf-8' }));
  showToast(`已导出 Word 文档：${fname}`);
}
function downloadMarkdownPaper(scope, withAns) { __withExportBlocks(scope, () => __downloadMarkdownPaperNow(scope, withAns)); }
function __downloadMarkdownPaperNow(scope, withAns) {
  const data = getExportData(scope), items = data.items || [];
  if (!items.length) { showToast('当前范围暂无可输出题目'); return; }
  const lines = [`# ${data.title}（${withAns ? '含解析版' : '纯题空白卷'}）`, `> ${data.subtitle}\n`];
  const groups = (scope === 'all' && !data.isPaper)
    ? (() => { const byCh = [], map = new Map(); items.forEach((q, idx) => { const ch = q.chapter || '未分章'; if (!map.has(ch)) { const g = { title: ch, sub: '', entries: [] }; map.set(ch, g); byCh.push(g); } map.get(ch).entries.push({ q, globalIdx: idx }); }); return byCh; })()
    : groupItemsByType(items).map((g, gIdx) => { const m = data.isPaper ? getPaperSectionMeta(g.type, g.entries) : { title: `${SECTION_CN_NUMS[gIdx] || (gIdx + 1)}、${g.type}`, sub: `共 ${g.entries.length} 题` }; return { title: m.title, sub: m.sub, entries: g.entries }; });
  groups.forEach(g => {
    lines.push(`\n## ${g.title}${g.sub ? `（${g.sub}）` : ''}\n`);
    g.entries.forEach(({ q, globalIdx }) => {
      const score = q.score ? `（${q.score}）` : '', src = q.sourceTag ? ` [${q.sourceTag}]` : '';
      lines.push(`### ${globalIdx + 1}. \`${q.id}\`${score}${src}\n`, `${q.stem}\n`);
      if (Array.isArray(q.options) && q.options.length) { q.options.forEach(o => lines.push(`- ${o}`)); lines.push(''); }
      if (Array.isArray(q.subquestions) && q.subquestions.length) {
        q.subquestions.forEach((sq, i) => {
          lines.push(`**${sq.label || `第(${i + 1})问`}** ${sq.stem}\n`);
          if (withAns) { lines.push(`> **参考答案**：${sq.answer}\n`); if (sq.analysis) lines.push(`${sq.analysis}\n`); }
        });
      } else if (withAns) { lines.push(`> **参考答案**：${q.answer}\n`); if (q.analysis) lines.push(`${q.analysis}\n`); }
      lines.push('---\n');
    });
  });
  const scopeTag = (scope === 'paper' || String(scope).startsWith('paper:')) ? formatPaperShort(data.title).replace(/[\\/:*?"<>|· ]+/g, '-') : (scope === 'current' && state.chapter !== 'all' ? state.chapter.replace(/[\\/:*?"<>|]/g, '') : (scope === 'wrong' ? '错题与收藏汇编' : '全学科题库输出'));
  const tag = withAns ? '含解析版' : '纯题空白卷', fname = `${curSubject().shortName}-${scopeTag}-${tag}.md`;
  downloadBlobFile(fname, new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' }));
  showToast(`已导出 Markdown 文件：${fname}`);
}

function exportProgress() {
  const fname = `StudyDesk-进度备份-${new Date().toISOString().slice(0, 10)}.json`;
  downloadBlobFile(fname, new Blob([JSON.stringify(allRecords, null, 2)], { type: 'application/json;charset=utf-8' }));
  showToast('已导出学习进度备份 (.json)');
}
function handleImportProgress(ev) {
  const file = ev.target.files && ev.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result || '{}'));
      if (!data||typeof data !== 'object'||!SUBJECTS.some(s=>data[s.id])||Object.values(data).some(x=>!x||typeof x!=='object'||!x.done||!x.userAns||!x.fav)||Array.isArray(data)) throw new Error('invalid');
      if(!confirm('将用备份中的学科记录替换当前对应学科进度，是否继续？'))return;const prev=allRecords; allRecords = {...allRecords,...data}; if(!saveRecords()){allRecords=prev;showToast("导入失败，浏览器未能保存备份");return} closePrefsModal();
      if (state.view === 'overview') renderOverview(); else if (state.view === 'kb') renderKB(); else renderBank();
      renderRailSubjBar(); updateWrongBadge();
      showToast('已成功导入学习进度');
    } catch (_) { showToast('导入失败：文件格式不正确'); }
  };
  reader.readAsText(file); ev.target.value = '';
}

function closeAllOverlays() { closeMobSidebar(); closeAnswerSheet(); closePrefsModal(); closeAppearPopover(); closeKbQuickDrawer(); document.getElementById('backdrop').classList.remove('no-dim'); }
document.addEventListener('click', e => {
  if (!e.target.closest('#appearPop') && !e.target.closest('#appearBtn')) closeAppearPopover();
});

function fallbackCopy(text, msg) {
  const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (_) {} document.body.removeChild(ta);
  showToast(msg || '已复制提问口令，直接粘贴到对话窗口即可');
}
function copyTextDirect(text, msg) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(msg || '已复制提问口令，直接粘贴到对话窗口即可')).catch(() => fallbackCopy(text, msg));
  } else fallbackCopy(text, msg);
}
function copyCodeBlock(btn) {
  const box = btn && (btn.closest ? btn.closest('.code-box') : btn.parentElement);
  const pre = box ? box.querySelector('pre') : null;
  if (!pre) return;
  const txt = pre.textContent || '';
  const done = () => {
    btn.textContent = '已复制';
    setTimeout(() => { if (btn) btn.textContent = '复制代码'; }, 1500);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(done).catch(() => { fallbackCopy(txt, '代码已复制'); done(); });
  } else { fallbackCopy(txt, '代码已复制'); done(); }
}
function copyPrompt(id) {
  const q = curSubject().questions.find(x => x.id === id);
  const shortStem = q ? q.stem.replace(/\s+/g, ' ').slice(0, 50) : '';
  copyTextDirect(`请帮我再详细讲一下【${id}】这道题：${shortStem}`);
}
function resetSubjectProgressNow() {
  allRecords[curSubject().id] = { done: {}, fav: {}, userAns: {}, userReasons: {}, manualWrong: {}, paperStates: {}, wrongMeta: {}, practiceSessions: [], lastQid: '', lastChapter: 'all' };
  state.openMap = {}; state.subOpenMap = {}; saveRecords();
  updateWrongBadge();
  if (state.view === 'overview') renderOverview(); else if (state.view === 'kb') renderKB(); else renderBank();
  showToast('已清空当前学科记录');
}

/* ================= 快捷键与安卓手势 ================= */
document.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
  if (e.key === 'Escape') {
    const kbd = document.getElementById('kbQuickDrawer');
    if (document.getElementById('answerSheet').classList.contains('open') || document.getElementById('prefsModal').classList.contains('open') ||
        document.getElementById('sidebar').classList.contains('mob-open') || document.getElementById('appearPop').classList.contains('open') ||
        (kbd && kbd.classList.contains('open'))) { closeAllOverlays(); return; }
    if (state.globalMode) { toggleGlobalMode(false); return; }
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const kbdDrawer = document.getElementById('kbQuickDrawer');
  const overlayOpen = document.getElementById('prefsModal').classList.contains('open') ||
    document.getElementById('answerSheet').classList.contains('open') ||
    document.getElementById('appearPop').classList.contains('open') ||
    document.getElementById('backdrop').classList.contains('open') ||
    (kbdDrawer && kbdDrawer.classList.contains('open'));
  if (overlayOpen) return;
  const k = e.key.toLowerCase();
  if (k === 'g' && state.view !== 'overview') { e.preventDefault(); toggleGlobalMode(); return; }
  if ((state.view !== 'bank' && state.view !== 'papers' && state.view !== 'wrong') || state.studyMode !== 'focus' || !currentFiltered.length) return;
  const cur = currentFiltered[state.focusIdx]; if (!cur) return;
  const locked = isPaperExamLocked();
  if (e.key === 'ArrowLeft' || k === 'k') { e.preventDefault(); stepFocus(-1); }
  else if (e.key === 'ArrowRight' || k === 'j') { e.preventDefault(); stepFocus(1); }
  else if (e.key === ' ') { if (locked) return; e.preventDefault(); toggleCurrentFocusAns(); }
  else if (k === 'm') { if (locked) return; e.preventDefault(); toggleDone(cur.id); }
  else if (k === 'r') { if (locked) return; e.preventDefault(); redoOne(cur.id); }
  else if (k === 'f') { e.preventDefault(); toggleFav(cur.id); }
  else if (['1','2','3','4','5'].includes(e.key) && isChoiceQuestion(cur)) {
    const letter = ['A','B','C','D','E'][Number(e.key) - 1];
    if (cur.options && cur.options[Number(e.key) - 1]) pickOpt(cur.id, letter);
  }
  else if (['a','b','c','d','e'].includes(k) && isChoiceQuestion(cur)) {
    const idxOpt = 'abcde'.indexOf(k);
    if (cur.options && cur.options[idxOpt]) { e.preventDefault(); pickOpt(cur.id, ['A','B','C','D','E'][idxOpt]); }
  }
});

let touchStartX = 0, touchStartY = 0, touchBlocked = false;
document.addEventListener('touchstart', e => {
  if (e.touches.length !== 1) { touchBlocked = true; return; }
  const tgt = e.target;
  touchBlocked = !!(tgt.closest('.tbl-wrap') || tgt.closest('pre') || tgt.closest('input') || tgt.closest('select') || tgt.closest('textarea'));
  touchStartX = e.touches[0].clientX; touchStartY = e.touches[0].clientY;
}, { passive: true });
document.addEventListener('touchend', e => {
  if (touchBlocked || (state.view !== 'bank' && state.view !== 'papers' && state.view !== 'wrong') || state.studyMode !== 'focus' || !currentFiltered.length) return;
  if (document.getElementById('backdrop').classList.contains('open') || document.getElementById('appearPop').classList.contains('open')) return;
  const dx = e.changedTouches[0].clientX - touchStartX, dy = e.changedTouches[0].clientY - touchStartY;
  if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.6) stepFocus(dx < 0 ? 1 : -1);
}, { passive: true });

window.addEventListener('scroll', () => { document.getElementById('backTop').classList.toggle('show', window.scrollY > 420 && !state.globalMode); });
let __lastWinW = window.innerWidth;
window.addEventListener('resize', () => {
  applyPrefs();
  if (window.innerWidth === __lastWinW) return;
  __lastWinW = window.innerWidth;
  if ((state.view === 'bank' || state.view === 'papers' || state.view === 'wrong') && state.studyMode === 'focus') renderBank();
});

// Restore the last study screen without replaying navigation or resetting filters.
const screenKey='studydesk_screen_v2';
const screenFields='subjectId view chapter kbChapterId lesson onlyTopic studyMode focusIdx page activeSubMap freqFilter levelFilter typeFilter scopeFilter kbScopeFilter statusFilter wrongScope wrongCauseFilter sessionIds searchKw kbSearchKw kbTabMap openMap subOpenMap globalMode _prevModeBeforeGlobal'.split(' ');
const initialDeskState=structuredClone(state);
let screenTimer,screenReady=false;
function rememberScreen(){
 clearTimeout(screenTimer);
 if(!screenReady)return;
 const area=document.querySelector('#kbView.show, #bankView.show, #overviewView.show');
 const details=area?[...area.querySelectorAll('details')].map(x=>x.open):[];
 const steps=area?[...area.querySelectorAll('.walk')].map(x=>Number(x.dataset.i)||0):[];
 const anchor=area&&[...area.querySelectorAll('[id^="card-"],[id^="kbsec-"]')].find(x=>x.getBoundingClientRect().bottom>0);
 const data={ui:Object.fromEntries(screenFields.map(k=>[k,state[k]])),details,steps,concise,
  y:window.scrollY,rail:el('railTree')?.scrollTop||0,width:innerWidth,
  anchor:anchor?.id,offset:anchor?.getBoundingClientRect().top,
  qid:state.studyMode==='focus'?currentFiltered[state.focusIdx]?.id:null};
 deskStorage.setItem(screenKey,JSON.stringify(data));
 const key=routeKey();
 try{
  /* 嵌入宿主时由宿主统一管理浏览器历史（后退键回退宿主页面）；iframe 内 pushState 会往联合会话历史塞条目，把后退键从宿主抢走 */
  if(window.parent===window){
   if(lastRoute!==null && lastRoute!==key) history.pushState({desk:data},'');
   else history.replaceState({desk:data},'');
  }
 }catch(e){console.warn('浏览记录无法保存',e)}
 lastRoute=key;
}
function queueScreen(){
 if(!screenReady||document.hidden)return;
 clearTimeout(screenTimer);screenTimer=setTimeout(rememberScreen,220)
}
function resumeScreen(data=JSON.parse(deskStorage.getItem(screenKey)||'null')){
 const u=data?.ui;
 if(!u||!['overview','kb','bank','papers','wrong'].includes(u.view))return false;
 const s=SUBJECTS.find(x=>x.id===u.subjectId);
 if(!s)return false;
 const metaReady=__hasLoadedSubject(s.id);
 const fullLoaded=!s.__stub&&metaReady;
 const cat=s.__stub?__catalogCache.get(s.id):null;
 /* 总览只依赖目录即可恢复；讲义只要求目录 + 目标章已加载；练习/整卷/错题要求轻量元数据（题块按需加载） */
 if(u.view==='overview'){ if(!metaReady&&!cat)return false; }
 else if(u.view==='kb'){
  const kbList = (s.knowledgeBase || []).length ? s.knowledgeBase : ((cat && cat.knowledgeBase) || []);
  if(kbList.length){
   const lesson=u.lesson;
   let c = lesson ? kbList.find(ch=>(ch.sections||[]).some(z=>z.k===lesson)) : null;
   if(!c) c = kbList.find(ch=>ch.id===u.kbChapterId) || kbList[0];
   const actualCh = c ? __kbChapterById(s, c.id) : null;
   if(!actualCh || !__kbChapterIsLoaded(actualCh)) return false;
  }
 } else if(!metaReady)return false;
 if(!['study','focus','quiz'].includes(u.studyMode))return false;
 const chapterList=(metaReady&&Array.isArray(s.chapters)&&s.chapters.length)?s.chapters:((cat&&cat.chapters)||[]);
 if(u.chapter!=='all'&&!chapterList.includes(u.chapter))return false;
 if(u.view==='papers'&&!isPaperChapter(u.chapter))return false;
 if(![u.page,u.focusIdx].every(n=>Number.isInteger(n)&&n>=0))return false;
 state.lesson='';state.onlyTopic='';delete state._prevModeBeforeGlobal;
 for(const k of screenFields)if(Object.hasOwn(u,k))state[k]=structuredClone(u[k]);
 concise=!!data.concise;
 initSubjectDefaults();
 if(state.view==='kb'){
  const kbList=s.knowledgeBase||[];
  if(kbList.length){
   const byLesson=state.lesson?kbList.find(c=>(c.sections||[]).some(z=>z.k===state.lesson)):null;
   if(byLesson)state.kbChapterId=byLesson.id;
   else if(!kbList.some(c=>c.id===state.kbChapterId))state.kbChapterId=kbList[0].id;
  }
 }
 if(state.lesson && !topic(state.lesson)) state.lesson='';
 if(state.onlyTopic && !topic(state.onlyTopic)) state.onlyTopic='';
 if(state.view==='papers'&&isPaperExamLocked()&&state.studyMode==='study')state.studyMode='quiz';
 if(data.qid&&['bank','wrong','papers'].includes(state.view)&&state.studyMode==='focus'){
  const i=getFilteredList(getBaseList()).findIndex(q=>q.id===data.qid);
  if(i>=0)state.focusIdx=i;
 }
 setView(state.view,{restore:true,chapter:state.chapter,kbChapterId:state.kbChapterId});
 syncSearchInputs();
 const area=document.querySelector('#kbView.show, #bankView.show, #overviewView.show');
 area?.querySelectorAll('details').forEach((x,i)=>{if(typeof data.details?.[i]==='boolean')x.open=data.details[i]});
 area?.querySelectorAll('.walk').forEach((x,i)=>{if(data.steps?.[i]>0)readStep(x.querySelector('button'),data.steps[i])});
 function position(){
  const a=data.anchor&&el(data.anchor);
  let y=data.y;
  if(a&&innerWidth!==data.width)y=scrollY+a.getBoundingClientRect().top-data.offset;
  window.scrollTo({top:Number(y)||0,behavior:'instant'});
  if(el('railTree'))el('railTree').scrollTop=data.rail||0
 }
 position();
 requestAnimationFrame(()=>{if(state.view===u.view&&state.subjectId===u.subjectId&&state.lesson===u.lesson)position()});
 return true
}
let lastRoute=null,routePending=false;
function routeKey(){
 const s=state;
 return JSON.stringify([s.subjectId,s.view,...(s.view==='overview'?[]:s.view==='kb'?[s.kbChapterId,s.lesson||'',!!s.kbSearchKw]:[s.chapter,s.onlyTopic||'',s.studyMode,s.page,s.focusIdx,!!s.searchKw])]);
}
function afterNavigation(){
 if(!screenReady||routePending)return;
 routePending=true;
 queueMicrotask(()=>{routePending=false;if(screenReady&&routeKey()!==lastRoute)rememberScreen()});
}
history.scrollRestoration='manual';
/* ===== T3：按学科加载 —— 内联启动清单 + 单科内容脚本；启动只取当前科，其余学科零请求 =====
   失败路径约定：
   - 正常路径读取 index.html 内联 <script id="sd-boot-manifest" type="application/json">，不等待 fetch('data/subjects/index.json')；
     没有内联块时回退网络读取 index.json（旧入口），所有请求带超时 / HTTP / JSON 校验。
   - 清单不可用时只尝试一次旧 data/subjects.js 全科兼容包；数据校验后原位填充同一个 SUBJECTS 并重指 window.SD_SUBJECTS。
   - 当前科加载失败不再顺序尝试其他学科：保留原进度与恢复指针，显示错误/选择页（重试当前科 / 切换学科 / 手动下载兼容包），
     并通知宿主 sd-fatal；此时不发 sd-ready。用户重试或切换成功后才进入 ready。
   - 就绪后切换学科失败保留当前科，仅 toast 提示，不重新发 sd-fatal。 */
let __subjectManifest = null;
let __manifestSource = ''; // 'inline' | 'network' | ''
let __manifestRefreshTried = false; // 旧标签页跨版本：脚本 404 时最多刷新清单一次
const __subjectLoads = new Map();
let __subjSwitchSeq = 0;
let __bootBusy = false;
let __bootPhase = 'idle';
let __bootTargetId = '';
let __bootError = null; // { message, subjectId, kind: 'manifest' | 'legacy' | 'subject' | 'catalog' }
const __MANIFEST_TIMEOUT_MS = 8000;
const __SUBJECT_TIMEOUT_MS = 15000;
const __LEGACY_TIMEOUT_MS = 40000;
const __KB_TIMEOUT_MS = 12000;
const __SEARCH_TIMEOUT_MS = 12000;

function __errMsg(e) { return (e && e.message) || String(e || '未知错误'); }
function __postHost(msg) {
  try {
    if (window.parent && window.parent !== window) window.parent.postMessage(Object.assign({ source: 'studydesk' }, msg), window.location.origin);
  } catch (e) {}
}
function __sdProgress(phase, label) { __postHost({ type: 'sd-progress', phase: phase, label: label }); }
function __sdFatal(message) { __postHost({ type: 'sd-fatal', message: String(message || '加载失败') }); }
function __hasLoadedSubject(id) {
  const s = SUBJECTS.find(x => x.id === id);
  if (!s) return false;
  if (!s.__stub) return !!(Array.isArray(s.questions) && Array.isArray(s.chapters) && Array.isArray(s.knowledgeBase));
  return !!(__subjectManifest && s.__metaReady && Array.isArray(s.questions) && Array.isArray(s.chapters));
}
function __fetchWithTimeout(url, opts, ms) {
  const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  const o = Object.assign({}, opts || {});
  if (ctrl) o.signal = ctrl.signal;
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => { try { if (ctrl) ctrl.abort(); } catch (e) {} reject(new Error('请求超时')); }, ms);
  });
  let req;
  try { req = Promise.resolve(fetch(url, o)); } catch (e) { req = Promise.reject(e); }
  return Promise.race([req, timeout]).finally(() => { clearTimeout(timer); });
}
async function __readJsonResponse(resp, label) {
  if (!resp || !resp.ok) throw new Error(label + ' HTTP ' + ((resp && resp.status) || 'ERR'));
  let ct = '';
  try { ct = (resp.headers && typeof resp.headers.get === 'function' && resp.headers.get('content-type')) || ''; } catch (e) {}
  if (/text\/html|application\/xhtml/i.test(ct)) throw new Error(label + ' 返回了 HTML 页面而非 JSON');
  if (typeof resp.text === 'function') {
    const text = await resp.text();
    if (/^\s*</.test(text)) throw new Error(label + ' 返回了 HTML 页面而非 JSON');
    try { return JSON.parse(text); } catch (e) { throw new Error(label + ' 不是有效的 JSON'); }
  }
  try { return await resp.json(); } catch (e) { throw new Error(label + ' 不是有效的 JSON'); }
}
function __isCancelError(e) { return !!(e && (e.name === 'AbortError' || e.code === 'SD_CANCEL' || e.cancelled)); }
function __timeoutError() { const e = new Error('请求超时'); e.name = 'TimeoutError'; e.code = 'SD_TIMEOUT'; return e; }
/* 单次超时同时覆盖 fetch 响应头与正文读取；超时即 abort 底层请求 */
function __fetchJsonWithTimeout(url, opts, ms, label) {
  const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  const o = Object.assign({}, opts || {});
  if (ctrl) o.signal = ctrl.signal;
  let timer = null;
  let timedOut = false;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      try { if (ctrl) ctrl.abort(); } catch (e) {}
      const err = __timeoutError();
      if (err.name === 'AbortError') err.name = 'TimeoutError';
      reject(err);
    }, ms);
  });
  const work = (async () => {
    try {
      const resp = await fetch(url, o);
      if (timedOut) throw __timeoutError();
      return await __readJsonResponse(resp, label || '数据');
    } catch (e) {
      if (timedOut) throw __timeoutError();
      throw e;
    }
  })();
  return Promise.race([work, timeout]).finally(() => { clearTimeout(timer); });
}
function __validateSubjectManifest(m) {
  if (!m || typeof m !== 'object' || !Array.isArray(m.subjects) || !m.subjects.length) return null;
  if (typeof m.version !== 'string' || !m.version) return null;
  if (m.schema !== undefined && m.schema !== 2) return null;
  const out = [];
  const seen = new Set();
  for (const raw of m.subjects) {
    if (!raw || typeof raw.id !== 'string' || !raw.id || seen.has(raw.id)) return null;
    if (typeof raw.path !== 'string' || !/^data\/subjects\/[A-Za-z0-9_.-]+\.js$/.test(raw.path)) return null;
    seen.add(raw.id);
    out.push(raw);
  }
  return { schema: 2, version: m.version, count: out.length, subjects: out };
}
function __readInlineManifest() {
  try {
    if (window.__SD_BOOT_MANIFEST__) {
      const m0 = __validateSubjectManifest(window.__SD_BOOT_MANIFEST__);
      if (m0) return m0;
    }
    const node = document.getElementById('sd-boot-manifest');
    if (!node) return null;
    const text = node.textContent || '';
    if (!text.trim()) return null;
    const m = __validateSubjectManifest(JSON.parse(text));
    if (!m) return null;
    try { window.__SD_BOOT_MANIFEST__ = m; } catch (e) {}
    return m;
  } catch (e) { return null; }
}
async function __fetchManifestFromNetwork() {
  __sdProgress('manifest', '正在加载学科目录…');
  const data = await __fetchJsonWithTimeout('data/subjects/index.json', { cache: 'no-cache' }, __MANIFEST_TIMEOUT_MS, '学科清单');
  const m = __validateSubjectManifest(data);
  if (!m) throw new Error('学科清单格式无效');
  return m;
}
function __fillSubjectStubs(manifest) {
  /* 保留已完整加载（兼容包）的学科与占位学科已加载的 KB 章/题块元数据；占位学科与顺序按最新清单重建，并确保 window.SD_SUBJECTS 与局部 SUBJECTS 是同一数组 */
  const oldById = new Map(SUBJECTS.filter(s => s && s.id).map(s => [s.id, s]));
  SUBJECTS.length = 0;
  manifest.subjects.forEach(meta => {
    const old = oldById.get(meta.id);
    if (old && !old.__stub && Array.isArray(old.questions)) { SUBJECTS.push(old); return; }
    if (old && old.__stub) {
      old.name = meta.name; old.shortName = meta.shortName || meta.name;
      old.edition = meta.edition || ''; old.subtitle = meta.subtitle || '';
      old.__meta = meta;
      if (!Array.isArray(old.knowledgeBase)) old.knowledgeBase = [];
      if (!Array.isArray(old.questions)) old.questions = [];
      if (!Array.isArray(old.chapters)) old.chapters = [];
      SUBJECTS.push(old);
      return;
    }
    SUBJECTS.push({
      id: meta.id, name: meta.name, shortName: meta.shortName || meta.name,
      edition: meta.edition || '', subtitle: meta.subtitle || '',
      chapters: [], questions: [], knowledgeBase: [],
      __stub: true, __meta: meta
    });
  });
  try { window.SD_SUBJECTS = SUBJECTS; } catch (e) {}
}
/* 旧 data/subjects.js 会整份重新赋值 window.SD_SUBJECTS：校验后原位填充同一个局部数组，禁止出现“全局 15 科、局部 0 科” */
function __adoptLegacySubjects(list) {
  if (!Array.isArray(list) || !list.length) throw new Error('兼容全科包未提供学科数据');
  const out = [];
  const seen = new Set();
  for (const s of list) {
    if (!s || typeof s.id !== 'string' || !s.id || seen.has(s.id)) continue;
    if (!Array.isArray(s.questions)) continue;
    seen.add(s.id);
    if (!Array.isArray(s.chapters)) s.chapters = [];
    if (!Array.isArray(s.knowledgeBase)) s.knowledgeBase = [];
    out.push(s);
  }
  if (!out.length) throw new Error('兼容全科包数据校验失败');
  SUBJECTS.length = 0;
  out.forEach(s => SUBJECTS.push(s));
  try { window.SD_SUBJECTS = SUBJECTS; } catch (e) {}
  __subjectLoads.clear();
  return SUBJECTS;
}
function __loadScriptWithTimeout(src, opts) {
  const ms = (opts && opts.timeout) || __SUBJECT_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    let done = false;
    let timer = null;
    const finish = (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { sc.onload = null; sc.onerror = null; } catch (e) {}
      if (err) {
        try { if (sc.parentNode) sc.parentNode.removeChild(sc); else if (sc.remove) sc.remove(); } catch (e) {}
        reject(err);
      } else resolve();
    };
    sc.src = src;
    sc.async = true;
    if (opts && opts.dataset) { try { for (const k in opts.dataset) sc.dataset[k] = opts.dataset[k]; } catch (e) {} }
    sc.onload = () => finish();
    sc.onerror = () => finish(new Error('脚本加载失败: ' + src));
    timer = setTimeout(() => finish(new Error('脚本加载超时: ' + src)), ms);
    try { document.head.appendChild(sc); } catch (e) { finish(new Error('脚本无法插入: ' + src)); }
  });
}
async function __loadLegacyFullPack() {
  await __loadScriptWithTimeout('data/subjects.js', { timeout: __LEGACY_TIMEOUT_MS, dataset: { sdLegacy: '1' } });
  return __adoptLegacySubjects(window.SD_SUBJECTS);
}
function pickBootSubjectId() {
  const list = (__subjectManifest && __subjectManifest.subjects) || SUBJECTS;
  const has = id => !!id && list.some(m => m.id === id);
  try {
    const raw = deskStorage.getItem(screenKey);
    const saved = raw ? JSON.parse(raw) : null;
    const savedId = saved && saved.ui && saved.ui.subjectId;
    if (has(savedId)) return savedId;
  } catch (e) {}
  const last = deskStorage.getItem('sd_subject');
  if (has(last)) return last;
  if (has('phys_c2')) return 'phys_c2';
  return list[0] ? list[0].id : '';
}
async function __refreshManifestFromNetwork() {
  try {
    const data = await __fetchJsonWithTimeout('data/subjects/index.json', { cache: 'no-store' }, __MANIFEST_TIMEOUT_MS, '学科清单');
    return __validateSubjectManifest(data);
  } catch (e) { return null; }
}
function __readSavedScreenUi(target) {
  try {
    const raw = deskStorage.getItem(screenKey);
    const saved = raw ? JSON.parse(raw) : null;
    const u = saved && saved.ui;
    if (!u || typeof u !== 'object') return null;
    if (!['overview', 'kb', 'bank', 'papers', 'wrong'].includes(u.view)) return null;
    if (u.subjectId !== target) return null;
    return u;
  } catch (e) { return null; }
}
function __savedScreenViewFor(target) {
  const u = __readSavedScreenUi(target);
  return u ? u.view : '';
}
function __pickSavedKbChapter(cat, ui) {
  const kb = (cat && cat.knowledgeBase) || [];
  let chId = ui && ui.kbChapterId;
  if (ui && ui.lesson) {
    const byLesson = kb.find(c => (c.sections || []).some(z => z.k === ui.lesson));
    if (byLesson) chId = byLesson.id;
  }
  if (!chId || !kb.some(c => c.id === chId)) chId = kb[0] ? kb[0].id : '';
  return chId || '';
}
async function __refreshManifestForStaleFile() {
  /* 旧标签页跨版本：内联清单里的旧文件 404/失败时，每页面至多主动拉一次最新清单（no-store），调用方重试目标一次 */
  if (__manifestSource !== 'inline' || __manifestRefreshTried || !__subjectManifest) return false;
  __manifestRefreshTried = true;
  const seq0 = __subjSwitchSeq;
  const newer = await __refreshManifestFromNetwork();
  if (seq0 !== __subjSwitchSeq) return false;
  if (newer && newer.version !== __subjectManifest.version) {
    __subjectManifest = newer;
    __manifestSource = 'network';
    try { window.__SD_BOOT_MANIFEST__ = newer; } catch (e) {}
    __fillSubjectStubs(newer);
    return true;
  }
  return false;
}
function __kbPathInfo(sid, chId) {
  const meta = __subjectManifest && __subjectManifest.subjects.find(m => m.id === sid);
  const minfo = meta && meta.kb && meta.kb[chId];
  if (minfo && typeof minfo.path === 'string' && /^data\/kb\/[A-Za-z0-9_.-]+\.json$/.test(minfo.path)) return minfo;
  const s = SUBJECTS.find(x => x.id === sid);
  const ch = __kbChapterById(s, chId);
  if (ch && typeof ch.path === 'string' && /^data\/kb\/[A-Za-z0-9_.-]+\.json$/.test(ch.path)) return { path: ch.path, hash: ch.hash, bytes: ch.bytes };
  const cat = __catalogCache.get(sid);
  const cch = cat && (cat.knowledgeBase || []).find(c => c.id === chId);
  if (cch && typeof cch.path === 'string' && /^data\/kb\/[A-Za-z0-9_.-]+\.json$/.test(cch.path)) return { path: cch.path, hash: cch.hash, bytes: cch.bytes };
  return null;
}
function __kbApplyLoadedChapter(sid, chId, chapter) {
  const s = SUBJECTS.find(x => x.id === sid);
  if (!s) return null;
  if (!Array.isArray(s.knowledgeBase)) s.knowledgeBase = [];
  if (!s.knowledgeBase.length) {
    const cat = __catalogCache.get(sid);
    if (cat && cat.knowledgeBase && cat.knowledgeBase.length) s.knowledgeBase = cat.knowledgeBase.map(__kbOutlineFromCatalogChapter);
  }
  const idx = s.knowledgeBase.findIndex(c => c.id === chId);
  if (idx >= 0) s.knowledgeBase[idx] = chapter; else s.knowledgeBase.push(chapter);
  return chapter;
}
/* 两步加载：① 按最终哈希 URL 获取并解析/校验（按 URL 缓存与去重，不动当前状态）；② 经调用方确认后应用到学科 */
function __kbFetchChapterData(sid, chId, path) {
  const cacheKey = path || '';
  if (cacheKey && __kbParsedCache.has(cacheKey)) return Promise.resolve(__kbParsedCache.get(cacheKey));
  if (cacheKey && __kbFetchLoads.has(cacheKey)) return __kbFetchLoads.get(cacheKey);
  const pr = (async () => {
    const data = await __fetchJsonWithTimeout(path, { cache: 'force-cache' }, __KB_TIMEOUT_MS, '章节讲义');
    if (!data || typeof data !== 'object' || data.id !== chId || !Array.isArray(data.sections)) throw new Error('章节讲义数据校验失败: ' + chId);
    try { delete data.path; } catch (e) {}
    if (cacheKey) __kbParsedCache.set(cacheKey, data);
    return data;
  })();
  if (cacheKey) __kbFetchLoads.set(cacheKey, pr);
  return pr.finally(() => { if (cacheKey && __kbFetchLoads.get(cacheKey) === pr) __kbFetchLoads.delete(cacheKey); });
}
function loadKbChapter(sid, chId, preset) {
  const s0 = SUBJECTS.find(x => x.id === sid);
  if (!s0) return Promise.reject(new Error('未知学科 ' + sid));
  const cur = __kbChapterById(s0, chId);
  if (cur && __kbChapterIsLoaded(cur)) return Promise.resolve(cur);
  const key = sid + '::' + chId;
  if (__kbLoads.has(key)) return __kbLoads.get(key);
  const pr = (async () => {
    let refreshed = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      const info = __kbPathInfo(sid, chId);
      if (!info || !info.path) throw new Error('缺少章节路径: ' + chId);
      try {
        const data = (preset && preset.path === info.path && attempt === 0)
          ? await preset.promise
          : await __kbFetchChapterData(sid, chId, info.path);
        const s = SUBJECTS.find(x => x.id === sid);
        if (!s) throw new Error('学科已切换');
        __attemptMark('targetData');
        return __kbApplyLoadedChapter(sid, chId, data);
      } catch (e) {
        if (__isCancelError(e)) throw e;
        if (!refreshed && await __refreshManifestForStaleFile()) { refreshed = true; continue; }
        throw e;
      }
    }
    throw new Error('章节讲义加载失败: ' + chId);
  })();
  __kbLoads.set(key, pr);
  return pr.finally(() => { __kbLoads.delete(key); });
}
function __searchPathOf(id, kind) {
  kind = kind === 'q' ? 'q' : 'kb';
  const re = /^data\/search\/[A-Za-z0-9_.-]+\.json$/;
  const meta = __subjectManifest && __subjectManifest.subjects.find(m => m.id === id);
  if (meta) {
    const p = kind === 'kb' ? meta.searchKb : meta.searchQ;
    if (typeof p === 'string' && re.test(p)) return p;
    if (typeof meta.search === 'string' && re.test(meta.search)) return meta.search; // 旧清单单包兼容
  }
  const cat = __catalogCache.get(id);
  if (cat && cat.search) {
    const sp = cat.search[kind] && cat.search[kind].path;
    if (typeof sp === 'string' && re.test(sp)) return sp;
    if (typeof cat.search.path === 'string' && re.test(cat.search.path)) return cat.search.path; // 旧目录单包兼容
  }
  return '';
}
function __searchMetaHash(id, kind) {
  kind = kind === 'q' ? 'q' : 'kb';
  const meta = __subjectManifest && __subjectManifest.subjects.find(m => m.id === id);
  if (meta) {
    const h = kind === 'kb' ? (meta.searchKbHash || meta.searchKb) : (meta.searchQHash || meta.searchQ);
    if (h) return h;
    if (meta.searchHash || meta.search) return meta.searchHash || meta.search;
  }
  const cat = __catalogCache.get(id);
  if (cat && cat.search) {
    const sp = cat.search[kind];
    if (sp && (sp.hash || sp.path)) return sp.hash || sp.path;
    return cat.search.hash || cat.search.path || '';
  }
  return '';
}
function __buildLocalSearchIndex(s) {
  if (!s) return null;
  const isDb = s.id === 'db';
  const kb = (Array.isArray(s.knowledgeBase) ? s.knowledgeBase : []).map(c => ({
    id: c.id, num: c.num, title: c.title,
    sections: (c.sections || []).map((sec, sIdx) => {
      let blob;
      if (isDb) {
        blob = `${c.num} ${c.title} ${sec.title} ${sec.summary || ''} ${sec.content || ''} ${sec.sop || ''} ${(sec.pitfalls || []).join(' ')} ${(sec.keyPoints || []).join(' ')} ${sec.example || ''}`;
      } else {
        blob = [sec.title, sec.content, sec.summary, sec.example, sec.pageRef, sec.ask, JSON.stringify([sec.ref, sec.primer, sec.guide, sec.textbook, sec.activity, sec.cases])].join(' ');
      }
      const out = { sIdx, title: sec.title, summary: sec.summary || '' };
      if (sec.k !== undefined) out.k = sec.k;
      if (sec.pageRef !== undefined) out.pageRef = sec.pageRef;
      out.text = blob.toLowerCase();
      return out;
    })
  }));
  const q = (Array.isArray(s.questions) ? s.questions : []).map(q => {
    const subText = Array.isArray(q.subquestions) ? q.subquestions.map(sq => `${sq.label} ${sq.stem} ${sq.answer} ${sq.analysis}`).join(' ') : '';
    const blob = `${q.id} ${q.chapter} ${q.stem} ${q.answer} ${q.analysis} ${subText}`;
    return { id: q.id, chapter: q.chapter, text: blob.toLowerCase() };
  });
  return { schema: 1, id: s.id, kb, q };
}
function __localSearchIndex(s) {
  if (!s) return null;
  let idx = __localSearchCache.get(s.id);
  if (!idx) { idx = __buildLocalSearchIndex(s); __localSearchCache.set(s.id, idx); }
  return idx;
}
function __searchCacheKey(id, kind) { return id + '::' + (kind === 'q' ? 'q' : 'kb'); }
function __searchIndexReadyFor(s, kind) {
  kind = kind === 'q' ? 'q' : 'kb';
  if (!s) return null;
  if (!__subjectManifest) return __localSearchIndex(s);
  const key = __searchCacheKey(s.id, kind);
  const idx = __searchCache.get(key);
  if (idx) {
    const want = __searchMetaHash(s.id, kind);
    const got = __searchHashById.get(key) || '';
    if (!want || got === want) return idx;
    __searchCache.delete(key);
    __searchHashById.delete(key);
  }
  return null;
}
function __validateSearchIndex(id, data, kind) {
  if (!data || typeof data !== 'object' || data.id !== id) return false;
  if (kind === 'kb') {
    if (!Array.isArray(data.kb)) return false;
    return data.kb.every(c => c && typeof c.id === 'string' && Array.isArray(c.sections) && c.sections.every(z => z && typeof z.text === 'string'));
  }
  if (!Array.isArray(data.q)) return false;
  return data.q.every(x => x && typeof x.id === 'string' && typeof x.text === 'string');
}
function __notifySearchChunkUpdate(id, kind) {
  if (state.subjectId !== id) return;
  if (kind === 'kb' && state.view === 'kb' && (state.kbSearchKw || '').trim()) {
    try { renderKB(); } catch (e) {}
  } else if (kind === 'q' && ['bank', 'papers', 'wrong'].includes(state.view) && (state.searchKw || '').trim()) {
    try { renderBank(); } catch (e) {}
  }
}
function __streamSearchChunks(id, kind, key, chunkRefs, wantHash) {
  if (__searchShardLoads.has(key)) return __searchShardLoads.get(key);
  const total = chunkRefs.length;
  const prog = { loaded: 0, total, done: false };
  __searchProgressMap.set(key, prog);
  const kbMerged = [];
  const qMerged = [];
  let lastPaintAt = 0;
  let nextIdx = 0;
  const conc = Math.min(3, total);
  const pr = (async () => {
    const worker = async () => {
      while (nextIdx < total) {
        const cur = nextIdx++;
        const ref = chunkRefs[cur];
        if (!ref || !ref.p) continue;
        const partData = await __fetchJsonWithTimeout(ref.p, { cache: 'force-cache' }, __SEARCH_TIMEOUT_MS, '搜索分块');
        if (kind === 'kb' && partData && Array.isArray(partData.kb)) {
          for (const ch of partData.kb) kbMerged.push(ch);
        } else if (kind === 'q' && partData && Array.isArray(partData.q)) {
          for (const it of partData.q) qMerged.push(it);
        }
        prog.loaded++;
        // 每收满 2 块或距上次刷新超过 280ms，增量合并进可见搜索结果
        const now = Date.now();
        if (prog.loaded === total || now - lastPaintAt > 280) {
          lastPaintAt = now;
          const partialIdx = kind === 'kb'
            ? { schema: 2, id, kb: kbMerged.slice(), partial: prog.loaded < total }
            : { schema: 2, id, q: qMerged.slice(), partial: prog.loaded < total };
          const baseMeta = __searchCache.get(key);
          if (prog.loaded < total && baseMeta && baseMeta.metaOnly) {
            if (kind === 'kb') {
              const hitSet = new Set(kbMerged.map(c => c.id));
              partialIdx.kb = kbMerged.concat((baseMeta.kb || []).filter(c => !hitSet.has(c.id)));
            } else {
              const hitMap = new Map(qMerged.map(x => [x.id, x]));
              partialIdx.q = (baseMeta.q || []).map(x => hitMap.get(x.id) || x);
            }
          }
          __searchCache.set(key, partialIdx);
          __searchHashById.set(key, wantHash);
          __searchIdSetCache = null;
          if (prog.loaded === total) prog.done = true;
          __notifySearchChunkUpdate(id, kind);
        }
      }
    };
    await Promise.all(Array.from({ length: conc }, () => worker()));
    const finalIdx = kind === 'kb'
      ? { schema: 2, id, kb: kbMerged }
      : { schema: 2, id, q: qMerged };
    __searchCache.set(key, finalIdx);
    __searchHashById.set(key, wantHash);
    __searchIdSetCache = null;
    prog.done = true;
    __notifySearchChunkUpdate(id, kind);
    return finalIdx;
  })().catch(e => {
    prog.done = true;
    __searchShardLoads.delete(key);
    throw e;
  });
  __searchShardLoads.set(key, pr);
  return pr.finally(() => { __searchShardLoads.delete(key); });
}
function loadSearchIndex(id, kind) {
  kind = kind === 'q' ? 'q' : 'kb';
  const s = SUBJECTS.find(x => x.id === id);
  if (!s) return Promise.reject(new Error('未知学科 ' + id));
  if (!__subjectManifest) {
    try { return Promise.resolve(__localSearchIndex(s)); } catch (e) { return Promise.reject(e); }
  }
  const ready = __searchIndexReadyFor(s, kind);
  if (ready) {
    // 若当前仅载入 Tier 1 meta，静默拉起 Tier 2 全文分块
    const key0 = __searchCacheKey(id, kind);
    const meta0 = __subjectManifest && __subjectManifest.subjects.find(m => m.id === id);
    const chunks0 = meta0 && (kind === 'kb' ? meta0.searchKbChunks : meta0.searchQChunks);
    if (ready.metaOnly && Array.isArray(chunks0) && chunks0.length && !__searchShardLoads.has(key0)) {
      __streamSearchChunks(id, kind, key0, chunks0, __searchMetaHash(id, kind)).catch(() => {});
    }
    return Promise.resolve(ready);
  }
  const key = __searchCacheKey(id, kind);
  if (__searchLoads.has(key)) return __searchLoads.get(key);
  const metaSubj = __subjectManifest && __subjectManifest.subjects.find(m => m.id === id);
  const tier1Path = metaSubj && (kind === 'kb' ? metaSubj.searchKbMeta : metaSubj.searchQMeta);
  const tier2Chunks = metaSubj && (kind === 'kb' ? metaSubj.searchKbChunks : metaSubj.searchQChunks);
  if (tier1Path && Array.isArray(tier2Chunks) && tier2Chunks.length) {
    const wantHash = __searchMetaHash(id, kind);
    const pr = (async () => {
      const metaData = await __fetchJsonWithTimeout(tier1Path, { cache: 'force-cache' }, __SEARCH_TIMEOUT_MS, '搜索轻量索引');
      if (!__validateSearchIndex(id, metaData, kind)) throw new Error('搜索轻量索引校验失败: ' + id + '/' + kind);
      metaData.metaOnly = true;
      __searchCache.set(key, metaData);
      __searchHashById.set(key, wantHash);
      __searchIdSetCache = null;
      // 立即并发流式拉取 Tier 2 全文分片，不阻塞 Tier 1 秒级出结果
      __streamSearchChunks(id, kind, key, tier2Chunks, wantHash).catch(() => {});
      return metaData;
    })().catch(async e => {
      // 轻量分块失败时平滑回退单体搜索索引
      if (__isCancelError(e)) throw e;
      const monoPath = __searchPathOf(id, kind);
      if (!monoPath) throw e;
      const data = await __fetchJsonWithTimeout(monoPath, { cache: 'force-cache' }, __SEARCH_TIMEOUT_MS, '搜索索引');
      if (!__validateSearchIndex(id, data, kind)) throw new Error('搜索索引数据校验失败: ' + id + '/' + kind);
      __searchCache.set(key, data);
      __searchHashById.set(key, wantHash);
      __searchIdSetCache = null;
      return data;
    });
    __searchLoads.set(key, pr);
    return pr.finally(() => { __searchLoads.delete(key); });
  }
  const pr = (async () => {
    let refreshed = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      const path = __searchPathOf(id, kind);
      if (!path) throw new Error('该学科清单未提供搜索索引路径: ' + id + '/' + kind);
      try {
        const data = await __fetchJsonWithTimeout(path, { cache: 'force-cache' }, __SEARCH_TIMEOUT_MS, '搜索索引');
        if (!__validateSearchIndex(id, data, kind)) throw new Error('搜索索引数据校验失败: ' + id + '/' + kind);
        __searchCache.set(key, data);
        __searchHashById.set(key, __searchMetaHash(id, kind));
        __searchIdSetCache = null;
        return data;
      } catch (e) {
        if (__isCancelError(e)) throw e;
        if (!refreshed && await __refreshManifestForStaleFile()) { refreshed = true; continue; }
        throw e;
      }
    }
    throw new Error('搜索索引加载失败: ' + id + '/' + kind);
  })();
  __searchLoads.set(key, pr);
  return pr.finally(() => { __searchLoads.delete(key); });
}
function loadSearchIndexes(id, kinds) {
  const list = Array.from(new Set((kinds || ['kb', 'q']).map(k => k === 'q' ? 'q' : 'kb')));
  return Promise.all(list.map(k => loadSearchIndex(id, k).then(data => ({ kind: k, data }))));
}
function loadSubjectScript(id) {
  /* P1：新清单下题库正文在题块中按需加载；此入口保留为“确保该科轻量元数据（目录）已就绪” */
  const cur = SUBJECTS.find(s => s.id === id);
  if (cur && !cur.__stub && Array.isArray(cur.questions) && cur.questions.length) return Promise.resolve(cur); // 兼容全科包
  if (!__subjectManifest || !__subjectManifest.subjects.some(m => m.id === id)) return Promise.reject(new Error('未知学科 ' + id));
  return loadSubjectCatalog(id, { silentProgress: true }).then(() => SUBJECTS.find(s => s.id === id));
}
function __defaultBootScreen() {
  const known = id => !!id && SUBJECTS.some(s => s.id === id);
  const keepId = known(__bootTargetId) ? __bootTargetId : (known(state.subjectId) ? state.subjectId : ((SUBJECTS.find(s => !s.__stub) || SUBJECTS[0] || {}).id || ''));
  Object.assign(state, initialDeskState);
  state.subjectId = keepId;
  state.lesson = ''; state.onlyTopic = ''; concise = false;
  state.kbChapterId = ''; state.view = 'overview';
  initSubjectDefaults();
  setView('overview');
}
function finishReadyBoot() {
  __bootError = null;
  __bootPhase = 'restore';
  __sdProgress('restore', '正在恢复上次学习位置…');
  let resumed = false;
  __sdInContinuation++;
  try {
    try { resumed = resumeScreen(); } catch (err) { console.warn('上次界面无法恢复，已返回首页', err); resumed = false; }
    if (!resumed) __defaultBootScreen();
  } finally { __sdInContinuation--; }
  screenReady = true;
  try { rememberScreen(); } catch (e) {}
  __bootPhase = 'ready';
  window.__sdShellReady = true;
  __shellReadyAt = Date.now();
  __attemptMark('shell');
  try { window.dispatchEvent(new Event('sd-shell-ready')); } catch (e) {}
}
function __finishLegacyBoot() {
  __subjectManifest = null;
  __manifestSource = '';
  __bootTargetId = pickBootSubjectId();
  if (!__hasLoadedSubject(__bootTargetId)) {
    const first = SUBJECTS.find(s => !s.__stub && Array.isArray(s.questions));
    __bootTargetId = first ? first.id : '';
  }
  state.subjectId = __bootTargetId;
  if (!__hasLoadedSubject(__bootTargetId)) {
    __bootError = { message: '兼容全科包未提供可用学科', subjectId: '', kind: 'legacy' };
    __enterBootErrorView();
    return;
  }
  finishReadyBoot();
}
function __enterBootErrorView() {
  __bootPhase = 'error';
  window.__sdShellReady = false;
  screenReady = false;
  const err = __bootError || { message: '加载失败', subjectId: '', kind: 'subject' };
  const failedId = err.subjectId || '';
  const overview = document.getElementById('overviewView');
  ['overviewView', 'kbView', 'bankView'].forEach(id => {
    const node = document.getElementById(id);
    if (node) node.classList.toggle('show', id === 'overviewView');
  });
  const crumb = document.getElementById('topCrumb');
  if (crumb) crumb.textContent = '学业自习室 · 加载失败';
  const prog = document.getElementById('topProgFill');
  if (prog) prog.style.width = '0%';
  if (overview) {
    const list = (__subjectManifest && __subjectManifest.subjects) || SUBJECTS.filter(s => s && s.id);
    const failedMeta = list.find(m => m.id === failedId) || null;
    const others = list.filter(m => m.id !== failedId);
    const rows = others.map(m => `<div class="cRow"><button onclick="switchSubject('${jsAttr(m.id)}')"><strong>${esc(m.name || m.id)}</strong><small style="margin-left:auto">${esc(m.edition || (m.hasKb ? '含讲义' : ''))}</small></button><button class="goPractice" onclick="switchSubject('${jsAttr(m.id)}')">切换 <span>›</span></button></div>`).join('');
    const canLegacy = err.kind !== 'legacy';
    overview.innerHTML = `<div class="home" id="sdBootError">
<section class="bookHero" data-glass="2"><div class="bookText"><div class="fine">加载未完成 · 学习进度已保留</div><h1>${failedMeta ? '「' + esc(failedMeta.name) + '」暂时无法加载' : '学科内容暂时无法加载'}</h1><p>${esc(err.message || '请检查网络后重试')}</p>
<div class="flexa"><button class="go" onclick="retryBootDesk()">重试加载 <span>→</span></button>${others.length ? '<button class="softLink" onclick="document.getElementById(\'sdBootOtherList\')?.scrollIntoView({block:\'start\'})">选择其他学科</button>' : ''}</div></div>${pageArt(failedId || 'phys_c2')}</section>
<div class="homeGrid"><div>
<h2>${failedMeta ? '重试当前学科或切换' : '选择可用学科'}<small>答题记录、笔记与上次位置都未被改动</small></h2>
<div class="rows statBox" data-glass="2">
<p>加载失败不会改动已保存的进度，也不会把当前学科替换成别的学科。请先重试；仍然失败时再选择下面列出的其他学科。</p>
${failedMeta ? `<p>未能加载：<b>${esc(failedMeta.name)}</b><br><small>${esc(err.message || '')}</small></p>` : ''}
${canLegacy ? `<p class="note">弱网或分科文件缺失时，可下载兼容全科包（约 1.8 MiB gzip）作为兜底；每次只尝试一次，成功后全部学科立即可用。</p><button class="pill-btn primary" onclick="downloadLegacyPack()">下载兼容全科包并重试</button>` : '<p class="note">兼容全科包也未能加载，请检查网络后重试。</p>'}
</div>
${others.length ? `<h2>切换到其他学科<small>${others.length} 个可选</small></h2><div class="rows" data-glass="2" id="sdBootOtherList">${rows}</div>` : ''}
</div><div>
<h2>接下来可以做什么</h2>
<div class="rows statBox" data-glass="2">
<p><b>1.</b> 点击「重试加载」再次获取${failedMeta ? '「' + esc(failedMeta.name) + '」' : '学科清单'}。</p>
<p><b>2.</b> 弱网环境可等待网络恢复，或下载兼容全科包。</p>
<p><b>3.</b> 已缓存过的学科可直接从列表切换；切换成功后才会进入总览并恢复上次位置。</p>
</div></div></div></div>`;
  }
  __attemptMark('render');
  __scheduleContentReady('error', 'error');
  __sdFatal(err.message || '加载失败');
}
async function attemptBoot(opts) {
  opts = opts || {};
  if (__bootBusy) return;
  __bootBusy = true;
  __startAttempt('boot', __firstBootAttempt ? __APP_T0 : undefined);
  __firstBootAttempt = false;
  __bootError = null;
  window.__sdShellReady = false;
  try {
    if (!opts.legacy && !__subjectManifest) __sdProgress('manifest', '正在读取学科目录…');
    /* 0) 用户明确要求下载兼容全科包（仅一次，失败提示重试） */
    if (opts.legacy) {
      __sdProgress('manifest', '正在下载兼容全科包…');
      try { await __loadLegacyFullPack(); }
      catch (e) {
        __bootError = { message: '兼容全科包加载失败：' + __errMsg(e), subjectId: '', kind: 'legacy' };
        __enterBootErrorView();
        return;
      }
      __finishLegacyBoot();
      return;
    }
    /* 1) 清单：优先内联数据块；没有时回退网络 index.json（旧入口） */
    let manifest = (__subjectManifest && Array.isArray(__subjectManifest.subjects) && __subjectManifest.subjects.length) ? __subjectManifest : null;
    if (!manifest) {
      manifest = __readInlineManifest();
      if (manifest) __manifestSource = 'inline';
      else {
        try { manifest = await __fetchManifestFromNetwork(); __manifestSource = 'network'; }
        catch (eManifest) {
          /* 清单不可用：自动兜底旧全科兼容包，每次启动/重试只尝试一次，不循环拉取 */
          __sdProgress('manifest', '正在加载兼容全科包…');
          try { await __loadLegacyFullPack(); }
          catch (eLegacy) {
            __bootError = { message: '学科清单加载失败（' + __errMsg(eManifest) + '），兼容全科包也不可用（' + __errMsg(eLegacy) + '）', subjectId: '', kind: 'manifest' };
            __enterBootErrorView();
            return;
          }
          __finishLegacyBoot();
          return;
        }
      }
      __subjectManifest = manifest;
    }
    __fillSubjectStubs(manifest);
    /* 2) 目标学科：重试/切换指定优先；否则按恢复记录 → 上次学科 → 物理 → 首科 */
    let target = '';
    if (opts.subjectId && manifest.subjects.some(m => m.id === opts.subjectId)) target = opts.subjectId;
    if (!target) target = pickBootSubjectId();
    const meta = manifest.subjects.find(m => m.id === target) || manifest.subjects[0];
    target = meta.id;
    state.subjectId = target;
    __bootTargetId = target;
    /* 3) 恢复目标分流：
          - 讲义（kb）：只加载目录 + 目标章，不请求题库/其他章/搜索索引；
          - 练习/整卷/错题：只加载目录元数据（题块由对应页面按需加载），不请求 KB 章/全科正文；
          - 总览或没有恢复记录：只加载目录。 */
    const savedUi = __readSavedScreenUi(target);
    const savedView = savedUi ? savedUi.view : '';
    const needsFull = savedView && savedView !== 'overview' && savedView !== 'kb';
    if (needsFull) {
      if (!__hasLoadedSubject(target)) {
        __sdProgress('subject', '正在加载「' + (meta.name || target) + '」…');
        try { await loadSubjectCatalog(target, { silentProgress: true }); }
        catch (e) {
          if (!__hasLoadedSubject(target)) {
            __bootError = { message: '「' + (meta.name || target) + '」暂时无法加载：' + __errMsg(e), subjectId: target, kind: 'subject' };
            __enterBootErrorView();
            return;
          }
        }
      }
    } else {
      /* 已知恢复目标章时，与目录请求同时提前按最终哈希路径发起章节 GET（只获取/解析，不提前写入学科状态） */
      let kbPrefetch = null;
      if (savedView === 'kb' && savedUi && typeof savedUi.kbChapterId === 'string') {
        const predId = savedUi.kbChapterId;
        const predInfo = meta.kb && meta.kb[predId];
        const subjPre = SUBJECTS.find(x => x.id === target);
        const curPred = __kbChapterById(subjPre, predId);
        if (predInfo && typeof predInfo.path === 'string' && !(curPred && __kbChapterIsLoaded(curPred))) {
          const pr = __kbFetchChapterData(target, predId, predInfo.path);
          pr.catch(() => {});
          kbPrefetch = { chId: predId, path: predInfo.path, promise: pr };
        }
      }
      if (!__catalogCache.has(target)) {
        __sdProgress('catalog', '正在加载「' + (meta.name || target) + '」目录…');
        try { await loadSubjectCatalog(target, { silentProgress: true }); }
        catch (e) {
          if (!__catalogCache.has(target)) {
            __bootError = { message: '「' + (meta.name || target) + '」目录暂时无法加载：' + __errMsg(e), subjectId: target, kind: 'catalog' };
            __enterBootErrorView();
            return;
          }
        }
      }
      if (savedView === 'kb') {
        const cat = __catalogCache.get(target);
        const kbList = (cat && cat.knowledgeBase) || [];
        if (kbList.length) {
          const chId = __pickSavedKbChapter(cat, savedUi);
          const subj = SUBJECTS.find(x => x.id === target);
          const curCh = __kbChapterById(subj, chId);
          if (chId && !(curCh && __kbChapterIsLoaded(curCh))) {
            __sdProgress('kb', '正在加载「' + (meta.name || target) + '」讲义…');
            try {
              if (kbPrefetch && kbPrefetch.chId === chId) {
                await loadKbChapter(target, chId, { path: kbPrefetch.path, promise: kbPrefetch.promise });
              } else {
                await loadKbChapter(target, chId); // 预测未命中：只加载正确章，不写错章
              }
            }
            catch (e) {
              const subjNow = SUBJECTS.find(x => x.id === target);
              const chNow = __kbChapterById(subjNow, chId);
              if (!(chNow && __kbChapterIsLoaded(chNow))) {
                __bootError = { message: '「' + (meta.name || target) + '」讲义暂时无法加载：' + __errMsg(e), subjectId: target, kind: 'kb' };
                __enterBootErrorView();
                return;
              }
            }
          }
        }
      }
    }
    __bootError = null;
    finishReadyBoot();
  } catch (e) {
    __bootError = { message: '启动失败：' + __errMsg(e), subjectId: (__subjectManifest ? state.subjectId : ''), kind: __subjectManifest ? 'subject' : 'manifest' };
    __enterBootErrorView();
  } finally {
    __bootBusy = false;
  }
}
async function __bootSwitchSubject(sid, opts) {
  if (__bootBusy) return;
  if (!sid) return;
  const known = (__subjectManifest && __subjectManifest.subjects.some(m => m.id === sid)) || SUBJECTS.some(s => s.id === sid);
  if (!known) { showToast('未找到该学科'); return; }
  __subjSwitchSeq = (__subjSwitchSeq || 0) + 1;
  await attemptBoot({ subjectId: sid });
  if (window.__sdShellReady && state.subjectId === sid) {
    try { deskStorage.setItem('sd_subject', sid); } catch (e) {}
  }
}
function retryBootDesk() {
  if (__bootBusy) return;
  const failedId = (__bootError && __bootError.subjectId) || (__hasLoadedSubject(state.subjectId) ? state.subjectId : '');
  attemptBoot({ subjectId: failedId || undefined });
}
function downloadLegacyPack() {
  if (__bootBusy) return;
  attemptBoot({ legacy: true });
}

/* ===== T2：轻量总览目录入口（data/catalog/assets/<id>.<hash8>.json，路径来自启动清单 subjects[].catalog） =====
   未下载整科时，总览 / 学科切换 / 宿主工具条直接使用目录：questions:[{id,chapter,type,a?}]（a 仅客观选择题含正确选项字母），
   knowledgeBase 只含章节/小节定位；不含题干、选项全文、解析与讲义正文。进入讲义、练习、整卷、错题、搜索时再按需加载整科。 */
function __catalogPathOf(id) {
  const meta = __subjectManifest && __subjectManifest.subjects.find(m => m.id === id);
  return (meta && typeof meta.catalog === 'string' && /^data\/catalog\/(?:assets\/)?[A-Za-z0-9_.-]+\.json$/.test(meta.catalog)) ? meta.catalog : '';
}
function __catalogMetaHash(id) {
  const meta = __subjectManifest && __subjectManifest.subjects.find(m => m.id === id);
  return meta ? (meta.catalogHash || meta.catalog || '') : '';
}
function __catalogFromSubject(s) {
  if (!s || !Array.isArray(s.questions)) return null;
  const { questions, knowledgeBase, ...info } = s;
  const topicCounts = {};
  questions.forEach(q => { if (q && q.topic && !isPaperChapter(q.chapter)) topicCounts[q.topic] = (topicCounts[q.topic] || 0) + 1; });
  return Object.assign({ schema: 2, grading: 1 }, info, {
    questions: questions.map(q => {
      const out = { id: q.id, chapter: q.chapter, type: q.type };
      if (isChoiceQuestion(q)) out.a = choiceAnswerNorm(q);
      return out;
    }),
    knowledgeBase: (knowledgeBase || []).map(c => Object.assign({ id: c.id, title: c.title, num: c.num },
      c.practiceChapter !== undefined ? { practiceChapter: c.practiceChapter } : {},
      c.scope !== undefined ? { scope: c.scope } : {},
      c.examLevel !== undefined ? { examLevel: c.examLevel } : {},
      { sections: (c.sections || []).map(z => {
        const sec = {};
        if (z.title !== undefined) sec.title = z.title;
        if (z.k !== undefined) sec.k = z.k;
        if (z.name !== undefined) sec.name = z.name;
        if (z.qid !== undefined) sec.qid = z.qid;
        if (z.scope !== undefined) sec.scope = z.scope;
        if (z.pageRef !== undefined) sec.pageRef = z.pageRef;
        return sec;
      }) })),
    topicCounts
  });
}
function __metaFromSubject(s) {
  if (!s) return null;
  const kbSections = (s.knowledgeBase || []).reduce((n, c) => n + ((c.sections || []).length), 0);
  return {
    id: s.id, name: s.name, shortName: s.shortName || s.name, edition: s.edition || '', subtitle: s.subtitle || '',
    chapters: (s.chapters || []).length, papers: (s.chapters || []).filter(isPaperChapter).length,
    questions: (s.questions || []).length, kbSections, hasKb: kbSections > 0
  };
}
function __validateCatalog(id, data) {
  if (!data || typeof data !== 'object' || data.id !== id) return false;
  if (!Array.isArray(data.questions) || !Array.isArray(data.knowledgeBase) || !Array.isArray(data.chapters)) return false;
  if (!data.questions.every(q => q && typeof q.id === 'string' && typeof q.chapter === 'string' && (q.a === undefined || typeof q.a === 'string'))) return false;
  if (!data.knowledgeBase.every(c => c && typeof c.id === 'string' && Array.isArray(c.sections))) return false;
  return true;
}
function loadSubjectCatalog(id, opts) {
  const path = __catalogPathOf(id);
  if (__catalogCache.has(id)) {
    const cachedCat = __catalogCache.get(id);
    if (!path) { const s0 = SUBJECTS.find(s => s.id === id); if (s0) __applyCatalogOutlineToStub(s0, cachedCat); __attemptMark('catalog'); return Promise.resolve(cachedCat); }
    const wantHash = __catalogMetaHash(id);
    const gotHash = __catalogHashById.get(id) || '';
    if (!wantHash || gotHash === wantHash) {
      const s0 = SUBJECTS.find(s => s.id === id);
      if (s0) __applyCatalogOutlineToStub(s0, cachedCat);
      __attemptMark('catalog');
      return Promise.resolve(cachedCat);
    }
    /* 清单刷新后目录哈希已变：丢弃旧缓存并按新路径重取 */
    __catalogCache.delete(id);
    __catalogHashById.delete(id);
  }
  if (__catalogLoads.has(id)) return __catalogLoads.get(id);
  if (!path) {
    const loaded = SUBJECTS.find(s => s.id === id && !s.__stub);
    const local = __catalogFromSubject(loaded);
    if (local) { __catalogCache.set(id, local); return Promise.resolve(local); }
    return Promise.reject(new Error('该学科清单未提供目录路径: ' + id));
  }
  if (!(opts && opts.silentProgress) && __bootPhase !== 'ready') __sdProgress('catalog', '正在加载学科目录…');
  const wantHash = __catalogMetaHash(id);
  const pr = __fetchJsonWithTimeout(path, { cache: 'force-cache' }, __MANIFEST_TIMEOUT_MS, '学科目录')
    .then(data => {
      if (!__validateCatalog(id, data)) throw new Error('学科目录数据校验失败: ' + id);
      __catalogCache.set(id, data);
      __catalogHashById.set(id, __catalogMetaHash(id) || wantHash);
      const s0 = SUBJECTS.find(s => s.id === id);
      if (s0) __applyCatalogOutlineToStub(s0, data);
      __attemptMark('catalog');
      return data;
    })
    .finally(() => { __catalogLoads.delete(id); });
  __catalogLoads.set(id, pr);
  return pr;
}
try {
  window.__sdLoadSubjectCatalog = loadSubjectCatalog;
  window.__sdLoadSearchIndex = loadSearchIndex;
  window.__sdLoadSearchIndexes = loadSearchIndexes;
  window.__sdCatalogCache = __catalogCache;
  window.__sdGetSubjectMeta = function (id) {
    const meta = (__subjectManifest && __subjectManifest.subjects.find(m => m.id === id)) || null;
    if (meta) {
      const out = Object.assign({}, meta);
      if (typeof out.papers !== 'number') {
        const s = SUBJECTS.find(x => x.id === id);
        if (s && !s.__stub && Array.isArray(s.chapters)) out.papers = s.chapters.filter(isPaperChapter).length;
        else {
          const cat = __catalogCache.get(id);
          out.papers = cat && Array.isArray(cat.chapters) ? cat.chapters.filter(isPaperChapter).length : 0;
        }
      }
      if (typeof out.hasKb !== 'boolean') out.hasKb = !!out.kbSections;
      return out;
    }
    const s = SUBJECTS.find(x => x.id === id);
    return s && !s.__stub ? __metaFromSubject(s) : null;
  };
  window.__sdSubjectLoaded = __hasLoadedSubject;
  window.__sdBootState = function () { return { phase: __bootPhase, error: __bootError ? Object.assign({}, __bootError) : null, manifestVersion: __subjectManifest ? __subjectManifest.version : '', legacy: !__subjectManifest && !__bootError && !!window.__sdShellReady, ready: !!window.__sdShellReady }; };
} catch (e) {}
attemptBoot();
window.addEventListener('popstate',e=>{
 if(!e.state?.desk)return;
 __startAttempt();
 screenReady=false;
 clearTimeout(screenTimer);clearTimeout(searchDebounceTimer);
 closeAllOverlays();
 try{
  if(!resumeScreen(e.state.desk))setView('overview');
  deskStorage.setItem('sd_subject',state.subjectId);
 }finally{
  lastRoute=null;screenReady=true;rememberScreen();
 }
});
document.addEventListener('click',()=>{if(screenReady&&screenTimer&&routeKey()===lastRoute)rememberScreen()},true);
for(const event of ['click','change','input','keydown','toggle','scroll','touchend'])document.addEventListener(event,queueScreen,{capture:true,passive:true});
function leaveDesk(){
 rememberScreen();
 if(state.view==='papers'&&isPaperChapter(state.chapter)&&deskStorage.getItem(STORAGE_KEY)===lastRecordJSON)saveRecords();
}
window.addEventListener('pagehide',leaveDesk);
document.addEventListener('visibilitychange',()=>{if(document.hidden)leaveDesk()});

;try {
  Object.defineProperty(window, "allRecords", { get: function () { return allRecords; }, set: function (v) { allRecords = v; }, configurable: true });
  Object.defineProperty(window, "state", { get: function () { return state; }, configurable: true });
  window.STORAGE_KEY = STORAGE_KEY;
} catch (e) { console.warn("[sd] bridge accessor failed", e); }
