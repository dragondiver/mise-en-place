/**
 * Gemeinsames fuer die beiden Metadaten-Dokumente.
 *
 * Beide muessen cross-origin lesbar sein: claude.ai holt sie aus dem
 * Browser des Nutzers, nicht vom eigenen Server.
 */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version",
};

export function metadataResponse(metadata: unknown): Response {
  return Response.json(metadata, {
    headers: {
      ...CORS,
      // Die Dokumente aendern sich nur mit einem Deploy.
      "Cache-Control": "public, max-age=300",
    },
  });
}

export function corsPreflight(): Response {
  return new Response(null, { status: 204, headers: CORS });
}
