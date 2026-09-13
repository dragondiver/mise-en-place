/**
 * RFC 9728 — Protected Resource Metadata.
 *
 * Sagt claude.ai, welcher Authorization Server fuer /api/mcp zustaendig
 * ist. Erreichbar unter /.well-known/oauth-protected-resource (und unter
 * dem ressourcenspezifischen Pfad mit /api/mcp dahinter) — beide Formen
 * kommen vor, beide zeigen per Rewrite hierher.
 */
import type { OAuthProtectedResourceMetadata } from "@modelcontextprotocol/sdk/shared/auth.js";
import { issuerUrl, resourceUrl } from "@/lib/oauth/config";
import { SUPPORTED_SCOPES } from "@/lib/oauth/store";
import { corsPreflight, metadataResponse } from "../shared";

export async function GET(request: Request) {
  const metadata: OAuthProtectedResourceMetadata = {
    resource: resourceUrl(request),
    authorization_servers: [issuerUrl(request)],
    scopes_supported: [...SUPPORTED_SCOPES],
    bearer_methods_supported: ["header"],
    resource_name: "mise-en-place — Rezepte",
  };

  return metadataResponse(metadata);
}

export const OPTIONS = corsPreflight;
