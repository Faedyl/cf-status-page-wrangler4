// ─────────────────────────────────────────────────────────────────────
// Status page configuration — edit this file to match your services.
// ─────────────────────────────────────────────────────────────────────

export interface MonitoredEndpoint {
        /** Human-readable name shown on the page */
        name: string;
        /** URL to probe (GET) */
        url: string;
        /** HTTP status codes considered "up" (default: 2xx/3xx) */
        expectedStatus?: number[];
        /** Probe timeout in ms (default 8000) */
        timeoutMs?: number;
        /** Optional: strings that must all appear in the response body */
        expectedKeywords?: string[];
}

export interface StatusPageConfig {
        title: string;
        description: string;
        /** Services to monitor */
        endpoints: MonitoredEndpoint[];
        /** Probe frequency in minutes — keep in sync with the cron in wrangler.toml */
        intervalMinutes: number;
}

export const config: StatusPageConfig = {
        title: "Faedyl Status",
        description:
                "Real-time status of the services powering Faedyl. Automated checks every 5 minutes.",
        intervalMinutes: 5,

        endpoints: [
                // ── Replace these with your real endpoints ─────────────────────
                {
                        name: "Main Website",
                        url: "https://faedy.dev",
                },
                {
                        name: "Blog",
                        url: "https://blog.faedyl.dev",
                        expectedKeywords: ["Ghost"], // optional: require this in the body
                },

                // ---------------------------------------------------------------
        ],
};
