/**
 * 校务智理 v36 · Android WebView 原生桥接、长期保存登录态与移动端下载增强脚本
 * 1. 长期保存登录信息（localStorage + Cookie + 安卓原生 SharedPreferences 三重持久化）
 * 2. 仅保存会话，登录密码由浏览器密码管理器管理
 * 3. 解决安卓 WebView 内 Blob 导出咨询记录无法下载的问题
 * 4. 适配安卓 13/14/15/16 手势返回与深色状态栏同步
 * 5. 严格仅在手机/移动端浏览器展示“下载安卓端应用 (.apk)”入口，电脑端不显示
 */
(function () {
  var isAndroidApp = typeof window.AndroidBridge !== "undefined" || /XiaowuZhiliApp/i.test(navigator.userAgent);
  var CRED_KEY = "xz_saved_cred_v1";
  var LOGOUT_FLAG = "xz_manual_logout_v1";

  // ---------------------------------------------------------
  // 0. 长期保存登录信息（Cookie 备份 + 安卓原生 SharedPreferences）
  // ---------------------------------------------------------
  function setCookie(name, value, days) {
    try {
      var expires = "";
      if (days) {
        var date = new Date();
        date.setTime(date.getTime() + days * 86400000);
        expires = "; expires=" + date.toUTCString();
      }
      document.cookie = name + "=" + encodeURIComponent(value || "") + expires + "; path=/; SameSite=Lax";
    } catch (e) {}
  }

  function getCookie(name) {
    try {
      var nameEQ = name + "=";
      var ca = document.cookie.split(";");
      for (var i = 0; i < ca.length; i++) {
        var c = ca[i].trim();
        if (c.indexOf(nameEQ) === 0) return decodeURIComponent(c.substring(nameEQ.length));
      }
    } catch (e) {}
    return "";
  }

  function encodeCred(obj) {
    try {
      var json = JSON.stringify(obj);
      return btoa(unescape(encodeURIComponent(json)));
    } catch (e) {
      return "";
    }
  }

  function decodeCred(str) {
    try {
      if (!str) return null;
      var json = decodeURIComponent(escape(atob(str)));
      return JSON.parse(json);
    } catch (e) {
      return null;
    }
  }

  function saveCredEverywhere(credObj) {
    var raw = encodeCred(credObj);
    if (!raw) return;
    try { localStorage.setItem(CRED_KEY, raw); } catch (e) {}
    setCookie(CRED_KEY, raw, 365);
    if (credObj.token) {
      try { localStorage.setItem("xz_token", credObj.token); } catch (e) {}
      setCookie("xz_token_bak", credObj.token, 365);
    }
    if (isAndroidApp && window.AndroidBridge && window.AndroidBridge.saveAuthData) {
      try { window.AndroidBridge.saveAuthData(raw); } catch (e) {}
    }
  }

  function loadCredFromAny() {
    if (window.__XZ_BOOT_AUTH__ && window.__XZ_BOOT_AUTH__.token) return window.__XZ_BOOT_AUTH__;
    var raw = "";
    try { raw = localStorage.getItem(CRED_KEY) || ""; } catch (e) {}
    if (!raw) raw = getCookie(CRED_KEY);
    if (!raw && isAndroidApp && window.AndroidBridge && window.AndroidBridge.loadAuthData) {
      try { raw = window.AndroidBridge.loadAuthData() || ""; } catch (e) {}
    }
    var dec = decodeCred(raw);
    if (dec && dec.token) window.__XZ_BOOT_AUTH__ = dec;
    return dec;
  }

  // 启动时尽早把备份 Token 同步回 localStorage（在 app.js 读取 xz_token 之前执行）
  (function bootstrapTokenBeforeApp() {
    try {
      var curTok = localStorage.getItem("xz_token");
      if (!curTok) {
        var cred = loadCredFromAny();
        var bakTok = (cred && cred.token) || getCookie("xz_token_bak");
        if (bakTok && !sessionStorage.getItem(LOGOUT_FLAG)) {
          localStorage.setItem("xz_token", bakTok);
          curTok = bakTok;
        }
      }
      if (curTok && !sessionStorage.getItem(LOGOUT_FLAG)) {
        document.documentElement.classList.add("has-saved-auth");
      }
    } catch (e) {}
  })();
  
  // ---------------------------------------------------------
  // 5. v58 App 实用功能：下拉刷新（非AI页生效）+ 制度/AI内容原生分享
  // ---------------------------------------------------------
  if (isAndroidApp) {
    // (A) 只有从正文顶部开始、持续向下的单指手势才可刷新。
    var ptrStart = null;
    var ptrThreshold = 136;
    var ptrDeadZone = 32;
    var ptrRefreshing = false;
    var ptrBar = null;

    var ptrSvg = null;
    var ptrRaf = 0;
    var ptrPendingDy = 0;
    function ensurePtrBar() {
      if (!ptrBar) {
        ptrBar = document.createElement("div");
        ptrBar.className = "app-ptr-bar";
        ptrBar.setAttribute("aria-hidden", "true");
        ptrBar.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/></svg>';
        document.body.appendChild(ptrBar);
        ptrSvg = ptrBar.querySelector("svg");
      }
      return ptrBar;
    }

    function resetPull() {
      ptrStart = null;
      ptrPendingDy = 0;
      if (ptrRaf) cancelAnimationFrame(ptrRaf);
      ptrRaf = 0;
      if (ptrBar && !ptrRefreshing) {
        ptrBar.classList.remove("visible", "is-pulling", "is-spinning");
        ptrBar.style.transform = "translate(-50%, -120px) scale(.82)";
      }
    }

    function pullBlocked() {
      return (window.scrollY || document.documentElement.scrollTop || 0) > 2 ||
        document.querySelector("body.sidebar-open,body.on-ai-page,#app.hide,#sidebar.open,#sidebarBackdrop.show,dialog[open],.xz-select.open");
    }

    function pullDistance(touch) {
      if (!touch || touch.identifier !== ptrStart.identifier || pullBlocked()) return -1;
      var dx = Math.abs(touch.clientX - ptrStart.clientX);
      var dy = touch.clientY - ptrStart.clientY;
      if (Math.max(dx, Math.abs(dy)) < 10) return 0;
      return dy >= dx * 1.6 ? dy : -1;
    }

    document.addEventListener("touchstart", function (e) {
      if (ptrRefreshing) return;
      resetPull();
      if (e.touches.length !== 1 || pullBlocked()) return;
      var t = e.touches[0];
      if (t.clientX < 24 || t.clientX > window.innerWidth - 24) return;
      var main = e.target.closest("#app main");
      if (!main || e.target.closest("header,nav,button,a,input,select,textarea,label,[contenteditable],[role=button],[role=slider],.mobile-tabbar")) return;
      for (var el = e.target; el && el !== main; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return;
      }
      ptrStart = t;
    }, { passive: true });

    document.addEventListener("touchcancel", resetPull, { passive: true });
    document.addEventListener("touchmove", function (e) {
      if (!ptrStart) return;
      var dy = e.touches.length === 1 ? pullDistance(e.touches[0]) : -1;
      if (dy < 0 || (dy <= ptrDeadZone && ptrPendingDy > ptrDeadZone)) return resetPull();
      if (dy <= ptrDeadZone) return;
      ptrPendingDy = dy;
      if (ptrRaf) return;
      ptrRaf = requestAnimationFrame(function () {
        ptrRaf = 0;
        if (!ptrStart || ptrRefreshing) return;
        var bar = ensurePtrBar();
        var progress = Math.min(1, (ptrPendingDy - ptrDeadZone) / (ptrThreshold - ptrDeadZone));
        var offset = Math.min(46, 16 + Math.round(progress * 30));
        var scale = (0.82 + 0.18 * progress).toFixed(2);
        bar.classList.remove("is-spinning");
        bar.classList.add("visible", "is-pulling");
        bar.style.transform = "translate(-50%, " + offset + "px) scale(" + scale + ")";
        if (ptrSvg) ptrSvg.style.transform = "rotate(" + Math.round(progress * 270) + "deg)";
      });
    }, { passive: true });

    document.addEventListener("touchend", function (e) {
      if (!ptrStart) return;
      var fire = !e.touches.length && ptrPendingDy >= ptrThreshold &&
        pullDistance(e.changedTouches[0]) >= ptrThreshold && typeof window.refresh === "function";
      resetPull();
      if (!fire) return;
      ptrRefreshing = true;
      var bar = ensurePtrBar();
      bar.classList.add("visible", "is-spinning");
      bar.style.transform = "translate(-50%, 0px) scale(1)";
      if (ptrSvg) ptrSvg.style.transform = "";
      Promise.resolve().then(function () { return window.refresh(); })
        .catch(function (err) { console.warn("刷新失败", err); })
        .finally(function () {
          setTimeout(function () { ptrRefreshing = false; resetPull(); }, 260);
        });
    }, { passive: true });

    // (B) 制度阅读器与 AI 回复一键系统原生分享
    document.addEventListener("DOMContentLoaded", function () {
      try {
        var docActions = document.querySelector("#docDialog .doc-reader-tools") || document.querySelector(".doc-reader-actions");
        var mShare = document.getElementById("docMobileShareBtn");
        if (mShare) {
          mShare.classList.remove("hide");
          mShare.onclick = function () {
            var mPop = document.getElementById("docMobileMorePop");
            if (mPop) mPop.classList.remove("open");
            var titleEl = document.getElementById("docDialogTitle");
            var bodyEl = document.getElementById("docDialogBody");
            var urlEl = document.getElementById("docDialogUrl");
            var title = titleEl ? titleEl.textContent : "校务制度文件";
            var text = (bodyEl ? bodyEl.innerText : "").slice(0, 1200);
            var url = (urlEl && !urlEl.classList.contains("hide")) ? urlEl.href : "";
            var shareBody = "【" + title + "】\n" + text + (url ? "\n官网原文：" + url : "");
            if (window.AndroidBridge && window.AndroidBridge.shareText) window.AndroidBridge.shareText(title, shareBody);
          };
        }
        if (docActions && !document.getElementById("appShareDocBtn")) {
          var sBtn = document.createElement("button");
          sBtn.type = "button";
          sBtn.id = "appShareDocBtn";
          sBtn.className = "doc-icon-btn";
          sBtn.title = "分享";
          sBtn.setAttribute("aria-label", "分享");
          sBtn.innerHTML = '<svg class="ico" aria-hidden="true"><use href="#i-share"/></svg>';
          sBtn.onclick = function () {
            var titleEl = document.getElementById("docDialogTitle");
            var bodyEl = document.getElementById("docDialogBody");
            var urlEl = document.getElementById("docDialogUrl");
            var title = titleEl ? titleEl.textContent : "校务制度文件";
            var text = (bodyEl ? bodyEl.innerText : "").slice(0, 1200);
            var url = (urlEl && !urlEl.classList.contains("hide")) ? urlEl.href : "";
            var shareBody = "【" + title + "】\n" + text + (url ? "\n官网原文：" + url : "");
            if (window.AndroidBridge && window.AndroidBridge.shareText) {
              window.AndroidBridge.shareText(title, shareBody);
            }
          };
          var aiDocBtn = document.getElementById("askAiDocBtnTop") || document.getElementById("askAiDocBtn");
          var refBtn = (aiDocBtn && aiDocBtn.parentNode === docActions) ? aiDocBtn : null;
          docActions.insertBefore(sBtn, refBtn);
        }

        // 为每条已完成的 AI 回答增量附带“分享”按钮（流式输出期零扫描、过滤自身插入，避免自触发卡死）
        function attachShareBtn(actBar) {
          if (!actBar || actBar.querySelector(".app-share-msg-btn")) return;
          var msgEl = actBar.closest ? actBar.closest(".bubble-wrap") : null;
          if (!msgEl || msgEl.classList.contains("is-generating")) return;
          var bubble = msgEl.querySelector(".bubble");
          if (!bubble) return;
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "app-share-msg-btn";
          btn.innerHTML = '<svg class="ico ico-xs" aria-hidden="true"><use href="#i-share"/></svg>分享';
          btn.onclick = function () {
            var txt = (bubble.innerText || "").trim();
            if (txt && window.AndroidBridge && window.AndroidBridge.shareText) {
              window.AndroidBridge.shareText("校务智理 AI 解答", txt);
            }
          };
          actBar.appendChild(btn);
        }
        window.__xzAttachNativeShare = attachShareBtn;
        var msgBox = document.getElementById("messages");
        if (msgBox) {
          var shareQueue = [];
          var shareRaf = 0;
          function flushShareQueue() {
            shareRaf = 0;
            var batch = shareQueue;
            shareQueue = [];
            for (var i = 0; i < batch.length; i++) attachShareBtn(batch[i]);
          }
          new MutationObserver(function (mutations) {
            try {
              for (var i = 0; i < mutations.length; i++) {
                var added = mutations[i].addedNodes;
                if (!added || !added.length) continue;
                for (var j = 0; j < added.length; j++) {
                  var node = added[j];
                  if (!node || node.nodeType !== 1) continue;
                  if (node.classList && node.classList.contains("app-share-msg-btn")) continue;
                  if (node.classList && node.classList.contains("bubble-tools")) {
                    shareQueue.push(node);
                  } else if (node.querySelectorAll) {
                    var bars = node.querySelectorAll(".bubble-wrap.msg-ai:not(.is-generating) .bubble-tools");
                    for (var k = 0; k < bars.length; k++) shareQueue.push(bars[k]);
                  }
                }
              }
              if (shareQueue.length && !shareRaf) shareRaf = requestAnimationFrame(flushShareQueue);
            } catch (e) {}
          }).observe(msgBox, { childList: true, subtree: true });
        }
      } catch (e) {}
    });
  }


  // ---------------------------------------------------------
  // 6. v1.007: 网页同款 UI 接管 App 新版本轻提示（方案1）与文件打开弹窗
  // ---------------------------------------------------------
  window.__onAppUpdateAvailable = function (versionName, apkUrl, notes) {
    try {
      var openUpdateDialog = function () {
        var cleanNotes = String(notes || "").replace(/^v?\d+\.\d+\s*[：:]\s*/i, "").trim();
        var msg = cleanNotes || "优化了校规文件库与公文阅读排版，提升整体界面视觉与操作流畅度。";
        if (typeof window.ui_confirm === "function") {
          window.ui_confirm(msg, {
            title: "发现新版本 v" + versionName,
            sub: "推荐更新以获得更佳阅读与使用体验",
            okText: "立即更新",
            cancelText: "稍后再说",
            danger: false
          }).then(function (ok) {
            if (ok && window.AndroidBridge && window.AndroidBridge.startAppUpdate) {
              window.AndroidBridge.startAppUpdate(apkUrl, versionName);
            }
          });
        }
      };

      var safeVer = String(versionName || "").replace(/[^0-9A-Za-z._-]/g, "");
      var sideBottom = document.querySelector("#sidebar .sidebottom");
      if (sideBottom && !document.getElementById("appSideUpdateBtn")) {
        var ubtn = document.createElement("button");
        ubtn.type = "button";
        ubtn.id = "appSideUpdateBtn";
        ubtn.title = "点击更新到 v" + safeVer;
        ubtn.innerHTML = '<svg class="ico" aria-hidden="true"><use href="#i-download"/></svg><span></span><i class="update-dot"></i>';
        ubtn.querySelector("span").textContent = "新版本 v" + safeVer;
        ubtn.onclick = openUpdateDialog;
        sideBottom.insertBefore(ubtn, sideBottom.firstChild);
      }

      if (!document.getElementById("appUpdateBanner")) {
        var bar = document.createElement("div");
        bar.id = "appUpdateBanner";
        bar.className = "app-update-banner";
        bar.innerHTML =
          '<span class="app-update-banner-txt"></span>' +
          '<div class="app-update-banner-actions">' +
          '<button type="button" class="app-update-go">查看更新</button>' +
          '<button type="button" class="app-update-close" aria-label="关闭">×</button>' +
          '</div>';
        bar.querySelector(".app-update-banner-txt").textContent = "发现新版本 v" + safeVer;
        document.body.appendChild(bar);
        bar.querySelector(".app-update-go").onclick = function () {
          bar.classList.remove("show");
          openUpdateDialog();
        };
        bar.querySelector(".app-update-close").onclick = function () {
          bar.classList.remove("show");
        };
        setTimeout(function () { bar.classList.add("show"); }, 80);
        setTimeout(function () { bar.classList.remove("show"); }, 5200);
      }
    } catch (e) {}
  };

  window.__onAppFileReady = function (title, msg) {
    try {
      if (typeof window.ui_confirm === "function") {
        window.ui_confirm(msg || "文件已保存到手机「下载/Download」目录，是否立即打开查看？", {
          title: title || "文件已就绪",
          okText: "立即打开",
          danger: false
        }).then(function (ok) {
          if (ok && window.AndroidBridge && window.AndroidBridge.openLastReadyFile) {
            window.AndroidBridge.openLastReadyFile();
          }
        });
      }
    } catch (e) {}
  };


  (function injectGeminiUiStyle() {
    if (document.getElementById("xzGeminiUiStyle")) return;
    var st = document.createElement("style");
    st.id = "xzGeminiUiStyle";
    st.textContent = ""
      + ".app-ptr-bar{position:fixed;top:calc(76px + env(safe-area-inset-top,0px));left:50%;width:38px;height:38px;padding:0;border-radius:50%;background:var(--card,#fff);border:1px solid var(--line,#e2e8f0);box-shadow:0 4px 16px rgba(15,23,42,.12);display:flex;align-items:center;justify-content:center;z-index:1200;opacity:0;pointer-events:none;transform:translate(-50%,-120px) scale(.82);transition:transform .22s cubic-bezier(.22,1,.36,1),opacity .18s ease;}"
      + ".app-ptr-bar.visible{opacity:1;}"
      + ".app-ptr-bar.is-pulling{transition:none;}"
      + ".app-ptr-bar svg{width:20px;height:20px;display:block;color:var(--blue,#155eef);transition:transform .1s linear;}"
      + ".app-ptr-bar.is-spinning svg{animation:xzPtrSpin .75s linear infinite;}"
      + "@keyframes xzPtrSpin{to{transform:rotate(360deg);}}"
      + ".toast-ico{width:18px;height:18px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;font-size:11px;font-weight:700;}"
      + ".toast-ico.ok{background:#dcfce7;color:#15803d;}"
      + ".toast-ico.warn{background:#fee2e2;color:#dc2626;}"
      + ".toast-ico.info{background:#dbeafe;color:#1d4ed8;}"
      + "html.dark .toast-ico.ok{background:rgba(34,197,94,.18);color:#4ade80;}"
      + "html.dark .toast-ico.warn{background:rgba(239,68,68,.18);color:#f87171;}"
      + "html.dark .toast-ico.info{background:rgba(59,130,246,.2);color:#60a5fa;}";
    (document.head || document.documentElement).appendChild(st);
  })();

  // 不持久化密码，也不自动重放写请求。过期时由应用统一处理。
  window.xzStoreSession = function (username, token) {
    if (!token) {
      try { localStorage.removeItem(CRED_KEY); localStorage.removeItem("xz_token"); } catch {}
      setCookie(CRED_KEY, "", -1);
      setCookie("xz_token_bak", "", -1);
      try { window.AndroidBridge?.clearAuthData?.(); } catch {}
      return;
    }
    saveCredEverywhere({ username: username || "", token: token });
  };
  function setupRememberUI() {
    const old = loadCredFromAny();
    if (old?.username && document.getElementById("username")) document.getElementById("username").value = old.username;
    if (old && ("password" in old || "remember" in old)) {
      window.xzStoreSession(old.username, localStorage.getItem("xz_token") || "");
    }
  }

  // ---------------------------------------------------------
  // 1. 拦截并增强 Blob 文件下载（有界缓存 + 自动回收，避免 WebView 内存泄漏）
  // ---------------------------------------------------------
  var BLOB_STORE_MAX = 16;
  var BLOB_TTL_MS = 60000;
  var blobStore = new Map();
  var origCreateObjectURL = URL.createObjectURL.bind(URL);
  var origRevokeObjectURL = typeof URL.revokeObjectURL === "function" ? URL.revokeObjectURL.bind(URL) : function () {};
  function dropBlobEntry(url) {
    var entry = blobStore.get(url);
    if (!entry) return;
    clearTimeout(entry.timer);
    blobStore.delete(url);
  }
  URL.createObjectURL = function (blob) {
    var url = origCreateObjectURL(blob);
    if (blob instanceof Blob) {
      while (blobStore.size >= BLOB_STORE_MAX) {
        var oldestUrl = blobStore.keys().next().value;
        dropBlobEntry(oldestUrl);
        try { origRevokeObjectURL(oldestUrl); } catch (e) {}
      }
      var timer = setTimeout(function () {
        dropBlobEntry(url);
        try { origRevokeObjectURL(url); } catch (e) {}
      }, BLOB_TTL_MS);
      blobStore.set(url, { blob: blob, timer: timer });
    }
    return url;
  };
  URL.revokeObjectURL = function (url) {
    dropBlobEntry(url);
    return origRevokeObjectURL(url);
  };

  var origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    var href = this.getAttribute("href") || this.href || "";
    var downloadName = this.getAttribute("download") || ("校务智理导出文件_" + new Date().toISOString().slice(0, 10) + ".txt");
    if (isAndroidApp && window.AndroidBridge && href.indexOf("blob:") === 0) {
      var rec = blobStore.get(href);
      var blob = rec && rec.blob;
      if (blob) {
        var reader = new FileReader();
        reader.onloadend = function () {
          try {
            var base64data = String(reader.result || "");
            var commaIdx = base64data.indexOf(",");
            if (commaIdx !== -1) base64data = base64data.slice(commaIdx + 1);
            window.AndroidBridge.saveBase64File(base64data, downloadName, blob.type || "text/plain;charset=utf-8");
          } catch (e) {
            console.error("AndroidBridge saveBase64File failed:", e);
          } finally {
            dropBlobEntry(href);
            try { origRevokeObjectURL(href); } catch (e2) {}
          }
        };
        reader.readAsDataURL(blob);
        return;
      }
    }
    return origClick.apply(this, arguments);
  };

  // ---------------------------------------------------------
  // 2. 安卓物理返回键 / 全面屏侧滑返回智能处理
  // ---------------------------------------------------------
  window.__onAndroidBack = window.__xiaowuHandleBack = function () {
    try {
      var openDialogs = document.querySelectorAll("dialog[open]");
      if (openDialogs && openDialogs.length > 0) {
        openDialogs[openDialogs.length - 1].close();
        return "handled";
      }
      var sidebar = document.getElementById("sidebar");
      if (sidebar && sidebar.classList.contains("open")) {
        sidebar.classList.remove("open");
        return "handled";
      }
      var authSec = document.getElementById("auth");
      var isLoggedIn = authSec && authSec.classList.contains("hide");
      var homePage = document.getElementById("homePage");
      if (isLoggedIn && homePage && homePage.classList.contains("hide")) {
        var homeNav = document.querySelector('.nav[data-page="home"]');
        if (homeNav) {
          homeNav.click();
          return "handled";
        }
      }
    } catch (e) {}
    return "exit";
  };

  // ---------------------------------------------------------
  // 3. 状态栏主题同步
  // ---------------------------------------------------------
  function syncNativeTheme() {
    if (isAndroidApp && window.AndroidBridge && window.AndroidBridge.syncTheme) {
      var isBooting = document.documentElement.classList.contains("app-booting");
      var authEl = document.getElementById("auth");
      var onAuth = !isBooting && authEl ? !authEl.classList.contains("hide") : false;
      var isDark = document.documentElement.classList.contains("dark") || localStorage.getItem("xz_theme") === "dark";
      try {
        // 保存的主题必须只跟随真实深浅色；登录页蓝色满幅只影响状态栏图标反白，不能把“深色偏好”写进原生
        if (typeof window.AndroidBridge.syncThemeWithBars === "function") {
          window.AndroidBridge.syncThemeWithBars(!!isDark, !!(onAuth || isDark));
        } else {
          window.AndroidBridge.syncTheme(!!(onAuth || isDark));
        }
      } catch (e) {}
    }
  }

  // ---------------------------------------------------------
  // 4. 严格仅在移动端浏览器显示“下载安卓端应用 (.apk)”按钮，电脑端绝不显示
  // ---------------------------------------------------------
  function isMobileBrowser() {
    var ua = navigator.userAgent || "";
    // 明确排除所有 Windows / Mac / 桌面 Linux 电脑（防止触屏笔记本或分屏窄窗口误判）
    if (/Windows NT|Win64|WOW64|Macintosh|Mac OS X|CrOS|Linux x86_64/i.test(ua) && !/Android|HarmonyOS/i.test(ua)) {
      return false;
    }
    return /Android|HarmonyOS|iPhone|iPad|iPod|Mobile/i.test(ua);
  }

  function handleApkClick(e) {
    var ua = navigator.userAgent || "";
    if (/MicroMessenger|QQ\//i.test(ua)) {
      e.preventDefault();
      alert("微信/QQ 内置浏览器不支持直接下载安装包，请点击右上角「···」选择「在浏览器中打开」后再下载安装。");
      return false;
    }
    return true;
  }

  function updateInstallButtons() {
    if (isAndroidApp) return;
    if (!isMobileBrowser()) return;
    if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return;

    var authForm = document.getElementById("authForm");
    if (authForm && !document.getElementById("downloadAppBtnAuth")) {
      var btn = document.createElement("a");
      btn.id = "downloadAppBtnAuth";
      btn.href = "/xiaowu-zhili.apk?v=" + Date.now();
      btn.setAttribute("download", "校务智理.apk");
      btn.className = "demo-login-link";
      btn.style.cssText = "display:inline-flex;align-items:center;justify-content:center;gap:5px;color:var(--blue);font-size:13px;font-weight:600;font-family:inherit;text-decoration:none;";
      btn.innerHTML = '<svg class="ico" style="width:14px;height:14px;" aria-hidden="true"><use href="#i-download"/></svg><span>下载安卓端应用</span>';
      btn.onclick = handleApkClick;
      var hint = authForm.querySelector(".hint");
      if (hint) {
        authForm.insertBefore(btn, hint);
      } else {
        authForm.appendChild(btn);
      }
    }

    var sideBottom = document.querySelector("#sidebar .sidebottom");
    if (sideBottom && !document.getElementById("downloadAppBtnSide")) {
      var sbtn = document.createElement("a");
      sbtn.id = "downloadAppBtnSide";
      sbtn.href = "/xiaowu-zhili.apk?v=" + Date.now();
      sbtn.setAttribute("download", "校务智理.apk");
      sbtn.style.cssText = "display:flex;align-items:center;gap:8px;padding:9px 14px;border-radius:var(--radius-sm);color:var(--muted);font-weight:600;min-height:38px;font-size:13px;font-family:inherit;text-decoration:none;text-align:left;box-sizing:border-box;width:100%;";
      sbtn.innerHTML = '<svg class="ico" style="width:15px;height:15px;opacity:.75;" aria-hidden="true"><use href="#i-download"/></svg>下载安卓端应用';
      sbtn.onclick = handleApkClick;
      sideBottom.insertBefore(sbtn, sideBottom.firstChild);
    }
  }

  function onDomReady() {
    setupRememberUI();
    syncNativeTheme();
    window.addEventListener("xz-theme-sync", function () {
      setTimeout(syncNativeTheme, 10);
    });
    if (!isAndroidApp) {
      updateInstallButtons();
    }
  }

  // 缓存策略统一：Android WebView 仅使用单一 HTTP 磁盘缓存 + SWR 本地快照（避免与 SW 双重写入竞争及架空破缓存重试），
  // 并主动注销旧版 1.045/1.046 在 WebView 中遗留的 Service Worker 与旧缓存；普通 HTTPS 浏览器继续启用 SW。
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    if (isAndroidApp) {
      try {
        navigator.serviceWorker.getRegistrations().then(function (regs) {
          regs.forEach(function (r) { try { r.unregister(); } catch (e) {} });
        }).catch(function () {});
        if (window.caches && caches.keys) {
          caches.keys().then(function (keys) {
            keys.forEach(function (k) {
              if (k.indexOf("xiaowu-zhili-") === 0) caches.delete(k).catch(function () {});
            });
          }).catch(function () {});
        }
      } catch (e) {}
    } else {
      window.addEventListener("load", function () {
        navigator.serviceWorker.register("/sw.js").catch(function () {});
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", onDomReady);
  } else {
    onDomReady();
  }
})();
