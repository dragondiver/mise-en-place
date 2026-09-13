/**
 * RFC 7591 — Dynamic Client Registration.
 *
 * claude.ai registriert sich selbst, bevor es den Nutzer durch den
 * Anmelde-Flow schickt. Ohne diesen Endpunkt muesste man client_id und
 * client_secret von Hand in den Connector-Einstellungen eintragen.
 */
import { z } from "zod";
import { registerClient } from "@/lib/oauth/store";

const registrationSchema = z.object({
  client_name: z.string().min(1).max(200).optional(),
  redirect_uris: z.array(z.string().url()).min(1),
  token_endpoint_auth_method: z.string().optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  scope: z.string().optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "invalid_client_metadata", error_description: "Body ist kein JSON" },
      { status: 400 },
    );
  }

  const parsed = registrationSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        error: "invalid_client_metadata",
        error_description: JSON.stringify(parsed.error.flatten().fieldErrors),
      },
      { status: 400 },
    );
  }

  // Nur https-Weiterleitungen. Ein http-Redirect wuerde den Code im Klartext
  // durchs Netz schicken; localhost ist fuer die lokale Entwicklung erlaubt.
  const invalid = parsed.data.redirect_uris.filter((uri) => {
    const u = new URL(uri);
    return u.protocol !== "https:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1";
  });
  if (invalid.length > 0) {
    return Response.json(
      {
        error: "invalid_redirect_uri",
        error_description: `Nur https (oder localhost) erlaubt: ${invalid.join(", ")}`,
      },
      { status: 400 },
    );
  }

  const confidential = parsed.data.token_endpoint_auth_method !== "none";
  const client = await registerClient({
    name: parsed.data.client_name ?? "Unbenannter MCP-Client",
    redirectUris: parsed.data.redirect_uris,
    confidential,
  });

  return Response.json(
    {
      client_id: client.clientId,
      ...(client.plainSecret ? { client_secret: client.plainSecret } : {}),
      client_name: client.name,
      redirect_uris: client.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: confidential ? "client_secret_post" : "none",
    },
    { status: 201 },
  );
}
