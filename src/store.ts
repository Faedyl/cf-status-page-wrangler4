// ─────────────────────────────────────────────────────────────────────
// KV-backed storage: rolling probe history + incident log per endpoint.
// Everything degrades gracefully if the KV binding is missing
// (history then lives in memory only and is lost on restart).
// ─────────────────────────────────────────────────────────────────────

import type { ProbeResult } from "./monitor";

export interface Sample {
  t: number; // epoch ms
  ok: boolean;
  status: number | null;
  ms: number;
}

export interface Incident {
  start: number; // epoch ms
  end: number | null; // null = still ongoing
  durationMin: number | null;
}

export type KV = KVNamespace | undefined;

const MAX_SAMPLES = 2016; // 7 days at 5-min intervals
const MAX_INCIDENTS = 50;

const historyKey = (url: string) => `history:${url}`;
const stateKey = (url: string) => `state:${url}`;
const incidentsKey = (url: string) => `incidents:${url}`;

// ── In-memory fallback (used when no KV binding is configured) ──────
const memory = new Map<string, { samples: Sample[]; incidents: Incident[]; lastOk: boolean }>();

function memGet(url: string) {
  let entry = memory.get(url);
  if (!entry) {
    entry = { samples: [], incidents: [], lastOk: true };
    memory.set(url, entry);
  }
  return entry;
}

// ── History ──────────────────────────────────────────────────────────

export async function appendSample(kv: KV, url: string, result: ProbeResult): Promise<void> {
  const sample: Sample = {
    t: result.checkedAt,
    ok: result.ok,
    status: result.status,
    ms: result.durationMs,
  };

  if (!kv) {
    const entry = memGet(url);
    entry.samples.push(sample);
    if (entry.samples.length > MAX_SAMPLES) entry.samples.shift();
    return;
  }

  // Keep concurrent cron + page-view probes from stepping on each other.
  const lock = await kv.get(`lock:${url}`, "text");
  if (lock && Date.now() - Number(lock) < 60_000) return; // already recorded within the last minute
  await kv.put(`lock:${url}`, String(Date.now()), { expirationTtl: 90 });

  const key = historyKey(url);
  const raw = await kv.get(key, "json");
  const samples: Sample[] = Array.isArray(raw) ? (raw as Sample[]) : [];
  samples.push(sample);
  if (samples.length > MAX_SAMPLES) samples.splice(0, samples.length - MAX_SAMPLES);
  await kv.put(key, JSON.stringify(samples));
}

export async function getSamples(kv: KV, url: string): Promise<Sample[]> {
  if (!kv) return memGet(url).samples;
  const raw = await kv.get(historyKey(url), "json");
  return Array.isArray(raw) ? (raw as Sample[]) : [];
}

// ── Incidents ────────────────────────────────────────────────────────

export async function recordIncidents(
  kv: KV,
  url: string,
  result: ProbeResult,
): Promise<void> {
  const now = result.checkedAt;
  const key = stateKey(url);

  let lastOk: boolean;
  let incidentStart: number | null = null;

  if (!kv) {
    const entry = memGet(url);
    lastOk = entry.lastOk;
    entry.lastOk = result.ok;
    if (!result.ok && lastOk) {
      // transitioned up -> down: remember start in memory
      entry.incidents.unshift({ start: now, end: null, durationMin: null });
      if (entry.incidents.length > MAX_INCIDENTS) entry.incidents.pop();
    } else if (result.ok && !lastOk) {
      const open = entry.incidents.find((i) => i.end === null);
      if (open) {
        open.end = now;
        open.durationMin = Math.round((now - open.start) / 60_000);
      }
    }
    return;
  }

  const stateRaw = await kv.get(key, "json") as
    | { lastOk: boolean; incidentStart: number | null }
    | null;
  lastOk = stateRaw?.lastOk ?? true;
  incidentStart = stateRaw?.incidentStart ?? null;

  if (!result.ok && lastOk) {
    // up -> down
    await kv.put(key, JSON.stringify({ lastOk: false, incidentStart: now }));
  } else if (result.ok && !lastOk && incidentStart !== null) {
    // down -> up: close the incident
    const inc: Incident = {
      start: incidentStart,
      end: now,
      durationMin: Math.round((now - incidentStart) / 60_000),
    };
    const raw = await kv.get(incidentsKey(url), "json");
    const incidents: Incident[] = Array.isArray(raw) ? (raw as Incident[]) : [];
    incidents.unshift(inc);
    if (incidents.length > MAX_INCIDENTS) incidents.pop();
    await kv.put(incidentsKey(url), JSON.stringify(incidents));
    await kv.put(key, JSON.stringify({ lastOk: true, incidentStart: null }));
  } else {
    await kv.put(key, JSON.stringify({ lastOk: result.ok, incidentStart }));
  }
}

export async function getIncidents(kv: KV, url: string): Promise<Incident[]> {
  if (!kv) return memGet(url).incidents;
  const raw = await kv.get(incidentsKey(url), "json");
  return Array.isArray(raw) ? (raw as Incident[]) : [];
}
