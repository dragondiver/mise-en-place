/**
 * Token-Endpunkt: Authorization Code einloesen und Tokens erneuern.
 *
 * Oeffentlich erreichbar (siehe Ausnahme in src/proxy.ts) — der Aufrufer
 * ist claude.ai, nicht ein angemeldeter Browser. Der Nachweis laeuft ueber
 * PKCE und, bei confidential clients, ueber das Client-Secret.
 */
import {
  clientSecretMatches,
  consumeAuthCode,
  getClient,
  issueTokens,
  refreshTokens,
} from "@/lib/oauth/store";

function oauthError(error: string, description: string, status = 400): Response {
  return Response.json({ error, error_description: description }, { status });
}

/**
 * Client-Zugangsdaten einsammeln — aus dem Body oder aus Basic-Auth.
 * Beide Wege sind zulaessig, und claude.ai hat schon beide benutzt.
 */
function readClientCredentials(
  form: URLSearchParams,
  request: Request,
): { clientId: string | null; clientSecret: string | null } {
  const header = request.headers.get("authorization");
  if (header?.toLowerCase().startsWith("basic ")) {
    try {
      const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
      const idx = decoded.indexOf(":");
      if (idx > 0) {
        return {
          clientId: decodeURIComponent(decoded.slice(0, idx)),
          clientSecret: decodeURIComponent(decoded.slice(idx + 1)),
        };
      }
    } catch {
      /* kaputter Header — faellt unten auf den Body zurueck */
    }
  }
  return {
    clientId: form.get("client_id"),
    clientSecret: form.get("client_secret"),
  };
}

export async function POST(request: Request) {
  const form = new URLSearchParams(await request.text());
  const grantType = form.get("grant_type");
  const { clientId, clientSecret } = readClientCredentials(form, request);

  if (!clientId) return oauthError("invalid_client", "client_id fehlt", 401);
  const client = await getClient(clientId);
  if (!client) return oauthError("invalid_client", "Client unbekannt", 401);
  if (!clientSecretMatches(client, clientSecret)) {
    return oauthError("invalid_client", "client_secret stimmt nicht", 401);
  }

  if (grantType === "authorization_code") {
    const code = form.get("code");
    const redirectUri = form.get("redirect_uri");
    if (!code) return oauthError("invalid_request", "code fehlt");
    if (!redirectUri) return oauthError("invalid_request", "redirect_uri fehlt");

    const result = await consumeAuthCode({
      code,
      clientDbId: client.id,
      redirectUri,
      codeVerifier: form.get("code_verifier"),
    });
    if (!result.ok) return oauthError(result.error, result.detail);

    const tokens = await issueTokens({
      clientDbId: client.id,
      userId: result.userId,
      scope: result.scope,
      resource: result.resource,
    });
    return Response.json(tokens, { headers: { "Cache-Control": "no-store" } });
  }

  if (grantType === "refresh_token") {
    const refreshToken = form.get("refresh_token");
    if (!refreshToken) return oauthError("invalid_request", "refresh_token fehlt");

    const result = await refreshTokens({
      refreshToken,
      clientDbId: client.id,
      requestedScope: form.get("scope"),
    });
    if (!result.ok) return oauthError(result.error, result.detail);

    return Response.json(result.tokens, { headers: { "Cache-Control": "no-store" } });
  }

  return oauthError(
    "unsupported_grant_type",
    `'${grantType ?? ""}' wird nicht unterstuetzt — moeglich: authorization_code, refresh_token`,
  );
}
