/* =========================================================
   slider.js · 分段滑块引擎（唯一实现，主站 + 自习室 iframe 同源共享）
   生命周期（第三轮）：
   - bind(container, itemSel, activeSel, pillVariant) 返回 { container, sync, destroy, config }，
     并挂在 container.__xzSlider；
   - 同容器同配置重复 bind 直接返回既有句柄（每组最多一枚滑块、一套监听）；
     同容器换配置 bind 先完整 destroy 旧实例再重建；
   - destroy() 回收全部帧、监听、MutationObserver / ResizeObserver、滑块节点、
     .lg-slide-* 类与 dataset 记录，容器恢复未绑定态（由 controls.css 回退呈现选中项）；
   - 全局只注册一个 window resize；syncAll() 先回收已脱离文档的容器；
   - 减少动画：不播放位移/按压缩放，直接落位，选中信息仍由 L3 滑块呈现；
   - 无脚本/脚本失效：不生成滑块，controls.css 的 :not(.lg-slide-host) 回退保留清晰选中态。
   ========================================================= */
(function init_xz_slider_engine() {
  if (window.XZSlider) return;
  const handles = new Set();
  const reduceMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  let resizeBound = false;
  function ensureResize() {
    if (resizeBound) return;
    resizeBound = true;
    window.addEventListener("resize", () => { syncAll(true); }, { passive: true });
  }

  function bindSlider(container, itemSel, activeSel, pillVariant) {
    if (!container || typeof itemSel !== "string" || typeof activeSel !== "string") return null;
    const variant = typeof pillVariant === "string" && pillVariant ? pillVariant : "is-blue";
    const config = { itemSel, activeSel, pillVariant: variant };

    const existing = container.__xzSlider;
    if (existing) {
      if (existing.config && existing.config.itemSel === itemSel &&
          existing.config.activeSel === activeSel && existing.config.pillVariant === variant) {
        return existing;
      }
      // 重绑前先回收旧实例，避免旧观察器 / 回调 / 旧幻灯片残留
      existing.destroy();
    }

    let destroyed = false;
    const pendingRafs = new Set();
    const raf = (fn) => {
      const id = requestAnimationFrame((t) => {
        pendingRafs.delete(id);
        if (!destroyed && container.isConnected) fn(t);
      });
      pendingRafs.add(id);
      return id;
    };
    const cancelRafs = () => {
      pendingRafs.forEach((id) => cancelAnimationFrame(id));
      pendingRafs.clear();
    };

    // 清理历史遗留的多余滑块，保证每组最多一枚
    container.querySelectorAll(":scope > .lg-slide-pill").forEach((el, i) => { if (i > 0) el.remove(); });

    container.dataset.lgSlideBound = "1";
    container.classList.add("lg-slide-host");

    const pillClass = "lg-slide-pill " + variant;
    const ensurePill = () => {
      let pill = container.querySelector(":scope > .lg-slide-pill");
      if (!pill) {
        pill = document.createElement("span");
        pill.setAttribute("aria-hidden", "true");
        container.insertBefore(pill, container.firstChild);
      }
      if (pill.className !== pillClass) pill.className = pillClass;
      pill.dataset.glass = "3"; // 选中块 = L3（配色由变体取 pearl 主行动/珍珠变量）
      if (pill.getAttribute("aria-hidden") !== "true") pill.setAttribute("aria-hidden", "true");
      return pill;
    };

    let isInternal = false;
    let pressingActive = false;
    let lastClickAt = 0;
    let wasHidden = container.offsetWidth === 0 || container.offsetHeight === 0;

    const applyTransform = (pill, x, y, press) => {
      const pressed = press && !reduceMotion();
      pill.style.transform = pressed
        ? `translate3d(${x}px, ${y}px, 0) scale3d(0.965, 0.965, 1)`
        : `translate3d(${x}px, ${y}px, 0)`;
    };

    const snapPill = (pill, x, y, w, h) => {
      pill.style.transition = "none";
      pill.style.width = w + "px";
      pill.style.height = h + "px";
      applyTransform(pill, x, y, false);
      pill.classList.add("is-ready");
      void pill.offsetWidth; // 强制重排后再恢复过渡：只落位，不播放
      pill.style.transition = "";
    };

    const syncNow = (instant) => {
      if (destroyed || !container.isConnected) return;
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

        // 1. 首次显示 / 从隐藏恢复 / 非点击重绘：瞬时落位，绝不从 (0,0) 弹飞
        if (instant || wasHidden || reduceMotion() || (isBrandNewPill && (!justClicked || !hasPrev))) {
          wasHidden = false;
          snapPill(pill, x, y, w, h);
        } else if (isBrandNewPill && justClicked && moved) {
          // 2. 点击触发 innerHTML 重绘：先瞬移旧坐标，下一帧滑向新坐标
          wasHidden = false;
          snapPill(pill, prevX, prevY, prevW, prevH);
          raf(() => {
            pill.style.width = w + "px";
            pill.style.height = h + "px";
            applyTransform(pill, x, y, false);
          });
        } else {
          // 3. 常规切换：同帧 GPU 滑动
          wasHidden = false;
          if (pill.style.width !== w + "px") pill.style.width = w + "px";
          if (pill.style.height !== h + "px") pill.style.height = h + "px";
          applyTransform(pill, x, y, pressingActive && active.classList.contains("is-pressing"));
          pill.classList.add("is-ready");
        }

        container.dataset.lgPrevX = String(x);
        container.dataset.lgPrevY = String(y);
        container.dataset.lgPrevW = String(w);
        container.dataset.lgPrevH = String(h);
      } catch (e) {
        /* 选择器无匹配或节点已移除：保持未绑定/隐藏，不抛到业务代码 */
      } finally {
        queueMicrotask(() => { isInternal = false; });
      }
    };

    const sync = (instant, immediate) => {
      if (destroyed || !container.isConnected) return;
      cancelRafs();
      if (immediate) syncNow(instant);
      else raf(() => syncNow(instant));
    };

    const clearPress = () => {
      if (!pressingActive) return;
      pressingActive = false;
      container.querySelectorAll(".lg-slide-item.is-pressing").forEach(el => el.classList.remove("is-pressing"));
      const pill = container.querySelector(":scope > .lg-slide-pill");
      if (pill) {
        pill.classList.remove("is-pressing");
        if (container.dataset.lgPrevW !== undefined) {
          applyTransform(pill, Number(container.dataset.lgPrevX || 0), Number(container.dataset.lgPrevY || 0), false);
        }
      }
    };

    const onPointerDown = (e) => {
      if (destroyed) return;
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
      if (destroyed) return;
      lastClickAt = Date.now();
      clearPress();
      queueMicrotask(() => { if (!destroyed) sync(false, true); });
    };

    container.addEventListener("pointerdown", onPointerDown, { passive: true });
    container.addEventListener("pointerup", clearPress, { passive: true });
    container.addEventListener("pointercancel", clearPress, { passive: true });
    container.addEventListener("pointerleave", clearPress, { passive: true });
    container.addEventListener("click", onClick, { passive: true });

    const mo = new MutationObserver(() => {
      if (!isInternal && !destroyed) sync(false, false);
    });
    mo.observe(container, { attributes: true, childList: true, subtree: true, attributeFilter: ["class"] });

    let ro = null;
    if (window.ResizeObserver) {
      let lastCW = container.clientWidth, lastCH = container.clientHeight;
      ro = new ResizeObserver(() => {
        if (destroyed) return;
        const cw = container.clientWidth, ch = container.clientHeight;
        if (cw !== lastCW || ch !== lastCH) {
          lastCW = cw;
          lastCH = ch;
          sync(true, false);
        }
      });
      ro.observe(container);
    }

    // 字体加载完成后直接落位一次（文字宽度变化后不再滑偏）
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => { if (!destroyed) sync(true, false); }).catch(() => {});
    }

    const handle = {
      container,
      config,
      sync,
      destroy() {
        if (destroyed) return;
        destroyed = true;
        handles.delete(handle);
        cancelRafs();
        mo.disconnect();
        if (ro) ro.disconnect();
        container.removeEventListener("pointerdown", onPointerDown);
        container.removeEventListener("pointerup", clearPress);
        container.removeEventListener("pointercancel", clearPress);
        container.removeEventListener("pointerleave", clearPress);
        container.removeEventListener("click", onClick);
        container.querySelectorAll(":scope > .lg-slide-pill").forEach((el) => el.remove());
        container.querySelectorAll(".lg-slide-item, .is-pressing, .lg-slide-active-clean").forEach((el) => {
          el.classList.remove("lg-slide-item", "is-pressing", "lg-slide-active-clean");
        });
        delete container.dataset.lgSlideBound;
        delete container.dataset.lgPrevX;
        delete container.dataset.lgPrevY;
        delete container.dataset.lgPrevW;
        delete container.dataset.lgPrevH;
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
