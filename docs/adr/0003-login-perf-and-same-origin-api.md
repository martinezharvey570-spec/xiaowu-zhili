# ADR 0003: Login Hot-Path Optimization, Prebuilt Engine Index, and Same-Origin `/api/*` Readiness

- Status: Accepted (Cloudflare Route `messageweb.xyz/api/*` bound + frontend switched to same-origin `/api` in 1.066)
- Date: 2027-01-02

## Context
Live verification and source audit identified remaining latency on cold visits and login:
1. `/api/auth/login` did not pre-warm `AUTH_USER_CACHE`, allocated an internal `URL`/`Request`/`Response` roundtrip with double JSON serialization to attach `home`, and waited synchronously on a D1 `rate_limits` write on every normal login.
2. `/api/sync/home` ran an `ORDER BY CASE WHEN ... LIMIT 500` temp sort on `tasks` without a covering `(user_id, status)` index.
3. Cold Worker isolates spent ~466ms rebuilding `postings`, Bloom filter, SimHash64, MinHash16, and L2 norms from `chunks.json`.
4. `dist/index.html` loaded `native-fetch.js`, `boot-flow.js`, and `config.js` as blocking HTTP requests during boot.
5. Cross-origin `POST https://api.messageweb.xyz/api/auth/login` with `Content-Type: application/json` triggers one blocking `OPTIONS` CORS preflight RTT on cold visits/new networks (even with `Access-Control-Max-Age: 86400`).

## Decision
1. **Keep `PBKDF2` at 100,000 iterations** (never downgrade password security or cache plaintext passwords).
2. **Backend P0**:
   - Pre-warm `AUTH_USER_CACHE` immediately on `/api/auth/login` (stripping `password_salt` to match cache-miss rows) and `/api/auth/register`. Note residual trade-off: cross-isolate user edits/deletions may lag up to `AUTH_USER_CACHE_TTL_MS` (15s).
   - Extract `buildHomeSummary(env, u)` to avoid internal fake HTTP roundtrips; only attach `etag` when `summary.partial.length === 0`.
   - Use isolate memory fast-path only for attempt `#1` (`st.count <= 1`) per IP window on `/api/auth/login` (offloading D1 `rate_limits` write via `waitUntil`), escalating synchronously to atomic D1 `RETURNING count` checks from attempt `#2` onward. Note residual trade-off: distributed cold-isolate spraying gets 1 fast-path attempt per isolate before hitting D1.
   - Add migration `backend/migrations/0002_perf_indexes.sql` (`idx_tasks_user_status`, `idx_rate_limits_reset_at`), mirror both indexes inside `ensureSchema(env)`, and simplify home task counting to `GROUP BY status`.
3. **Prebuilt Index P2-9**:
   - Extend `backend/scripts/build-chunks.mjs` to emit `knowledge/engine-index.json(.gz)` with `delta36`-encoded postings, base64-encoded TypedArrays (`bloom`, `kbLen`, `vecNorm`, `simHash`, `minHash`), and `chunksDigest` matching `workers.js` `etagOf(payloadText)`.
   - Load `chunks.json.gz` and `engine-index.json.gz` in parallel from R2; strictly validate fields, digest, and TypedArray lengths, falling back cleanly to runtime indexing inside `try/catch` on any mismatch or corruption. Expose `knowledge_index_source` in `/api/health`.
4. **Frontend P1**:
   - Minify `native-fetch.js`, `boot-flow.js`, `ios-polish.js`, `diagnostics.js` in `tools/optimize-dist.mjs` (rewriting hashes for all JS targets), and inline `native-fetch.js`, `boot-flow.js`, and `config.js` into `dist/index.html` while keeping standalone files in `dist/` for `sw.js` and `studydesk` iframe compatibility.
   - Skip hidden empty `render_notices()`/`render_tasks()` during summary-mode login entry and reuse `run_when_idle(...)` across unauthenticated boot, normal `enter()`, and SWR `__revalidate_boot_summary` to defer `schedule_check_ai()` / lazy prefetches.
5. **Same-Origin `/api/*` Cutover (Optional Manual Step)**:
   - Default `frontend/config.js` remains `https://api.messageweb.xyz/api` so deployments work immediately without dashboard changes.
   - To eliminate cold CORS preflights and reuse HTTP/3 TLS with `messageweb.xyz`:
     1. In Cloudflare Dashboard → Workers & Pages → `backend-code-for-the-schoold-aministration` → Settings → Triggers → Routes, add `messageweb.xyz/api/*` (Zone: `messageweb.xyz`).
     2. Update **both** `frontend/config.js` (`API_BASE: "/api"`) **and** `frontend/index.html` `window.__XZ_EARLY_HOME__` URL (`https://api.messageweb.xyz/api/sync/home` → `/api/sync/home`), rebuild (`node tools/sync-web-assets.mjs && node tools/optimize-dist.mjs && node tools/sync-android-boot-assets.mjs`), and redeploy `dist/`.

## Consequences
- Zero breaking changes to existing API contracts, `PBKDF2` security, or Android native bridge.
- Apply `backend/migrations/0002_perf_indexes.sql` to D1 (`wrangler d1 execute DB --remote --file backend/migrations/0002_perf_indexes.sql`) and upload `backend/knowledge/engine-index.json.gz` (plus updated `chunks.json.gz`/`manifest.json`) to R2 for full production gains.
