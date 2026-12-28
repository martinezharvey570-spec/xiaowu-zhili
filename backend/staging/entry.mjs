import backend from "../workers.js";

export default {
  async fetch(request, env, context) {
    const accessKey = request.headers.get("X-Staging-Key");
    if (!env.STAGING_ACCESS_KEY || accessKey !== env.STAGING_ACCESS_KEY) {
      return new Response("Unauthorized", { status: 401 });
    }
    if (!env.JWT_SECRET || !env.DEEPSEEK_API_KEY || !env.DB) {
      return new Response("Staging configuration incomplete", { status: 503 });
    }
    const headers = new Headers(request.headers);
    headers.delete("X-Staging-Key");
    return backend.fetch(new Request(request, { headers }), env, context);
  }
};
