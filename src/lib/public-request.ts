import { NextRequest } from "next/server";

/**
 * Die App läuft unter zwei Adressen (docs/eigene-domain.md). Hinter dem
 * Railway-Proxy sieht ein Route-Handler aber nur seine interne Adresse
 * (`https://localhost:8080`), und next-auth baut daraus die Rücksprungadressen.
 * Deshalb setzen wir die öffentliche Adresse aus `x-forwarded-host` ein.
 *
 * Nur Hosts aus der Erlaubnisliste werden übernommen. Ein gefälschter
 * Host-Header darf keine Links auf fremde Adressen erzeugen. Alles andere
 * fällt auf APP_URL zurück.
 */
export function allowedHosts(env: NodeJS.ProcessEnv = process.env): string[] {
  const hosts = new Set<string>();
  for (const value of [env.APP_URL, env.MCP_ISSUER_URL]) {
    if (!value) continue;
    try {
      hosts.add(new URL(value).host);
    } catch {
      // ungültige URL ignorieren
    }
  }
  if (env.RAILWAY_PUBLIC_DOMAIN) hosts.add(env.RAILWAY_PUBLIC_DOMAIN);
  return [...hosts];
}

export function publicOrigin(headers: Headers, env: NodeJS.ProcessEnv = process.env): string | null {
  const allowed = allowedHosts(env);
  const forwarded = headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase();
  if (forwarded && allowed.includes(forwarded)) return `https://${forwarded}`;
  if (env.APP_URL) {
    try {
      return new URL(env.APP_URL).origin;
    } catch {
      return null;
    }
  }
  return null;
}

/** Gibt die Anfrage mit öffentlicher Adresse zurück, sonst unverändert. */
export function withPublicOrigin(req: NextRequest, env: NodeJS.ProcessEnv = process.env): NextRequest {
  // Ist AUTH_URL/NEXTAUTH_URL gesetzt, legt next-auth die Adresse selbst fest.
  if (env.AUTH_URL || env.NEXTAUTH_URL) return req;
  const origin = publicOrigin(req.headers, env);
  if (!origin) return req;
  const url = new URL(req.url);
  if (url.origin === origin) return req;
  const target = new URL(url.pathname + url.search, origin);
  return new NextRequest(target, req);
}
