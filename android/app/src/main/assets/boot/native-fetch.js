/**
 * 安卓 WebView 原生网络桥接：在 App 内用 AndroidBridge.nativeFetchAsync / nativeFetchStream
 * （原生 HttpURLConnection 后台线程 + evaluateJavascript 回调）替代 WebView 自带网络栈的 window.fetch，
 * 绕开个别 ROM/WebView 版本 DNS 解析失败的问题。异步回调不阻塞 JS 线程；普通浏览器无 AndroidBridge 时不生效。
 * 同源 iframe（学业自习室）复用父页面的桥接能力。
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
  function makeHeadersObj(hdr) {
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
    return headersObj;
  }
  function encodeText(text) {
    try { return new TextEncoder().encode(text); }
    catch (e) {
      var b = new Uint8Array(text.length);
      for (var i = 0; i < text.length; i++) b[i] = text.charCodeAt(i) & 255;
      return b;
    }
  }
  function makeResponse(data, url) {
    var status = Number(data && data.status) || 0;
    var hdr = (data && data.headers) || {};
    var text = data && data.body != null ? String(data.body) : "";
    var raw = null;
    function bytes() { if (!raw) raw = encodeText(text); return raw; }
    var resp = {
      ok: status >= 200 && status < 300,
      status: status,
      statusText: (data && data.statusText) || "",
      url: url || "",
      headers: makeHeadersObj(hdr),
      text: function () { return Promise.resolve(text); },
      json: function () { return Promise.resolve().then(function () { return JSON.parse(text); }); },
      arrayBuffer: function () { var b = bytes(); return Promise.resolve(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); },
      blob: function () { return Promise.resolve(new Blob([bytes()])); },
      clone: function () { return makeResponse(data, url); }
    };
    if (typeof ReadableStream !== "undefined") {
      resp.body = new ReadableStream({ start: function (controller) { var b = bytes(); if (b.length) controller.enqueue(b); controller.close(); } });
    }
    return resp;
  }
  function readStreamBytes(stream) {
    return new Promise(function (resolve, reject) {
      var reader = stream.getReader();
      var chunks = [];
      var total = 0;
      function pump() {
        reader.read().then(function (r) {
          if (r.done) {
            var out = new Uint8Array(total);
            var off = 0;
            for (var i = 0; i < chunks.length; i++) { out.set(chunks[i], off); off += chunks[i].length; }
            resolve(out);
            return;
          }
          var v = r.value;
          if (typeof v === "string") v = encodeText(v);
          chunks.push(v);
          total += v.length;
          pump();
        }, reject);
      }
      pump();
    });
  }
  function decodeText(bytes) {
    try { return new TextDecoder("utf-8").decode(bytes); }
    catch (e) {
      var s = "";
      for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
      try { return decodeURIComponent(escape(s)); } catch (e2) { return s; }
    }
  }
  function makeStreamResponse(status, statusText, hdr, stream, url) {
    var resp = {
      ok: status >= 200 && status < 300,
      status: status,
      statusText: statusText || "",
      url: url || "",
      headers: makeHeadersObj(hdr || {}),
      body: stream,
      text: function () { return readStreamBytes(stream).then(decodeText); },
      json: function () { return resp.text().then(function (t) { return JSON.parse(t); }); },
      arrayBuffer: function () { return readStreamBytes(stream).then(function (b) { return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }); },
      blob: function () { return readStreamBytes(stream).then(function (b) { return new Blob([b]); }); }
    };
    return resp;
  }

  var installedFlag = "__xzNativeFetchInstalled";
  var STREAM_URL_RE = /\/ai\/ask(?:\?|$)|\/schedule\/(?:refine|parse)(?:\?|$)/;
  var installedWindows = [];
  function install(targetWin, callFn, streamFn) {
    if (targetWin[installedFlag]) return;
    targetWin[installedFlag] = true;
    installedWindows.push(targetWin);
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
      var timeoutMs = Number(init.timeoutMs) || 0;
      if (!timeoutMs) timeoutMs = method === "GET" ? 30000 : 120000;
      if (streamFn && STREAM_URL_RE.test(url)) {
        return streamFn(method, url, hdrs, body == null ? "" : String(body), timeoutMs, signal);
      }
      return new Promise(function (resolve, reject) {
        if (signal && signal.aborted) { reject(abortErr()); return; }
        var settled = false;
        function onAbort() {
          if (settled) return;
          settled = true;
          reject(abortErr());
        }
        if (signal && typeof signal.addEventListener === "function") signal.addEventListener("abort", onAbort, { once: true });
        function finish() {
          if (signal && typeof signal.removeEventListener === "function") {
            try { signal.removeEventListener("abort", onAbort); } catch (e) {}
          }
        }
        try {
          callFn(method, url, hdrs, body == null ? "" : String(body), timeoutMs).then(function (data) {
            if (settled) { finish(); return; }
            settled = true;
            finish();
            if (!data || !data.ok) reject(new TypeError((data && data.error) || "Failed to fetch"));
            else resolve(makeResponse(data, url));
          }, function () {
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
    install(window, function (method, url, hdrs, body, timeoutMs) { return parentCall(method, url, hdrs, body, timeoutMs); }, null);
    return;
  }
  if (!isMain) return;
  if (!AB || (typeof AB.nativeFetchAsync !== "function" && typeof AB.nativeFetch !== "function" && typeof AB.nativeFetchStream !== "function")) return;
  if (window[installedFlag]) return;

  var pending = {};
  var streams = {};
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
          var raw = AB.nativeFetch(method, url, JSON.stringify(headersObj || {}), body == null ? "" : String(body), timeoutMs);
          window.__xzNativeFetchDone(id, raw);
        }
      } catch (e) {
        delete pending[id];
        reject(new TypeError("Failed to fetch"));
      }
    });
  };

  window.__xzNativeStreamEvent = function (id, evtJson) {
    var p = streams[id];
    if (!p) return;
    var evt = null;
    try { evt = JSON.parse(evtJson); } catch (e) { evt = null; }
    if (!evt) return;
    if (evt.type === "head") p.onHead(evt);
    else if (evt.type === "chunk") p.onChunk(evt.data || "");
    else if (evt.type === "end") { delete streams[id]; p.onEnd(); }
    else if (evt.type === "error") { delete streams[id]; p.onError(evt.error || "Failed to fetch"); }
  };
  window.__xzNativeFetchStreamCall = function (method, url, headersObj, body, timeoutMs, signal) {
    return new Promise(function (resolve, reject) {
      if (signal && signal.aborted) { reject(abortErr()); return; }
      var id = "ns" + (++seq) + "_" + Date.now();
      var controller = null;
      var settled = false;
      var finished = false;
      var stream = null;
      if (typeof ReadableStream !== "undefined") {
        stream = new ReadableStream({
          start: function (c) { controller = c; },
          cancel: function () { try { AB.cancelNativeFetch && AB.cancelNativeFetch(id); } catch (e) {} }
        });
      }
      function cleanup() { delete streams[id]; if (signal && typeof signal.removeEventListener === "function") { try { signal.removeEventListener("abort", onAbort); } catch (e) {} } }
      function onAbort() {
        try { AB.cancelNativeFetch && AB.cancelNativeFetch(id); } catch (e) {}
        if (!finished) {
          finished = true;
          try { controller && controller.error(abortErr()); } catch (e) {}
        }
        if (!settled) { settled = true; reject(abortErr()); }
        cleanup();
      }
      if (signal && typeof signal.addEventListener === "function") signal.addEventListener("abort", onAbort, { once: true });
      streams[id] = {
        onHead: function (evt) {
          if (finished) return;
          settled = true;
          resolve(makeStreamResponse(evt.status, evt.statusText, evt.headers, stream, url));
        },
        onChunk: function (text) {
          if (finished || !controller) return;
          try { controller.enqueue(encodeText(text)); } catch (e) {}
        },
        onEnd: function () {
          if (finished) return;
          finished = true;
          try { controller && controller.close(); } catch (e) {}
          cleanup();
        },
        onError: function (msg) {
          if (finished) return;
          finished = true;
          try { controller && controller.error(new TypeError(msg || "Failed to fetch")); } catch (e) {}
          if (!settled) { settled = true; reject(new TypeError(msg || "Failed to fetch")); }
          cleanup();
        }
      };
      try {
        if (typeof AB.nativeFetchStream === "function") {
          AB.nativeFetchStream(id, method, url, JSON.stringify(headersObj || {}), body == null ? "" : String(body), timeoutMs);
        } else {
          // 旧 APK 不支持流式，回退到普通异步桥并构造一次性流
          window.__xzNativeFetchCall(method, url, headersObj, body, timeoutMs).then(function (data) {
            streams[id] && streams[id].onHead({ status: data.status, statusText: data.statusText, headers: data.headers });
            streams[id] && streams[id].onChunk(data.body || "");
            window.__xzNativeStreamEvent(id, JSON.stringify({ type: "end" }));
          }, function () {
            window.__xzNativeStreamEvent(id, JSON.stringify({ type: "error", error: "Failed to fetch" }));
          });
        }
      } catch (e) {
        finished = true;
        delete streams[id];
        reject(new TypeError("Failed to fetch"));
      }
    });
  };
  install(window, window.__xzNativeFetchCall, window.__xzNativeFetchStreamCall);
})();
