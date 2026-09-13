/**
 * RFC 7009 — Token Revocation.
 *
 * Antwortet auch fuer ein unbekanntes Token mit 200: der Aufrufer soll
 * nicht erfahren, ob es das Token je gab.
 */
import { clientSecretMatches, getClient, revokeToken } from "@/lib/oauth/store";

export async function POST(request: Request) {
  const form = new URLSearchParams(await request.text());
  const token = form.get("token");
  const clientId = form.get("client_id");

  if (clientId) {
    const client = await getClient(clientId);
    if (!client || !clientSecretMatches(client, form.get("client_secret"))) {
      return Response.json({ error: "invalid_client" }, { status: 401 });
    }
  }

  if (token) await revokeToken(token);
  return new Response(null, { status: 200 });
}
