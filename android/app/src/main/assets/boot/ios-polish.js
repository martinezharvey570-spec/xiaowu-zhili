/**
 * iOS 风格微交互增强（无额外模糊/无布局重排）：
 * 1) 页面滚动时给顶栏/底栏加柔和边缘投影（scroll edge）
 * 2) 统计数字更新时弹性弹入（不改写数字文本，避免闪烁/测试抖动）
 * 3) 底部标签、分段按钮、侧栏菜单点击时触发轻触觉反馈（如原生桥可用）
 */
(function () {
  if (window.__xzIosPolishInstalled) return;
  window.__xzIosPolishInstalled = true;

  // 1) 滚动边缘投影
  var scrollScheduled = false;
  function applyScrollState() {
    scrollScheduled = false;
    try {
      document.body.classList.toggle("xz-scrolled", (window.scrollY || document.documentElement.scrollTop || 0) > 8);
    } catch (e) {}
  }
  window.addEventListener("scroll", function () {
    if (scrollScheduled) return;
    scrollScheduled = true;
    (window.requestAnimationFrame || function (fn) { setTimeout(fn, 16); })(applyScrollState);
  }, { passive: true });

  // 2) 统计数字弹入
  function popNumber(el) {
    if (!el || el.nodeType !== 1) return;
    var text = (el.textContent || "").trim();
    if (!/^\d+$/.test(text)) return;
    el.classList.remove("xz-num-pop");
    // 强制重启动画（仅读取一次布局，元素很少）
    void el.offsetWidth;
    el.classList.add("xz-num-pop");
    clearTimeout(el.__xzNumTimer);
    el.__xzNumTimer = setTimeout(function () { el.classList.remove("xz-num-pop"); }, 420);
  }
  function observeNumbers() {
    var els = document.querySelectorAll("#statNotices, #statPending, #statDone, #statKnowledge, .stats article b");
    if (!els.length || typeof MutationObserver === "undefined") return;
    var mo = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var t = muts[i].target;
        if (t && t.nodeType === 1) popNumber(t);
      }
    });
    els.forEach(function (el) { mo.observe(el, { childList: true, characterData: true, subtree: true }); });
  }

  // 3) 轻触觉反馈（AndroidBridge.haptic 已存在则调用）
  function haptic(kind) {
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.haptic === "function") window.AndroidBridge.haptic(kind || "light");
    } catch (e) {}
  }
  function bindHaptics() {
    document.addEventListener("click", function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest(".mobile-tabbar .tab-item, .pill-btn, #sidebar .nav, .mobile-tabbar .tab-item *")) {
        haptic("light");
      }
      // SF Symbols 风格图标弹性反馈
      var host = t.closest(".nav, .tab-item, .pill-btn, .quick, .clickable-card, .link, .icon-btn, .outline, .primary");
      var ico = host && host.querySelector ? host.querySelector("svg, .ico") : null;
      if (ico) {
        ico.classList.remove("xz-icon-bounce");
        void ico.offsetWidth;
        ico.classList.add("xz-icon-bounce");
        clearTimeout(ico.__xzIconTimer);
        ico.__xzIconTimer = setTimeout(function () { ico.classList.remove("xz-icon-bounce"); }, 480);
      }
    }, { passive: true });
  }

  function init() {
    applyScrollState();
    observeNumbers();
    bindHaptics();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
