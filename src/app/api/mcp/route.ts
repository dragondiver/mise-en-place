/**
 * Der MCP-Endpunkt für den claude.ai-Custom-Connector.
 *
 * Streamable HTTP über die web-standard-Variante des SDK: Next.js-Route-
 * Handler bekommen ein `Request` und geben ein `Response` zurück, genau das
 * nimmt dieser Transport. (Die Express-Variante des SDK und seine
 * OAuth-Router-Helfer sind Node-req/res-basiert und passen hier nicht —
 * deshalb liegen die OAuth-Endpunkte als eigene Route-Handler daneben.)
 *
 * Stateless, also eine Transport-Instanz je Anfrage: dann ist es egal, auf
 * welcher Instanz eine Anfrage landet, und ein Neustart auf Railway reisst
 * keine Sitzung ab.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authenticateMcpRequest, unauthorizedResponse } from "@/lib/mcp-auth";
import { registerRecipeTools } from "@/lib/mcp/tools";
import { registerShoppingTools } from "@/lib/mcp/shopping-tools";
import { issuerUrl } from "@/lib/oauth/config";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version, Mcp-Session-Id",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, WWW-Authenticate",
};

async function handle(request: Request): Promise<Response> {
  const principal = await authenticateMcpRequest(request);
  if (!principal) {
    return unauthorizedResponse(`${issuerUrl(request)}/.well-known/oauth-protected-resource`);
  }

  const server = new McpServer(
    { name: "mise-en-place", version: "1.0.0" },
    {
      instructions:
        "Rezepte in mise-en-place anlegen, suchen, lesen, ändern und löschen; " +
        "Artikel auf die Einkaufsliste setzen und sie lesen. " +
        "Vor dem Löschen immer nachfragen — es gibt keinen Papierkorb.",
    },
  );
  registerRecipeTools(server, principal);
  registerShoppingTools(server, principal);

  const transport = new WebStandardStreamableHTTPServerTransport({
    // Stateless: kein Sitzungs-Gedächtnis zwischen Anfragen.
    sessionIdGenerator: undefined,
    // Einfache JSON-Antworten statt SSE — die Werkzeuge hier antworten in
    // einem Zug, es gibt nichts zu streamen.
    enableJsonResponse: true,
  });

  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request);
    const headers = new Headers(response.headers);
    for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
    return new Response(response.body, { status: response.status, headers });
  } finally {
    await transport.close();
    await server.close();
  }
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS });
}
