// ─────────────────────────────────────────────────────────────────────
// Data layer — probes every configured endpoint, persists results to
// KV, and builds the aggregated shape used by both the HTML page and
// the JSON API.
// ─────────────────────────────────────────────────────────────────────

import { config } from "./config";
import { probeEndpoint } from "./monitor";
import {
  appendSample,
  getSamples,
  getIncidents,
  recordIncidents,
  type Sample,
  type Incident,
} from "./store";

export type Overall = "operational" | "degraded" | "outage";

export interface EndpointStatus {
  name: string;
  url: string;
  ok: boolean;
  status: number | null;
  durationMs: number | null;
  error: string | null;
  lastChecked: number;
  uptime24h: number | null;
  uptime7d: number | null;
  samples: Sample[];
  incidents: Incident[];
}

export interface PageData {
  generatedAt: number;
  intervalMinutes: number;
  overall: Overall;
  endpoints: EndpointStatus[];
  incidents: (Incident & { name: string; url: string })[];
}

export interface EnvLike {
  STATUS_PAGE_KV?: KVNamespace;
}

function uptime(samples: Sample[], since: number): number | null {
  const inWindow = samples.filter((s) => s.t >= since);
  if (inWindow.length === 0) return null;
  const ok = inWindow.filter((s) => s.ok).length;
  return (ok / inWindow.length) * 100;
}

export async function collectData(env: EnvLike): Promise<PageData> {
  const kv = env.STATUS_PAGE_KV;

  const results = await Promise.allSettled(
    config.endpoints.map(async (ep) => {
      const result = await probeEndpoint(ep);
      await Promise.all([appendSample(kv, ep.url, result), recordIncidents(kv, ep.url, result)]);
      return { ep, result };
    }),
  );

  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;

  const endpoints: EndpointStatus[] = [];
  for (let i = 0; i < config.endpoints.length; i++) {
    const ep = config.endpoints[i];
    const r = results[i];
    if (r.status === "fulfilled") {
      const { result } = r.value;
      const samples = await getSamples(kv, ep.url);
      endpoints.push({
        name: ep.name,
        url: ep.url,
        ok: result.ok,
        status: result.status,
        durationMs: result.durationMs,
        error: result.error,
        lastChecked: result.checkedAt,
        uptime24h: uptime(samples, now - DAY),
        uptime7d: uptime(samples, now - 7 * DAY),
        samples: samples.slice(-48),
        incidents: await getIncidents(kv, ep.url),
      });
    } else {
      endpoints.push({
        name: ep.name,
        url: ep.url,
        ok: false,
        status: null,
        durationMs: null,
        error: "probe failed",
        lastChecked: now,
        uptime24h: null,
        uptime7d: null,
        samples: [],
        incidents: [],
      });
    }
  }

  const down = endpoints.filter((e) => !e.ok).length;
  const overall: Overall =
    down === 0 ? "operational" : down === endpoints.length ? "outage" : "degraded";

  const incidents = endpoints
    .flatMap((e) => e.incidents.map((i) => ({ name: e.name, url: e.url, ...i })))
    .sort((a, b) => b.start - a.start)
    .slice(0, 20);

  return {
    generatedAt: now,
    intervalMinutes: config.intervalMinutes,
    overall,
    endpoints,
    incidents,
  };
}
