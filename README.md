# Status Page — Cloudflare Worker

A self-hosted status page that runs entirely on Cloudflare Workers.
No external services, no CDN dependencies, no paid tiers.

Built from scratch because the popular `eidam/cf-workers-status-page` is
abandoned and breaks with modern Wrangler (v3/v4) — old config syntax,
removed KV binding types, incompatible module format. This project uses
current Wrangler v4 config and zero runtime dependencies.

![Screenshot of the status page](assets/screenshot.png)

## Features

- 🌐 Monitors any number of HTTP(S) endpoints (status codes, latency,
  optional body-keyword checks)
- 📈 Rolling history stored in Cloudflare KV (uptime 24h / 7d + sparkline)
- 🚨 Automatic incident detection & timeline (open/closed with duration)
- 📡 JSON API at `/api/status` for external integrations
- ⏱ Cron-triggered probes every 5 minutes + on-demand probes on page views
- ⚡ Edge-cached HTML (60s) so visitors don't hammer your services
- 📱 Responsive dark UI, fully self-contained (no CDN)

## Project layout

```
status-page/
├── wrangler.toml        # worker config (KV binding, cron, routes)
├── src/
│   ├── index.ts         # entry point (fetch + scheduled handlers)
│   ├── config.ts        # ⚙️ EDIT THIS: page title + endpoints to monitor
│   ├── data.ts          # probe orchestration + aggregates
│   ├── monitor.ts       # single-endpoint probe logic (timeouts etc.)
│   ├── store.ts         # KV storage (history, incidents, in-memory fallback)
│   └── ui.ts            # HTML/CSS/JS page renderer
└── package.json
```

## 1. Configure

Edit `src/config.ts` — set your page title/description and your real
endpoints (the ones currently there are placeholders):

```ts
endpoints: [
  { name: "Main Website", url: "https://yourdomain.com" },
  { name: "API", url: "https://api.yourdomain.com/health", expectedStatus: [200], timeoutMs: 5000 },
  { name: "Blog", url: "https://blog.yourdomain.com", expectedKeywords: ["Ghost"] },
],
```

Options per endpoint:

| Option            | Default            | Meaning                                  |
| ----------------- | ------------------ | ---------------------------------------- |
| `expectedStatus`  | 2xx/3xx codes      | HTTP codes considered "up"               |
| `timeoutMs`       | 8000               | Probe timeout                            |
| `expectedKeywords`| —                  | Strings that must appear in the body     |

## 2. Run locally

```bash
npm install
npm run dev          # http://localhost:8787
```

To also fire the cron handler locally:

```bash
npx wrangler dev --test-scheduled
curl -X POST "http://localhost:8787/__scheduled?cron=*/5+*+*+*+*"
```

## 3. Deploy to Cloudflare

```bash
# 1) authenticate
npx wrangler login          # or set CLOUDFLARE_API_TOKEN env var

# 2) create the KV namespace for history (prints an id)
npm run kv:create
#    → "id = <GENERATED_ID>"

# 3) uncomment [[kv_namespaces]] in wrangler.toml and paste the id
#    (the page works without KV too, but uptime history/incidents need it)

# 4) deploy
npm run deploy
```

You'll get a URL like `https://status-page.<your-subdomain>.workers.dev`.

> Note: free plan KV is plenty for this. History keeps the last 2016
> samples per endpoint (~7 days at 5-min intervals) and the last 50
> incidents per endpoint, so storage stays tiny.

## 4. Custom domain (e.g. `status.yourdomain.com`)

In `wrangler.toml`, uncomment and adjust:

```toml
[[routes]]
pattern = "status.yourdomain.com"
custom_domain = true
```

The domain must already be in your Cloudflare account. Then:

```bash
npm run deploy
```

## 5. JSON API

`GET https://<your-worker>/api/status`

```json
{
  "generatedAt": 1786523959839,
  "intervalMinutes": 5,
  "overall": "operational",          // operational | degraded | outage
  "endpoints": [
    {
      "name": "Main Website",
      "url": "https://yourdomain.com",
      "ok": true,
      "status": 200,
      "durationMs": 1640,
      "error": null,
      "uptime24h": 100,
      "uptime7d": 99.9,
      "samples": [ { "t": 1786523959839, "ok": true, "status": 200, "ms": 1640 } ]
    }
  ],
  "incidents": [ { "name": "Blog", "url": "https://blog.example.com", "start": 1786520000000, "end": null, "durationMin": null } ]
}
```

`GET /healthz` returns `{"ok": true}` for uptime bots.

## Notes & troubleshooting

- **Cron**: the `[triggers] crons = ["*/5 * * * *"]` in `wrangler.toml`
  drives history collection. If you change it, also update
  `intervalMinutes` in `src/config.ts` (display only).
- **Probes from a Worker bypass Cloudflare's edge cache** by default, so
  latency numbers reflect the real origin. If a monitored site is behind
  the same Cloudflare account, that's fine — it tests the real path.
- **"internal error; reference = …"** on a probe means the target DNS/
  origin failed — normal when a placeholder domain doesn't exist.
- Want more history? Raise `MAX_SAMPLES` in `src/store.ts`.
- Toggle theme / colors / layout in `src/ui.ts` (all inline CSS).
