/**
 * Wo dieser Server für OAuth-Zwecke steht.
 *
 * Die Metadaten müssen absolute URLs nennen, und claude.ai vergleicht den
 * `issuer` mit dem, wohin es die Anfrage geschickt hat. Auf Railway steht
 * die App hinter einem Proxy, der intern auf `localhost:8080` lauscht —
 * `request.url` zeigt dort also ins Leere. Deshalb zuerst die ausdrücklich
 * gesetzte Umgebungsvariable, dann die Forwarded-Header, und erst zuletzt
 * das, was die Anfrage selbst behauptet.
 */

export const MCP_PATH = "/api/mcp";

export function issuerUrl(request: Request): string {
  const configured = process.env.MCP_ISSUER_URL ?? process.env.NEXTAUTH_URL;
  if (configured) return configured.replace(/\/+$/, "");

  const headers = request.headers;
  const url = new URL(request.url);
  const proto = headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(":", "");
  const host =
    headers.get("x-forwarded-host")?.split(",")[0]?.trim() || headers.get("host") || url.host;
  return `${proto}://${host}`;
}

/** Die Ressource, für die ein Token gilt (RFC 8707). */
export function resourceUrl(request: Request): string {
  return `${issuerUrl(request)}${MCP_PATH}`;
}

export const OAUTH_ENDPOINTS = {
  authorize: "/oauth/authorize",
  token: "/api/oauth/token",
  register: "/api/oauth/register",
  revoke: "/api/oauth/revoke",
} as const;

// Zaehler der Client-Registrierung in RateLimitLog. Fester Schluessel statt
// Nutzer-ID: die Registrierung ist unauthentifiziert. Hier statt in der Route,
// weil das E2E-Setup (e2e/global-setup.ts) denselben Zaehler zuruecksetzt.
export const REGISTER_LIMIT_KEY = "oauth_register_global";
export const REGISTER_LIMIT_ACTION = "oauth_register";
