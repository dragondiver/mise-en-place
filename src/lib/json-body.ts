import { NextResponse } from "next/server";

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
