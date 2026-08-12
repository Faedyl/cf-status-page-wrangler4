// ─────────────────────────────────────────────────────────────────────
// Probe logic — fetches an endpoint with a hard timeout and reports
// status, latency and error details.
// ─────────────────────────────────────────────────────────────────────

import type { MonitoredEndpoint } from "./config";

export interface ProbeResult {
  ok: boolean;
  /** HTTP status code, or null if the request failed */
  status: number | null;
  durationMs: number;
  error: string | null;
  checkedAt: number; // epoch ms
}

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_OK_CODES = [200, 201, 202, 203, 204, 205, 206, 301, 302, 303, 304, 307, 308];

export async function probeEndpoint(ep: MonitoredEndpoint): Promise<ProbeResult> {
  const timeoutMs = ep.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();

  try {
    const res = await fetch(ep.url, {
      method: "GET",
      headers: {
        "User-Agent": "FaedylStatusBot/1.0 (+https://status.faedyl.com)",
        Accept: "text/html,application/json,application/xml,*/*",
      },
      redirect: "follow",
      signal: controller.signal,
    });

    const durationMs = Date.now() - started;
    const okCodes = ep.expectedStatus ?? DEFAULT_OK_CODES;
    let ok = okCodes.includes(res.status);
    let error: string | null = null;

    if (ok && ep.expectedKeywords && ep.expectedKeywords.length > 0) {
      try {
        const body = await res.text();
        const missing = ep.expectedKeywords.filter((k) => !body.includes(k));
        if (missing.length > 0) {
          ok = false;
          error = `missing keyword(s): ${missing.join(", ")}`;
        }
      } catch {
        ok = false;
        error = "failed to read response body";
      }
    }

    return { ok, status: res.status, durationMs, error, checkedAt: Date.now() };
  } catch (err) {
    return {
      ok: false,
      status: null,
      durationMs: Date.now() - started,
      error:
        err instanceof Error
          ? err.name === "AbortError"
            ? `timeout after ${timeoutMs}ms`
            : err.message
          : String(err),
      checkedAt: Date.now(),
    };
  } finally {
    clearTimeout(timer);
  }
}
