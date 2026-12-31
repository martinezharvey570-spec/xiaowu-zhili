/**
 * 安卓 WebView 原生网络桥接：在 App 内用 AndroidBridge.nativeFetch（原生 HttpURLConnection）
 * 替代 WebView 自带网络栈的 window.fetch，绕开个别 ROM/WebView 版本 DNS 解析失败的问题。
 * 普通浏览器无 AndroidBridge 时完全透明、不生效。
 */
(function () {
  if (window.__xzNativeFetchInstalled) return;
  var bridge = null;
  try {
    bridge = window.AndroidBridge || (window.parent && window.parent.AndroidBridge) || null;
  } catch (e) { bridge = window.AndroidBridge || null; }
  if (!bridge || typeof bridge.nativeFetch !== "function") return;
  window.__xzNativeFetchInstalled = true;

  var origFetch = typeof window.fetch === "function" ? window.fetch.bind(window) : null;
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

  window.fetch = function (input, init) {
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
    try { url = new URL(url, location.href).href; } catch (e) {}
    if (!/^https?:\/\//i.test(url)) {
      return origFetch ? origFetch(input, init) : Promise.reject(new TypeError("Failed to fetch"));
    }
    method = String(method || "GET").toUpperCase();
    // 二进制/表单请求体交给原实现，避免桥接无法传二进制；本应用其余请求体都是字符串/JSON
    if (body != null && typeof body !== "string" && !(body instanceof URLSearchParams) && !(typeof ArrayBuffer !== "undefined" && (body instanceof ArrayBuffer || ArrayBuffer.isView(body)))) {
      if (!origFetch) return Promise.reject(new TypeError("Unsupported fetch body"));
      return origFetch(input, init);
    }
    if (body instanceof URLSearchParams) body = body.toString();
    if (body && typeof body !== "string") {
      // ArrayBuffer/View 不常用；转成字符串会损坏二进制，交给原实现
      if (!origFetch) return Promise.reject(new TypeError("Unsupported fetch body"));
      return origFetch(input, init);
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
      try {
        var timeoutMs = Number(init.timeoutMs) || 0;
        if (!timeoutMs) timeoutMs = method === "GET" ? 30000 : 120000;
        var raw = bridge.nativeFetch(method, url, JSON.stringify(hdrs), body == null ? "" : String(body), timeoutMs);
        if (settled) return;
        var data = null;
        try { data = JSON.parse(raw); } catch (e) { data = null; }
        if (!data || !data.ok) {
          settled = true;
          reject(new TypeError((data && data.error) || "Failed to fetch"));
          return;
        }
        settled = true;
        resolve(makeResponse(data, url));
      } catch (e) {
        if (settled) return;
        settled = true;
        reject(new TypeError("Failed to fetch"));
      } finally {
        if (signal && typeof signal.removeEventListener === "function") {
          try { signal.removeEventListener("abort", onAbort); } catch (e) {}
        }
      }
    });
  };
})();
