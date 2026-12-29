import backend from "../workers.js";

function timingSafeEq(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ab = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  if (ab.length !== bb.length || ab.length === 0) return false;
  if (typeof crypto !== "undefined" && crypto.subtle && typeof crypto.subtle.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(ab, bb);
  }
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

export default {
  async fetch(request, env, context) {
    const accessKey = request.headers.get("X-Staging-Key") || "";
    if (!env.STAGING_ACCESS_KEY || !timingSafeEq(accessKey, env.STAGING_ACCESS_KEY)) {
      return new Response("Unauthorized", { status: 401 });
    }
    if (!env.JWT_SECRET || !env.DEEPSEEK_API_KEY || !env.DB || !env.KNOWLEDGE_R2) {
      return new Response("Staging configuration incomplete", { status: 503 });
    }
    const headers = new Headers(request.headers);
    headers.delete("X-Staging-Key");
    return backend.fetch(new Request(request, { headers }), env, context);
  }
};
