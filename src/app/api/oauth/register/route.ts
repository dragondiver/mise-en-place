/**
 * RFC 7591 — Dynamic Client Registration.
 *
 * claude.ai registriert sich selbst, bevor es den Nutzer durch den
 * Anmelde-Flow schickt. Ohne diesen Endpunkt muesste man client_id und
 * client_secret von Hand in den Connector-Einstellungen eintragen.
 */
import { z } from "zod";
import { registerClient } from "@/lib/oauth/store";
import { checkRateLimit } from "@/lib/rate-limit";

// Ein Limit fuer alle Aufrufer zusammen, nicht pro IP: x-forwarded-for setzt
// der Aufrufer selbst, wer ihn bei jedem Aufruf wechselt, umginge ein Limit
// pro IP. Gemessen: 2 Registrierungen insgesamt in Produktion (beide beim
// Einrichten des claude.ai-Connectors). Schlimmstenfalls schoepft jemand das
// Limit aus und das Einrichten klappt eine Stunde lang nicht.
const REGISTER_LIMIT_MAX = 10;
const REGISTER_LIMIT_WINDOW_MS = 60 * 60_000;
// Fester Schluessel statt Nutzer-ID: die Registrierung ist unauthentifiziert.
const REGISTER_LIMIT_KEY = "oauth_register_global";
const REGISTER_LIMIT_ACTION = "oauth_register";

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

  // Erst nach der Validierung zaehlen, damit ungueltige Anfragen das
  // Kontingent nicht verbrauchen.
  if (
    !(await checkRateLimit(
      REGISTER_LIMIT_KEY,
      REGISTER_LIMIT_ACTION,
      REGISTER_LIMIT_WINDOW_MS,
      REGISTER_LIMIT_MAX,
    ))
  ) {
    return Response.json(
      {
        // RFC 7591 kennt keinen Code fuer Ueberlast; temporarily_unavailable
        // ist der passende aus dem OAuth-Register (RFC 6749, 4.1.2.1).
        error: "temporarily_unavailable",
        error_description: `Zu viele Client-Registrierungen, hoechstens ${REGISTER_LIMIT_MAX} pro Stunde. Bitte spaeter erneut versuchen.`,
      },
      // Obergrenze: spaetestens nach einem Fenster ist wieder Platz.
      { status: 429, headers: { "Retry-After": String(REGISTER_LIMIT_WINDOW_MS / 1000) } },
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
