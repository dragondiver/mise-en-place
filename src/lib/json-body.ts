import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-errors";

export type JsonBody = { ok: true; body: unknown } | { ok: false; response: NextResponse };

/**
 * Liest den Body als JSON. Ist er keins, kommt eine fertige 400-Antwort im
 * Fehlerformat der Agenten-API zurück (`{"error": "…"}`, docs/agent-api.md),
 * statt dass `request.json()` wirft und Next.js daraus eine 500 macht (#197).
 */
export async function readJsonBody(request: Request): Promise<JsonBody> {
  try {
    return { ok: true, body: await request.json() };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "body must be valid JSON" }, { status: 400 }),
    };
  }
}

// `any` wie bei request.json(): Die Routen prüfen den Inhalt danach selbst (zod).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WebJsonBody = { ok: true; body: any } | { ok: false; response: NextResponse };

/**
 * Wie readJsonBody, aber für die Web-Routen hinter den Seiten: Der Fehler
 * kommt als `invalid_input` im Format aus api-errors.ts (#303). Die Agenten-API
 * behält ihren eigenen Text, deshalb gibt es zwei Funktionen.
 */
export async function readWebJsonBody(request: Request): Promise<WebJsonBody> {
  try {
    return { ok: true, body: await request.json() };
  } catch {
    return { ok: false, response: apiError("invalid_input", 400) };
  }
}
