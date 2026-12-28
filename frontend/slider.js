/* =========================================================
   slider.js · 分段滑块引擎（唯一实现）
   主站 app.js 与自习室 sd-app.js 都通过 window.XZSlider.bind 绑定；
   滑块是唯一的选中表面，负责测量、落位、按压与动画。
   生命周期（返修 2）：
   - bind() 返回 { destroy, sync, container }，并挂在 container.__xzSlider；
   - destroy() 解除全部监听、断开 MutationObserver / ResizeObserver、
     取消待执行动画帧、从同步表移除；
   - 全局只注册一个 window resize；syncAll() 先回收已脱离文档的容器（防泄漏）；
   - 同一个容器重复 bind 返回既有句柄（dataset 防重保持兼容）。
   ========================================================= */
(function init_xz_slider_engine() {
  if (window.XZSlider) return;
  const handles = new Set();
  const reduceMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  let resizeBound = false;
  function ensureResize() {
    if (resizeBound) return;
    resizeBound = true;
    window.addEventListener('resize', () => { syncAll(true); }, { passive: true });
  }

  function bindSlider(container, itemSel, activeSel, pillVariant) {
    if (!container) return null;
    if (container.__xzSlider) return container.__xzSlider;
    container.dataset.lgSlideBound = "1";
    container.classList.add("lg-slide-host");

    const ensurePill = () => {
      let pill = container.querySelector(":scope > .lg-slide-pill");
      if (!pill) {
        pill = document.createElement("span");
        pill.className = "lg-slide-pill " + pillVariant;
        pill.setAttribute("aria-hidden", "true");
        pill.dataset.glass = "3"; // 选中块 = L3 上凸材质
        container.insertBefore(pill, container.firstChild);
      }
      return pill;
    };

    let rafId = 0;
    let isInternal = false;
    let pressingActive = false;
    let lastClickAt = 0;
    let wasHidden = container.offsetWidth === 0 || container.offsetHeight === 0;

    const applyTransform = (pill, x, y, press) => {
      pill.style.transform = press
        ? `translate3d(${x}px, ${y}px, 0) scale3d(0.965, 0.965, 1)`
        : `translate3d(${x}px, ${y}px, 0)`;
    };

    const snapPill = (pill, x, y, w, h) => {
      pill.style.transition = "none";
      pill.style.width = w + "px";
      pill.style.height = h + "px";
      applyTransform(pill, x, y, false);
      pill.classList.add("is-ready");
      void pill.offsetWidth;
      pill.style.transition = "";
    };

    const syncNow = (instant) => {
      isInternal = true;
      try {
        const pill = ensurePill();
        const items = container.querySelectorAll(itemSel);
        items.forEach(el => {
          el.classList.add("lg-slide-item");
          el.classList.remove("lg-slide-active-clean");
        });
        const active = container.querySelector(activeSel);
        if (!active || active.offsetWidth === 0 || active.offsetHeight === 0) {
          wasHidden = true;
          pill.classList.remove("is-ready", "is-pressing");
          return;
        }
        active.classList.add("lg-slide-active-clean");
        const x = active.offsetLeft;
        const y = active.offsetTop;
        const w = active.offsetWidth;
        const h = active.offsetHeight;

        const isBrandNewPill = !pill.classList.contains("is-ready") || pill.style.width === "";
        const justClicked = (Date.now() - lastClickAt) < 600;
        const hasPrev = container.dataset.lgPrevW !== undefined;
        const prevX = Number(container.dataset.lgPrevX || x);
        const prevY = Number(container.dataset.lgPrevY || y);
        const prevW = Number(container.dataset.lgPrevW || w);
        const prevH = Number(container.dataset.lgPrevH || h);
        const moved = hasPrev && (prevX !== x || prevY !== y || prevW !== w || prevH !== h);

        // 1. 容器刚从隐藏切为显示、或未曾发生点击而重绘时：瞬时落位，绝不从 (0,0) 弹飞
        if (instant || wasHidden || (isBrandNewPill && (!justClicked || !hasPrev))) {
          wasHidden = false;
          snapPill(pill, x, y, w, h);
        } else if (isBrandNewPill && justClicked && moved) {
          // 2. 点击触发 innerHTML 重绘：先瞬移旧坐标，下一帧丝滑滑向新坐标
          wasHidden = false;
          snapPill(pill, prevX, prevY, prevW, prevH);
          requestAnimationFrame(() => {
            if (!container.isConnected) return;
            pill.style.width = w + "px";
            pill.style.height = h + "px";
            applyTransform(pill, x, y, false);
          });
        } else {
          // 3. 常规切换：同帧 GPU 滑动；减少动画时直接落位
          wasHidden = false;
          if (reduceMotion()) {
            snapPill(pill, x, y, w, h);
          } else {
            if (pill.style.width !== w + "px") pill.style.width = w + "px";
            if (pill.style.height !== h + "px") pill.style.height = h + "px";
            applyTransform(pill, x, y, pressingActive && active.classList.contains("is-pressing"));
            pill.classList.add("is-ready");
          }
        }

        container.dataset.lgPrevX = String(x);
        container.dataset.lgPrevY = String(y);
        container.dataset.lgPrevW = String(w);
        container.dataset.lgPrevH = String(h);
      } finally {
        queueMicrotask(() => { isInternal = false; });
      }
    };

    const sync = (instant, immediate) => {
      if (!container.isConnected) return;
      cancelAnimationFrame(rafId);
      if (immediate) {
        syncNow(instant);
      } else {
        rafId = requestAnimationFrame(() => { if (container.isConnected) syncNow(instant); });
      }
    };

    const clearPress = () => {
      if (!pressingActive) return;
      pressingActive = false;
      container.querySelectorAll(".lg-slide-item.is-pressing").forEach(el => el.classList.remove("is-pressing"));
      const pill = container.querySelector(":scope > .lg-slide-pill");
      if (pill) {
        pill.classList.remove("is-pressing");
        const x = Number(container.dataset.lgPrevX || 0);
        const y = Number(container.dataset.lgPrevY || 0);
        if (container.dataset.lgPrevW !== undefined) applyTransform(pill, x, y, false);
      }
    };

    const onPointerDown = (e) => {
      const item = e.target && e.target.closest ? e.target.closest(itemSel) : null;
      if (!item || !container.contains(item)) return;
      lastClickAt = Date.now();
      pressingActive = true;
      item.classList.add("is-pressing");
      const active = container.querySelector(activeSel);
      const pill = container.querySelector(":scope > .lg-slide-pill");
      if (pill && active === item && container.dataset.lgPrevW !== undefined) {
        pill.classList.add("is-pressing");
        applyTransform(pill, Number(container.dataset.lgPrevX || 0), Number(container.dataset.lgPrevY || 0), true);
      }
    };
    const onClick = () => {
      lastClickAt = Date.now();
      clearPress();
      queueMicrotask(() => sync(false, true));
    };

    container.addEventListener("pointerdown", onPointerDown, { passive: true });
    container.addEventListener("pointerup", clearPress, { passive: true });
    container.addEventListener("pointercancel", clearPress, { passive: true });
    container.addEventListener("pointerleave", clearPress, { passive: true });
    container.addEventListener("click", onClick, { passive: true });

    const mo = new MutationObserver(() => {
      if (!isInternal) sync(false, false);
    });
    mo.observe(container, { attributes: true, childList: true, subtree: true, attributeFilter: ["class"] });

    let ro = null;
    if (window.ResizeObserver) {
      let lastCW = container.clientWidth, lastCH = container.clientHeight;
      ro = new ResizeObserver(() => {
        const cw = container.clientWidth, ch = container.clientHeight;
        if (cw !== lastCW || ch !== lastCH) {
          lastCW = cw;
          lastCH = ch;
          sync(true, false);
        }
      });
      ro.observe(container);
    }

    const handle = {
      container,
      sync,
      destroy() {
        if (!handles.has(handle)) return;
        handles.delete(handle);
        cancelAnimationFrame(rafId);
        mo.disconnect();
        if (ro) ro.disconnect();
        container.removeEventListener("pointerdown", onPointerDown);
        container.removeEventListener("pointerup", clearPress);
        container.removeEventListener("pointercancel", clearPress);
        container.removeEventListener("pointerleave", clearPress);
        container.removeEventListener("click", onClick);
        delete container.dataset.lgSlideBound;
        delete container.__xzSlider;
        container.classList.remove("lg-slide-host");
      }
    };
    handles.add(handle);
    container.__xzSlider = handle;
    ensureResize();

    sync(true, true);
    return handle;
  }

  function prune() {
    for (const h of [...handles]) {
      if (!h.container.isConnected) h.destroy();
    }
  }

  /** 销毁 root 内（含自身）已绑定的全部滑块 —— 重建某块 DOM 前调用，避免旧观察器/回调滞留 */
  function destroyWithin(root) {
    if (!root) return;
    for (const h of [...handles]) {
      if (h.container === root || root.contains(h.container)) h.destroy();
    }
  }

  function syncAll(instant) {
    prune();
    for (const h of [...handles]) {
      try { h.sync(instant === true, false); } catch (e) {}
    }
  }

  window.XZSlider = {
    bind: bindSlider,
    syncAll: () => syncAll(false),
    prune,
    destroyWithin,
    _handles: handles
  };
  // 旧调用入口：主站既有代码与自习室沿用
  window.sync_nav_sliders = window.XZSlider.syncAll;
  window.bind_nav_slider = bindSlider;
})();
