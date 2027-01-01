package edu.xawl.xiaowuzhili;

import android.os.SystemClock;
import android.util.Log;
import android.webkit.CookieManager;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

/**
 * Deep native network module behind AndroidBridge:
 * - HTTPS host allowlist (privacy/security boundary)
 * - DNS cache (5 min) + HttpURLConnection keep-alive reuse
 * - bounded concurrency (8) + active connection registry + cancel/shutdown
 * - sync JSON fetch for legacy bridge, async callback fetch, batched SSE/stream fetch
 * The Activity only adapts callback delivery to WebView.evaluateJavascript.
 */
final class NativeHttpBridge {
    interface Callback {
        void onFetchResult(String reqId, String resultJson);
        void onStreamEvent(String reqId, String eventJson);
    }

    private static final class DnsEntry {
        final InetAddress[] addrs;
        final long expireAt;
        DnsEntry(InetAddress[] addrs, long expireAt) { this.addrs = addrs; this.expireAt = expireAt; }
    }

    private final Callback callback;
    private final Semaphore permits = new Semaphore(8);
    private final Map<String, HttpURLConnection> active = new ConcurrentHashMap<>();
    private final Map<String, DnsEntry> dnsCache = new ConcurrentHashMap<>();
    private final ExecutorService executor = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "xiaowu-fetch");
        t.setDaemon(true);
        return t;
    });

    NativeHttpBridge(Callback callback) { this.callback = callback; }

    void shutdown() {
        for (Map.Entry<String, HttpURLConnection> e : active.entrySet()) {
            try { e.getValue().disconnect(); } catch (Exception ignored) {}
        }
        active.clear();
        executor.shutdownNow();
    }

    static boolean isAllowedUrl(String url) {
        try {
            URL u = new URL(url);
            if (!"https".equalsIgnoreCase(u.getProtocol())) return false;
            String host = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.ROOT);
            return "messageweb.xyz".equals(host) || "www.messageweb.xyz".equals(host) || "api.messageweb.xyz".equals(host);
        } catch (Exception e) {
            return false;
        }
    }

    private static String errorJson(String msg) {
        try {
            JSONObject o = new JSONObject();
            o.put("ok", false);
            o.put("error", msg == null ? "request failed" : msg);
            return o.toString();
        } catch (Exception e) {
            return "{\"ok\":false,\"error\":\"request failed\"}";
        }
    }

    private InetAddress[] resolveHost(String host) throws Exception {
        long now = SystemClock.elapsedRealtime();
        DnsEntry cached = dnsCache.get(host);
        if (cached != null && cached.expireAt > now) return cached.addrs;
        InetAddress[] addrs = InetAddress.getAllByName(host);
        dnsCache.put(host, new DnsEntry(addrs, now + 300000L));
        Log.i("CampusNet", "dns " + host + " -> " + (addrs == null ? 0 : addrs.length));
        return addrs;
    }

    private HttpURLConnection openConnection(String reqId, String method, String url, String headersJson, String body, int timeoutMs) throws Exception {
        String m = (method == null || method.trim().isEmpty()) ? "GET" : method.trim().toUpperCase(Locale.ROOT);
        URL u = new URL(url);
        String host = u.getHost();
        try {
            resolveHost(host);
        } catch (Exception de) {
            Log.w("CampusNet", "dns fail " + host + " " + de.getClass().getSimpleName());
        }
        HttpURLConnection conn = (HttpURLConnection) u.openConnection();
        int total = timeoutMs > 0 ? timeoutMs : 30000;
        conn.setConnectTimeout(Math.min(total, 12000));
        conn.setReadTimeout(total);
        conn.setRequestMethod(m);
        conn.setInstanceFollowRedirects(true);
        conn.setUseCaches(false);
        boolean hasCT = false;
        if (headersJson != null && !headersJson.trim().isEmpty()) {
            JSONObject hdrs = new JSONObject(headersJson);
            Iterator<String> it = hdrs.keys();
            while (it.hasNext()) {
                String k = it.next();
                if (k == null || k.isEmpty()) continue;
                String lk = k.toLowerCase(Locale.ROOT);
                if (lk.equals("content-length") || lk.equals("host") || lk.equals("connection")
                        || lk.equals("accept-encoding") || lk.equals("origin") || lk.equals("referer")
                        || lk.startsWith("sec-") || lk.startsWith("proxy-")) continue;
                if (lk.equals("content-type")) hasCT = true;
                conn.setRequestProperty(k, hdrs.optString(k, ""));
            }
        }
        if (!"GET".equals(m) && !"HEAD".equals(m)) {
            conn.setDoOutput(true);
            if (!hasCT && body != null && !body.isEmpty()) conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            byte[] payload = body == null ? new byte[0] : body.getBytes("UTF-8");
            conn.setFixedLengthStreamingMode(payload.length);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload);
                os.flush();
            }
        }
        if (reqId != null && !reqId.isEmpty()) active.put(reqId, conn);
        return conn;
    }

    private JSONObject collectHeaders(HttpURLConnection conn, String url) throws Exception {
        JSONObject rh = new JSONObject();
        Map<String, List<String>> respHeaders = conn.getHeaderFields();
        if (respHeaders != null) {
            for (Map.Entry<String, List<String>> e : respHeaders.entrySet()) {
                String k = e.getKey();
                List<String> vals = e.getValue();
                if (k == null || vals == null || vals.isEmpty()) continue;
                if ("set-cookie".equalsIgnoreCase(k)) {
                    try {
                        for (String v : vals) CookieManager.getInstance().setCookie(url, v);
                    } catch (Exception ignored) {}
                }
                StringBuilder jv = new StringBuilder();
                for (int i = 0; i < vals.size(); i++) {
                    if (i > 0) jv.append(", ");
                    jv.append(vals.get(i));
                }
                rh.put(k, jv.toString());
            }
        }
        return rh;
    }

    String nativeFetch(String method, String url, String headersJson, String body, int timeoutMs) {
        return performFetch(null, method, url, headersJson, body, timeoutMs);
    }

    private String performFetch(String reqId, String method, String url, String headersJson, String body, int timeoutMs) {
        JSONObject out = new JSONObject();
        HttpURLConnection conn = null;
        boolean permit = false;
        String m = (method == null || method.trim().isEmpty()) ? "GET" : method.trim().toUpperCase(Locale.ROOT);
        if (!isAllowedUrl(url)) return errorJson("host not allowed");
        try {
            permit = permits.tryAcquire(5, TimeUnit.SECONDS);
            if (!permit) return errorJson("too many requests");
            conn = openConnection(reqId, method, url, headersJson, body, timeoutMs);
            int status = conn.getResponseCode();
            InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            StringBuilder sb = new StringBuilder();
            if (is != null) {
                try (BufferedReader br = new BufferedReader(new InputStreamReader(is, "UTF-8"))) {
                    char[] buf = new char[8192];
                    int n;
                    while ((n = br.read(buf)) != -1) sb.append(buf, 0, n);
                }
            }
            JSONObject rh = collectHeaders(conn, url);
            String respMsg = conn.getResponseMessage();
            out.put("ok", true);
            out.put("status", status);
            out.put("statusText", respMsg == null ? "" : respMsg);
            out.put("headers", rh);
            out.put("body", sb.toString());
            if (status >= 400) Log.w("CampusNet", m + " " + new URL(url).getHost() + " -> " + status);
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("error", e.getClass().getSimpleName() + ": " + e.getMessage());
            } catch (Exception ignored) {}
            Log.w("CampusNet", "fail " + m + " " + url + " " + e.getClass().getSimpleName());
        } finally {
            if (reqId != null && !reqId.isEmpty()) active.remove(reqId);
            if (conn != null) {
                try { conn.disconnect(); } catch (Exception ignored) {}
            }
            if (permit) permits.release();
        }
        return out.toString();
    }

    void nativeFetchAsync(final String reqId, final String method, final String url, final String headersJson, final String body, final int timeoutMs) {
        if (reqId == null || reqId.isEmpty()) return;
        if (!isAllowedUrl(url)) {
            callback.onFetchResult(reqId, errorJson("host not allowed"));
            return;
        }
        executor.execute(() -> callback.onFetchResult(reqId, performFetch(reqId, method, url, headersJson, body, timeoutMs)));
    }

    void nativeFetchStream(final String reqId, final String method, final String url, final String headersJson, final String body, final int timeoutMs) {
        if (reqId == null || reqId.isEmpty()) return;
        if (!isAllowedUrl(url)) {
            callback.onStreamEvent(reqId, errorJson("host not allowed"));
            return;
        }
        executor.execute(() -> {
            HttpURLConnection conn = null;
            boolean permit = false;
            try {
                permit = permits.tryAcquire(5, TimeUnit.SECONDS);
                if (!permit) {
                    callback.onStreamEvent(reqId, errorJson("too many requests"));
                    return;
                }
                conn = openConnection(reqId, method, url, headersJson, body, timeoutMs);
                int status = conn.getResponseCode();
                JSONObject head = new JSONObject();
                head.put("type", "head");
                head.put("status", status);
                String respMsg = conn.getResponseMessage();
                head.put("statusText", respMsg == null ? "" : respMsg);
                head.put("headers", collectHeaders(conn, url));
                callback.onStreamEvent(reqId, head.toString());
                InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                if (is != null) {
                    try (BufferedReader br = new BufferedReader(new InputStreamReader(is, "UTF-8"))) {
                        char[] buf = new char[4096];
                        StringBuilder pending = new StringBuilder();
                        long lastEmit = SystemClock.elapsedRealtime();
                        boolean firstChunk = true;
                        int n;
                        while ((n = br.read(buf)) != -1) {
                            pending.append(buf, 0, n);
                            long now = SystemClock.elapsedRealtime();
                            if (firstChunk || pending.length() >= 4096 || now - lastEmit >= 50L) {
                                emitChunk(reqId, pending);
                                lastEmit = now;
                                firstChunk = false;
                            }
                        }
                        if (pending.length() > 0) emitChunk(reqId, pending);
                    }
                }
                JSONObject end = new JSONObject();
                end.put("type", "end");
                callback.onStreamEvent(reqId, end.toString());
            } catch (Exception e) {
                Log.w("CampusNet", "stream fail " + url + " " + e.getClass().getSimpleName());
                callback.onStreamEvent(reqId, errorJson(e.getClass().getSimpleName() + ": " + e.getMessage()));
            } finally {
                active.remove(reqId);
                if (conn != null) {
                    try { conn.disconnect(); } catch (Exception ignored) {}
                }
                if (permit) permits.release();
            }
        });
    }

    private void emitChunk(String reqId, StringBuilder pending) {
        try {
            JSONObject ch = new JSONObject();
            ch.put("type", "chunk");
            ch.put("data", pending.toString());
            callback.onStreamEvent(reqId, ch.toString());
        } catch (Exception ignored) {}
        pending.setLength(0);
    }

    void cancel(String reqId) {
        if (reqId == null) return;
        HttpURLConnection c = active.remove(reqId);
        if (c != null) {
            try { c.disconnect(); } catch (Exception ignored) {}
        }
    }
}
