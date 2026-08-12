// ─────────────────────────────────────────────────────────────────────
// Cloudflare Worker entry point.
//
//   GET /            → status page (HTML, edge-cached 60s)
//   GET /api/status  → JSON (probes run on demand)
//   GET /healthz     → simple liveness JSON
//
//   scheduled (cron) → probes every endpoint, persists history to KV
// ─────────────────────────────────────────────────────────────────────

import { config } from "./config";
import { collectData } from "./data";
import { renderPage } from "./ui";

export interface Env {
  STATUS_PAGE_KV?: KVNamespace;
  TITLE?: string;
  DESCRIPTION?: string;
}

const HTML_CACHE_TTL = 60; // seconds

function json(data: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...init.headers,
    },
  });
}

function notFound(): Response {
  return json({ error: "not found" }, { status: 404 });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "*",
          "Access-Control-Max-Age": "86400",
        },
      });
    }

    if (url.pathname === "/api/status" || url.pathname === "/api") {
      const data = await collectData(env);
      return json(data);
    }

    if (url.pathname === "/healthz") {
      return json({ ok: true, generatedAt: Date.now() });
    }

    if (request.method !== "GET") return notFound();

    // Serve the HTML page from the edge cache when fresh, so every
    // visitor doesn't trigger a fresh round of probes.
    const cache = caches.default;
    const cached = await cache.match(request);
    if (cached) return cached;

    const data = await collectData(env);
    const html = renderPage(
      {
        ...config,
        title: env.TITLE ?? config.title,
        description: env.DESCRIPTION ?? config.description,
      },
      data,
      { hasKv: !!env.STATUS_PAGE_KV },
    );

    const response = new Response(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": `public, max-age=${HTML_CACHE_TTL}`,
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
      },
    });
    ctx.waitUntil(cache.put(request, response.clone()));
    return response;
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(collectData(env));
  },
};
