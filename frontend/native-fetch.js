/**
 * 安卓 WebView 原生网络桥接：在 App 内用 AndroidBridge.nativeFetchAsync（原生 HttpURLConnection，异步回调）
 * 替代 WebView 自带网络栈的 window.fetch，绕开个别 ROM/WebView 版本 DNS 解析失败的问题。
 * 异步回调保证 JS 线程不被阻塞；普通浏览器无 AndroidBridge 时完全透明、不生效。
 * 主页面负责安装桥接；同源 iframe（学业自习室）复用父页面的桥接能力。
 */
(function () {
  var AB = null;
  try { AB = window.AndroidBridge || null; } catch (e) { AB = null; }
  var isMain = window.parent === window;
  var parentCall = null;
  try { parentCall = (!isMain && window.parent && typeof window.parent.__xzNativeFetchCall === "function") ? window.parent.__xzNativeFetchCall : null; } catch (e) { parentCall = null; }

  function abortErr() {
    try { return new DOMException("The operation was aborted.", "AbortError"); }
    catch (e) { var err = new Error("Aborted"); err.name = "AbortError"; return err; }
  }
  function headersToObject(h) {
    var out = {};
    if (!h) return out;
    try {
      if (typeof Headers !== "undefined" && h instanceof Headers) {
        h.forEach(function (v, k) { out[k] = v; });
      } else if (Array.isArray(h)) {
        h.forEach(function (pair) { if (pair && pair.length >= 2) out[String(pair[0])] = String(pair[1]); });
      } else if (typeof h.forEach === "function" && typeof h.get === "function") {
        h.forEach(function (v, k) { out[k] = v; });
      } else if (typeof h === "object") {
        for (var k in h) if (Object.prototype.hasOwnProperty.call(h, k)) out[k] = String(h[k]);
      }
    } catch (e) {}
    return out;
  }
  function makeResponse(data, url) {
    var status = Number(data && data.status) || 0;
    var hdr = (data && data.headers) || {};
    var text = data && data.body != null ? String(data.body) : "";
    var raw = null;
    function bytes() {
      if (raw) return raw;
      try { raw = new TextEncoder().encode(text); }
      catch (e) {
        raw = new Uint8Array(text.length);
        for (var i = 0; i < text.length; i++) raw[i] = text.charCodeAt(i) & 255;
      }
      return raw;
    }
    var headersObj = {
      get: function (k) {
        k = String(k).toLowerCase();
        for (var x in hdr) if (Object.prototype.hasOwnProperty.call(hdr, x) && x.toLowerCase() === k) return hdr[x];
        return null;
      },
      has: function (k) { return this.get(k) !== null; },
      forEach: function (cb, thisArg) {
        for (var x in hdr) if (Object.prototype.hasOwnProperty.call(hdr, x)) cb.call(thisArg, hdr[x], x.toLowerCase(), headersObj);
      },
      entries: function () {
        var arr = [];
        for (var x in hdr) if (Object.prototype.hasOwnProperty.call(hdr, x)) arr.push([x.toLowerCase(), hdr[x]]);
        return arr[Symbol.iterator]();
      },
      keys: function () { return this.entries(); }
    };
    var resp = {
      ok: status >= 200 && status < 300,
      status: status,
      statusText: (data && data.statusText) || "",
      url: url || "",
      headers: headersObj,
      text: function () { return Promise.resolve(text); },
      json: function () { return Promise.resolve().then(function () { return JSON.parse(text); }); },
      arrayBuffer: function () { var b = bytes(); return Promise.resolve(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); },
      blob: function () { return Promise.resolve(new Blob([bytes()])); },
      clone: function () { return makeResponse(data, url); }
    };
    if (typeof ReadableStream !== "undefined") {
      resp.body = new ReadableStream({
        start: function (controller) {
          var b = bytes();
          if (b.length) controller.enqueue(b);
          controller.close();
        }
      });
    }
    return resp;
  }

  var installedFlag = "__xzNativeFetchInstalled";
  function install(targetWin, callFn) {
    if (targetWin[installedFlag]) return;
    targetWin[installedFlag] = true;
    var origFetch = typeof targetWin.fetch === "function" ? targetWin.fetch.bind(targetWin) : null;
    targetWin.fetch = function (input, init) {
      init = init || {};
      var url = "";
      var method = init.method || "";
      var hdrs = headersToObject(init.headers);
      var body = init.body;
      if (typeof input === "string") {
        url = input;
      } else if (input && typeof input.url === "string") {
        url = input.url;
        if (!method && input.method) method = input.method;
        var ih = headersToObject(input.headers);
        for (var k in ih) if (!Object.prototype.hasOwnProperty.call(hdrs, k)) hdrs[k] = ih[k];
      } else {
        url = String(input || "");
      }
      try { url = new URL(url, targetWin.location.href).href; } catch (e) {}
      if (!/^https?:\/\//i.test(url)) {
        return origFetch ? origFetch(input, init) : Promise.reject(new TypeError("Failed to fetch"));
      }
      method = String(method || "GET").toUpperCase();
      if (body != null) {
        if (typeof body === "string") {
          // ok
        } else if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
          body = body.toString();
        } else {
          if (!origFetch) return Promise.reject(new TypeError("Unsupported fetch body"));
          return origFetch(input, init);
        }
      }
      var signal = init.signal || (input && input.signal) || null;
      return new Promise(function (resolve, reject) {
        if (signal && signal.aborted) { reject(abortErr()); return; }
        var settled = false;
        function onAbort() {
          if (settled) return;
          settled = true;
          reject(abortErr());
        }
        if (signal && typeof signal.addEventListener === "function") {
          signal.addEventListener("abort", onAbort, { once: true });
        }
        function finish() {
          if (signal && typeof signal.removeEventListener === "function") {
            try { signal.removeEventListener("abort", onAbort); } catch (e) {}
          }
        }
        try {
          var timeoutMs = Number(init.timeoutMs) || 0;
          if (!timeoutMs) timeoutMs = method === "GET" ? 30000 : 120000;
          callFn(method, url, hdrs, body == null ? "" : String(body), timeoutMs).then(function (data) {
            if (settled) { finish(); return; }
            settled = true;
            finish();
            if (!data || !data.ok) reject(new TypeError((data && data.error) || "Failed to fetch"));
            else resolve(makeResponse(data, url));
          }, function (err) {
            if (settled) { finish(); return; }
            settled = true;
            finish();
            reject(new TypeError("Failed to fetch"));
          });
        } catch (e) {
          if (settled) return;
          settled = true;
          finish();
          reject(new TypeError("Failed to fetch"));
        }
      });
    };
  }

  if (parentCall) {
    install(window, function (method, url, hdrs, body, timeoutMs) {
      return parentCall(method, url, hdrs, body, timeoutMs);
    });
    return;
  }
  if (!isMain) return;
  if (!AB || (typeof AB.nativeFetchAsync !== "function" && typeof AB.nativeFetch !== "function")) return;
  if (window[installedFlag]) return;

  var pending = {};
  var seq = 0;
  window.__xzNativeFetchDone = function (id, raw) {
    var p = pending[id];
    if (!p) return;
    delete pending[id];
    var data = null;
    try { data = JSON.parse(raw); } catch (e) { data = null; }
    if (!data || !data.ok) p.reject(new TypeError((data && data.error) || "Failed to fetch"));
    else p.resolve(data);
  };
  window.__xzNativeFetchCall = function (method, url, headersObj, body, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var id = "nf" + (++seq) + "_" + Date.now();
      pending[id] = { resolve: resolve, reject: reject };
      try {
        if (typeof AB.nativeFetchAsync === "function") {
          AB.nativeFetchAsync(id, method, url, JSON.stringify(headersObj || {}), body == null ? "" : String(body), timeoutMs);
        } else {
          // 旧版 APK 只有同步桥接，仍可用（仅兼容）
          var raw = AB.nativeFetch(method, url, JSON.stringify(headersObj || {}), body == null ? "" : String(body), timeoutMs);
          window.__xzNativeFetchDone(id, raw);
        }
      } catch (e) {
        delete pending[id];
        reject(new TypeError("Failed to fetch"));
      }
    });
  };
  install(window, window.__xzNativeFetchCall);
})();
