/**
 * RFC 8414 — Authorization Server Metadata.
 *
 * Erreichbar unter /.well-known/oauth-authorization-server; die Zuordnung
 * macht ein Rewrite in next.config.ts, weil der App-Router Verzeichnisse
 * mit fuehrendem Punkt nicht ausliefert.
 */
import type { OAuthMetadata } from "@modelcontextprotocol/sdk/shared/auth.js";
import { issuerUrl, OAUTH_ENDPOINTS } from "@/lib/oauth/config";
import { SUPPORTED_SCOPES } from "@/lib/oauth/store";
import { corsPreflight, metadataResponse } from "../shared";

export async function GET(request: Request) {
  const issuer = issuerUrl(request);

  const metadata: OAuthMetadata = {
    issuer,
    authorization_endpoint: `${issuer}${OAUTH_ENDPOINTS.authorize}`,
    token_endpoint: `${issuer}${OAUTH_ENDPOINTS.token}`,
    registration_endpoint: `${issuer}${OAUTH_ENDPOINTS.register}`,
    revocation_endpoint: `${issuer}${OAUTH_ENDPOINTS.revoke}`,
    scopes_supported: [...SUPPORTED_SCOPES],
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    // Nur S256. "plain" ist in OAuth 2.1 nicht mehr zulaessig, und ein
    // Server, der es anbietet, laedt genau den Downgrade ein, gegen den
    // PKCE gedacht ist.
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
  };

  return metadataResponse(metadata);
}

export const OPTIONS = corsPreflight;
