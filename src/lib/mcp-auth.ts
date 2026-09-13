/**
 * Die eine Stelle, an der ein MCP-Aufruf zu einem Nutzer wird.
 *
 * Absichtlich eine einzige Funktion: der OAuth-Flow bei
 * claude.ai-Connectoren ist dokumentiert unzuverlässig (Tokens, die nie per
 * Refresh erneuert werden — anthropics/claude-ai-mcp#247; Callbacks mit
 * „Method Not Allowed" — #313; Flows, die nach der Anmeldung stehenbleiben
 * — #291). Falls uns das im Betrieb ärgert, ist ein Rückfall auf einen
 * geheimen Pfad — so machen es `home-mcp` und `sprachkurs-mcp` auf dem
 * Raspi — eine Änderung hier und sonst nirgends.
 */
import type { Actor } from "@/lib/recipes";
import { verifyAccessToken, type Scope } from "@/lib/oauth/store";

export type McpPrincipal = Actor & { scopes: Scope[]; clientId: string };

/**
 * Den Bearer-Token aus der Anfrage prüfen.
 *
 * Gibt `null` für alles, was nicht trägt. Der Aufrufer antwortet darauf mit
 * 401 plus `WWW-Authenticate`, damit claude.ai weiss, wo es sich ein Token
 * holen kann.
 */
export async function authenticateMcpRequest(request: Request): Promise<McpPrincipal | null> {
  const header = request.headers.get("authorization");
  if (!header?.toLowerCase().startsWith("bearer ")) return null;

  const token = header.slice(7).trim();
  if (!token) return null;

  const verified = await verifyAccessToken(token);
  if (!verified) return null;

  return {
    userId: verified.userId,
    familyId: verified.familyId,
    clientId: verified.clientId,
    scopes: verified.scopes,
  };
}

/** Schreibende Werkzeuge verlangen `recipes.write`. */
export function canWrite(principal: McpPrincipal): boolean {
  return principal.scopes.includes("recipes.write");
}

/**
 * Die 401-Antwort mit dem Hinweis auf die Protected-Resource-Metadaten.
 *
 * Ohne diesen Header weiss ein MCP-Client nicht, welchen Authorization
 * Server er ansprechen soll, und der Connector bleibt stumm.
 */
export function unauthorizedResponse(resourceMetadataUrl: string): Response {
  return Response.json(
    { error: "invalid_token", error_description: "Gültiger Bearer-Token erforderlich" },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": `Bearer resource_metadata="${resourceMetadataUrl}"`,
        "Access-Control-Allow-Origin": "*",
      },
    },
  );
}
