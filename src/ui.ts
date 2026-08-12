// ─────────────────────────────────────────────────────────────────────
// HTML renderer — fully self-contained (no CDN, no external assets).
// Data is embedded server-side; a tiny script auto-refreshes the page
// every 60s by polling /api/status.
//
// Design: "Signal" — quiet dark, signal-first (approved direction).
// A status dot IS the status; words are kept to the necessary minimum.
// ─────────────────────────────────────────────────────────────────────

import type { StatusPageConfig } from "./config";
import type { PageData, EndpointStatus } from "./data";
import type { Sample } from "./store";

const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// Relative time — "just now" / "3m ago" / "2d ago" (keeps text short).
const fmtRel = (ms: number): string => {
  const d = Date.now() - ms;
  if (d < 60_000) return "just now";
  if (d < 3_600_000) return Math.floor(d / 60_000) + "m ago";
  if (d < 86_400_000) return Math.floor(d / 3_600_000) + "h ago";
  return Math.floor(d / 86_400_000) + "d ago";
};

// Compact percent — 100 / 99.9 / 97.5 (no noisy trailing zeros).
const pct = (v: number | null): string =>
  v === null ? "—" : String(parseFloat(v.toFixed(2))) + "%";

const SPARK_W = 112;
const SPARK_H = 26;

function sparkline(samples: Sample[]): string {
  if (samples.length === 0) {
    return '<span class="empty">collecting…</span>';
  }
  const recent = samples.slice(-48);
  const bw = SPARK_W / recent.length;
  let bars = "";
  for (let i = 0; i < recent.length; i++) {
    const s = recent[i];
    const h = s.ok ? Math.max(3, Math.min(SPARK_H, Math.round((s.ms ?? 0) / 5))) : 3;
    const color = s.ok ? "#54d98c" : "#f4706d";
    const x = (i * bw + 0.6).toFixed(1);
    const y = (SPARK_H - h).toFixed(1);
    const w = (bw - 1.2).toFixed(1);
    bars += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1" fill="${color}"/>`;
  }
  return `<svg viewBox="0 0 ${SPARK_W} ${SPARK_H}" preserveAspectRatio="none" role="img" aria-label="Availability for the last ${recent.length} checks">${bars}</svg>`;
}

const LINK_ICON =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M10 14a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.6 1.6"/><path d="M14 10a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.6-1.6"/></svg>';
const CHECK_ICON =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

function endpointRow(e: EndpointStatus): string {
  const up = e.ok;
  const meta = e.error
    ? `<span class="err">${esc(e.error)}</span>`
    : (e.durationMs === null ? "—" : e.durationMs + " ms") + (e.status !== null ? " · HTTP " + e.status : "");
  return `
    <li class="service" data-url="${esc(e.url)}" aria-label="${esc(e.name)}: ${up ? "operational" : "down"}">
      <span class="s-dot ${up ? "up" : "down"}" aria-hidden="true"></span>
      <div class="s-main">
        <div class="s-name">${esc(e.name)}
          <button class="copy-btn" type="button" data-url="${esc(e.url)}" title="Copy ${esc(e.url)}" aria-label="Copy URL">${LINK_ICON}</button>
        </div>
        <div class="s-meta">${meta}</div>
      </div>
      <div class="s-up"><b>${pct(e.uptime24h)}</b> 24h · <b>${pct(e.uptime7d)}</b> 7d</div>
      <div class="spark">${sparkline(e.samples)}</div>
    </li>`;
}

const BANNER: Record<string, string> = {
  operational: "All systems operational",
  degraded: "Partial service disruption — some services are affected",
  outage: "Service outage — all monitored services are unreachable",
};

export function renderPage(cfg: StatusPageConfig, data: PageData, opts: { hasKv: boolean }): string {
  const heroText = BANNER[data.overall] ?? BANNER.operational;
  const rows = data.endpoints.map(endpointRow).join("\n");
  const n = data.endpoints.length;
  const incidents = data.incidents.length
    ? data.incidents
        .map((i) => {
          const dur =
            i.durationMin ?? (i.end === null ? null : Math.round((i.end - i.start) / 60_000));
          const when = i.end === null ? "ongoing · " + fmtRel(i.start) : fmtRel(i.start) + " · " + (dur ?? "—") + " min";
          return `
      <div class="incident">
        <span class="i-dot" aria-hidden="true"></span>
        <b>${esc(i.name)}</b>
        <span class="muted">${when}</span>
      </div>`;
        })
        .join("\n")
    : '<p class="empty">No incidents recorded</p>';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="description" content="${esc(cfg.description)}">
<title>${esc(cfg.title)}</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ccircle cx='50' cy='50' r='45' fill='%2354d98c'/%3E%3C/svg%3E">
<style>
  :root {
    --bg: #0f1210; --line: rgba(233, 240, 234, .09);
    --text: #e7ece6; --muted: #98a39a; --faint: #79847c;
    --green: #54d98c; --amber: #f5b64a; --red: #f4706d;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html { -webkit-text-size-adjust: 100%; }
  body {
    background: radial-gradient(1000px 520px at 50% -220px, rgba(84, 217, 140, .07), transparent 62%), var(--bg);
    color: var(--text);
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    font-size: 15px; line-height: 1.6;
    -webkit-font-smoothing: antialiased;
    min-height: 100vh;
  }
  .wrap { max-width: 680px; margin: 0 auto; padding: 40px 26px 46px; }

  header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .brand { display: flex; align-items: center; gap: 11px; font-size: 17px; font-weight: 700; letter-spacing: -.01em; }
  .brand .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--green); box-shadow: 0 0 0 4px rgba(84, 217, 140, .14); }
  .updated { font-size: 13px; color: var(--muted); text-align: right; }
  .updated b { color: var(--text); font-weight: 600; font-variant-numeric: tabular-nums; }

  .hero { margin: 32px 0 26px; }
  .hero .status { display: flex; align-items: center; gap: 16px; }
  .hero .dot {
    width: 16px; height: 16px; border-radius: 50%; flex: none;
    background: var(--green);
    box-shadow: 0 0 0 6px rgba(84, 217, 140, .13), 0 0 26px rgba(84, 217, 140, .4);
  }
  .hero.degraded .dot { background: var(--amber); box-shadow: 0 0 0 6px rgba(245, 182, 74, .13), 0 0 26px rgba(245, 182, 74, .4); }
  .hero.outage .dot { background: var(--red); box-shadow: 0 0 0 6px rgba(244, 112, 109, .13), 0 0 26px rgba(244, 112, 109, .4); }
  .hero h1 { font-size: 26px; font-weight: 650; letter-spacing: -.02em; }
  .hero .sub { margin-top: 11px; color: var(--muted); font-size: 14px; }
  .hero .sub b { color: var(--text); font-weight: 600; font-variant-numeric: tabular-nums; }

  .rule { height: 1px; background: var(--line); }

  .services { list-style: none; }
  .service {
    display: flex; align-items: center; gap: 16px;
    padding: 14px 8px; border-bottom: 1px solid var(--line);
    transition: background .2s;
  }
  .service:hover { background: linear-gradient(90deg, rgba(255, 255, 255, .025), transparent); }
  .s-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; }
  .s-dot.up { background: var(--green); }
  .s-dot.down { background: var(--red); box-shadow: 0 0 10px rgba(244, 112, 109, .6); }
  .s-main { flex: 1; min-width: 0; }
  .s-name { font-size: 16px; font-weight: 600; display: flex; align-items: center; gap: 8px; }
  .copy-btn {
    flex: none; width: 17px; height: 17px; border-radius: 5px; border: none; cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center;
    color: var(--faint); background: transparent; transition: color .15s, background .15s;
  }
  .copy-btn:hover { color: var(--text); background: rgba(255, 255, 255, .06); }
  .copy-btn.ok { color: var(--green); }
  .s-meta { font-size: 12.5px; color: var(--muted); margin-top: 3px; font-variant-numeric: tabular-nums; }
  .s-meta .err { color: var(--red); }
  .s-up { text-align: right; font-size: 12.5px; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .s-up b { color: var(--text); font-weight: 600; }
  .spark { width: 112px; height: 26px; flex: none; }
  .spark svg { display: block; width: 100%; height: 100%; }
  .empty { color: var(--faint); font-size: 12px; }

  .kv-note { margin-top: 16px; color: var(--amber); font-size: 12px; }

  .incidents { margin-top: 26px; }
  .inc-title {
    font-size: 12px; font-weight: 600; letter-spacing: .16em; text-transform: uppercase;
    color: var(--faint); margin-bottom: 12px;
  }
  .incident { display: flex; align-items: baseline; gap: 10px; padding: 6px 0; font-size: 13.5px; color: var(--muted); }
  .incident .i-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--red); flex: none; align-self: center; }
  .incident b { color: var(--text); font-weight: 600; margin-right: 3px; }
  .incident .muted { color: var(--faint); }

  footer {
    margin-top: 28px; padding-top: 16px; border-top: 1px solid var(--line);
    display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap;
    font-size: 12.5px; color: var(--faint);
  }
  footer a { color: var(--muted); text-decoration: none; }
  footer a:hover { color: var(--text); }

  @media (max-width: 560px) {
    .wrap { padding: 30px 18px 40px; }
    .hero h1 { font-size: 21px; }
    .hero .dot { width: 13px; height: 13px; }
    .service { gap: 11px; }
    .spark { width: 74px; }
    .s-up { font-size: 12px; }
    footer { flex-direction: column; gap: 4px; }
  }
</style>
</head>
<body>
  <div class="wrap">
    <header>
      <div class="brand"><span class="dot" aria-hidden="true"></span>${esc(cfg.title)}</div>
      <div class="updated">Updated <b id="updated">${fmtRel(data.generatedAt)}</b></div>
    </header>

    <section class="hero ${data.overall}" role="status" aria-live="polite">
      <div class="status">
        <span class="dot" id="hero-dot" aria-hidden="true"></span>
        <h1 id="hero-text">${heroText}</h1>
      </div>
      <p class="sub"><b>${n}</b> ${n === 1 ? "service" : "services"} monitored · checked every <b>${data.intervalMinutes}</b> min</p>
    </section>

    <div class="rule"></div>
    <ul class="services">${rows}</ul>

    ${!opts.hasKv ? '<div class="kv-note">KV not configured — history is temporary (see README).</div>' : ""}

    <section class="incidents">
      <div class="inc-title">Incidents</div>
      ${incidents}
    </section>

    <footer>
      <span>Checks every ${data.intervalMinutes} min · ${n} ${n === 1 ? "service" : "services"}</span>
      <span><a href="/api/status">JSON API →</a></span>
    </footer>
  </div>

<script>
(function () {
  function relTime(t) {
    var d = Date.now() - t;
    if (d < 60000) return "just now";
    var m = Math.floor(d / 60000);
    if (m < 60) return m + "m ago";
    var h = Math.floor(m / 60);
    if (h < 24) return h + "h ago";
    return Math.floor(h / 24) + "d ago";
  }
  function pct(v) {
    return v === null ? "\u2014" : String(parseFloat(v.toFixed(2))) + "%";
  }
  function barsHTML(samples) {
    if (!samples || samples.length === 0) return '<span class="empty">collecting\u2026</span>';
    var recent = samples.slice(-48);
    var W = 112, H = 26, bw = W / recent.length, r = "";
    for (var i = 0; i < recent.length; i++) {
      var s = recent[i];
      var h = s.ok ? Math.max(3, Math.min(H, Math.round((s.ms || 0) / 5))) : 3;
      var c = s.ok ? "#54d98c" : "#f4706d";
      r += '<rect x="' + (i * bw + 0.6).toFixed(1) + '" y="' + (H - h).toFixed(1) + '" width="' + (bw - 1.2).toFixed(1) + '" height="' + h + '" rx="1" fill="' + c + '"/>';
    }
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Availability for the last ' + recent.length + ' checks">' + r + '</svg>';
  }

  var byUrl = {};
  var cards = document.querySelectorAll(".service");
  for (var i = 0; i < cards.length; i++) byUrl[cards[i].getAttribute("data-url")] = cards[i];

  var hero = document.querySelector(".hero");
  var heroText = document.getElementById("hero-text");
  var labels = {
    operational: "All systems operational",
    degraded: "Partial service disruption \u2014 some services are affected",
    outage: "Service outage \u2014 all monitored services are unreachable"
  };

  /* copy URL button (URLs are kept off the page — copy on demand) */
  function legacyCopy(t) {
    var ta = document.createElement("textarea");
    ta.value = t;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }
  document.querySelectorAll(".copy-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var url = btn.getAttribute("data-url");
      var orig = btn.innerHTML;
      function done() {
        btn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
        btn.classList.add("ok");
        setTimeout(function () { btn.innerHTML = orig; btn.classList.remove("ok"); }, 1200);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, function () { legacyCopy(url); done(); });
      } else {
        legacyCopy(url); done();
      }
    });
  });

  function refresh() {
    fetch("/api/status", { headers: { Accept: "application/json" } })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var overall = d.overall || "operational";
        hero.className = "hero " + overall;
        heroText.textContent = labels[overall] || labels.operational;
        document.getElementById("updated").textContent = relTime(d.generatedAt);

        for (var i = 0; i < d.endpoints.length; i++) {
          var e = d.endpoints[i];
          var el = byUrl[e.url];
          if (!el) continue;
          el.querySelector(".s-dot").className = "s-dot " + (e.ok ? "up" : "down");
          el.querySelector(".s-meta").innerHTML = e.error
            ? '<span class="err">' + e.error.replace(/&/g, "&amp;").replace(/</g, "&lt;") + '</span>'
            : (e.durationMs === null ? "\u2014" : e.durationMs + " ms") + (e.status !== null ? " \u00b7 HTTP " + e.status : "");
          el.querySelector(".s-up").innerHTML = '<b>' + pct(e.uptime24h) + "</b> 24h \u00b7 <b>" + pct(e.uptime7d) + "</b> 7d";
          var spark = el.querySelector(".spark");
          spark.innerHTML = barsHTML(e.samples);
        }
      })
      .catch(function () { /* keep last known state */ });
  }
  setInterval(refresh, 60000);
})();
</script>
</body>
</html>`;
}
