/**
 * Integration tests für den MCP-Rezept-Connector.
 *
 * Geht durch den echten Weg: OAuth-Client registrieren, Code holen, Token
 * tauschen, und damit die Werkzeuge über /api/mcp aufrufen. Validator,
 * Transport und Datenbank sind echt; gemockt ist nur, was draussen liegt —
 * die next-auth-Session auf der Zustimmungsseite und der KI-Aufruf für die
 * Nährwerte.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL not set for integration tests");
  const adapter = new PrismaPg({ connectionString: url });
  const prisma = new PrismaClient({
    adapter,
    transactionOptions: { maxWait: 10000, timeout: 30000 },
  });
  return { prisma };
});

// Vollstaendig ersetzt, nicht teilweise: das echte Modul zieht next-auth
// nach, und das laeuft ausserhalb einer Next-Anfrage nicht.
vi.mock("@/lib/auth-helpers", () => ({
  requireFamily: vi.fn(),
  requireAuth: vi.fn(),
  unauthorized: () =>
    new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    }),
  badRequest: (msg: string) =>
    new Response(JSON.stringify({ error: msg }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    }),
}));

// Nährwerte kosten einen echten KI-Aufruf — hier nicht der Testgegenstand.
vi.mock("@/lib/ai", () => ({ estimateNutrition: vi.fn().mockResolvedValue(null) }));

import { POST as mcpPost } from "@/app/api/mcp/route";
import { POST as registerPost } from "@/app/api/oauth/register/route";
import { POST as authorizePost } from "@/app/api/oauth/authorize/route";
import { POST as tokenPost } from "@/app/api/oauth/token/route";
import { POST as revokePost } from "@/app/api/oauth/revoke/route";
import { GET as prMetadata } from "@/app/api/oauth/metadata/protected-resource/route";
import { GET as asMetadata } from "@/app/api/oauth/metadata/authorization-server/route";
import { requireFamily } from "@/lib/auth-helpers";
import { pkceChallengeFor } from "@/lib/oauth/store";
import { RECIPE_LIMITS } from "@/lib/validators";
import {
  createTestPrisma,
  seedTestFamily,
  cleanupTestFamily,
  type TestContext,
} from "../helpers/integration";

const prisma = createTestPrisma();
const BASIS = "http://localhost:3000";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

let ctx: TestContext;
let fremd: TestContext;
const clientDbIds: string[] = [];

// Die Registrierung hat ein Limit fuer alle Aufrufer zusammen (siehe
// src/app/api/oauth/register/route.ts). Dieser Schluessel muss dort gleich
// lauten; die Tests hier registrieren zusammen mehr als zehn Clients und
// raeumen den Zaehler deshalb vor jedem Test.
const REGISTER_LIMIT_SCHLUESSEL = { userId: "oauth_register_global", action: "oauth_register" };

// --- Hilfen -----------------------------------------------------------

function form(path: string, felder: Record<string, string>): Request {
  return new Request(`${BASIS}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(felder).toString(),
  });
}

/** Den ganzen OAuth-Flow einmal durchlaufen und ein Access-Token bekommen. */
async function holeToken(
  user: TestContext,
  scope = "recipes.read recipes.write",
): Promise<{ accessToken: string; refreshToken: string; clientId: string }> {
  const registrierung = await registerPost(
    new Request(`${BASIS}/api/oauth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: "Claude (Test)",
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: "none",
      }),
    }),
  );
  expect(registrierung.status).toBe(201);
  const { client_id } = await registrierung.json();

  const gemerkt = await prisma.oAuthClient.findUnique({ where: { clientId: client_id } });
  if (gemerkt) clientDbIds.push(gemerkt.id);

  const verifier = "test-verifier-mit-genug-laenge-0123456789";
  vi.mocked(requireFamily).mockResolvedValue({
    id: user.user.id,
    email: user.user.email,
    name: user.user.name,
    familyId: user.familyId,
    locale: "de",
    role: "user",
  });

  const entscheidung = await authorizePost(
    form("/api/oauth/authorize", {
      client_id,
      redirect_uri: REDIRECT,
      scope,
      state: "xyz",
      code_challenge: pkceChallengeFor(verifier),
      code_challenge_method: "S256",
      decision: "allow",
    }),
  );
  expect(entscheidung.status).toBe(303);
  const code = new URL(entscheidung.headers.get("location")!).searchParams.get("code")!;
  expect(code).toBeTruthy();

  const tokenAntwort = await tokenPost(
    form("/api/oauth/token", {
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      client_id,
      code_verifier: verifier,
    }),
  );
  expect(tokenAntwort.status).toBe(200);
  const tokens = await tokenAntwort.json();
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    clientId: client_id,
  };
}

let rpcId = 0;

/** Ein MCP-Werkzeug aufrufen und den Text der Antwort zurückgeben. */
async function rufeWerkzeug(
  token: string,
  name: string,
  args: Record<string, unknown>,
): Promise<{ text: string; isError: boolean }> {
  const response = await mcpPost(
    new Request(`${BASIS}/api/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++rpcId,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    }),
  );
  expect(response.status).toBe(200);
  const body = await response.json();
  if (body.error) throw new Error(`JSON-RPC-Fehler: ${JSON.stringify(body.error)}`);
  const result = body.result;
  return {
    text: (result.content ?? []).map((c: { text?: string }) => c.text ?? "").join("\n"),
    isError: result.isError === true,
  };
}

/** Die id aus einer Werkzeug-Antwort ziehen. */
function idAus(text: string): string {
  const treffer = text.match(/id: ([0-9a-f-]{36})/i);
  if (!treffer) throw new Error(`Keine id in: ${text}`);
  return treffer[1];
}

const AUBERGINE = {
  title: "Test-Aubergine",
  servings: 2,
  ingredients: [
    { name: "Auberginen", amount: 600, unit: "g", category: "Gemüse" },
    { name: "Knoblauch", amount: 4, unit: "stueck", category: "Gemüse" },
  ],
  steps: ["Auberginen salzen", "Anbraten", "Servieren"],
  tags: ["asiatisch"],
};

beforeAll(async () => {
  ctx = await seedTestFamily(prisma);
  fremd = await seedTestFamily(prisma);
});

afterAll(async () => {
  await prisma.rateLimitLog.deleteMany({ where: REGISTER_LIMIT_SCHLUESSEL });
  // Clients sind nicht familien-gebunden, also hier von Hand weg. Codes und
  // Tokens haengen per Cascade daran bzw. am Nutzer.
  if (clientDbIds.length > 0) {
    await prisma.oAuthClient.deleteMany({ where: { id: { in: clientDbIds } } });
  }
  await cleanupTestFamily(prisma, ctx.familyId);
  await cleanupTestFamily(prisma, fremd.familyId);
  await prisma.$disconnect();
});

beforeEach(async () => {
  vi.mocked(requireFamily).mockReset();
  await prisma.rateLimitLog.deleteMany({ where: REGISTER_LIMIT_SCHLUESSEL });
});

// --- Metadaten --------------------------------------------------------

describe("OAuth-Metadaten", () => {
  it("nennt den Authorization Server für die Ressource", async () => {
    const res = await prMetadata(new Request(`${BASIS}/.well-known/oauth-protected-resource`));
    const body = await res.json();
    expect(body.resource).toMatch(/\/api\/mcp$/);
    expect(body.authorization_servers).toHaveLength(1);
    expect(body.scopes_supported).toEqual(["recipes.read", "recipes.write"]);
  });

  it("bietet nur S256 an, nicht plain", async () => {
    const res = await asMetadata(new Request(`${BASIS}/.well-known/oauth-authorization-server`));
    const body = await res.json();
    expect(body.code_challenge_methods_supported).toEqual(["S256"]);
    expect(body.grant_types_supported).toContain("authorization_code");
    expect(body.grant_types_supported).toContain("refresh_token");
  });
});

// --- Auth -------------------------------------------------------------

describe("Zugang zu /api/mcp", () => {
  it("weist eine Anfrage ohne Token ab und sagt, wo es eins gibt", async () => {
    const res = await mcpPost(new Request(`${BASIS}/api/mcp`, { method: "POST", body: "{}" }));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("oauth-protected-resource");
  });

  it("weist ein erfundenes Token ab", async () => {
    const res = await mcpPost(
      new Request(`${BASIS}/api/mcp`, {
        method: "POST",
        headers: { Authorization: "Bearer ausgedacht" },
        body: "{}",
      }),
    );
    expect(res.status).toBe(401);
  });

  it("weist ein widerrufenes Token ab", async () => {
    const { accessToken, clientId } = await holeToken(ctx);
    await revokePost(form("/api/oauth/revoke", { token: accessToken, client_id: clientId }));

    const res = await mcpPost(
      new Request(`${BASIS}/api/mcp`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: "{}",
      }),
    );
    expect(res.status).toBe(401);
  });

  it("weist ein abgelaufenes Token ab", async () => {
    const { accessToken } = await holeToken(ctx);
    await prisma.oAuthToken.updateMany({
      where: { user: { id: ctx.user.id } },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const res = await mcpPost(
      new Request(`${BASIS}/api/mcp`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: "{}",
      }),
    );
    expect(res.status).toBe(401);

    // Für die folgenden Tests wieder gültig machen.
    await prisma.oAuthToken.updateMany({
      where: { user: { id: ctx.user.id } },
      data: { expiresAt: new Date(Date.now() + 3600_000) },
    });
  });
});

describe("Registrierungs-Limit", () => {
  function registriere(redirectUri: string): Promise<Response> {
    return registerPost(
      new Request(`${BASIS}/api/oauth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "Claude (Limit-Test)",
          redirect_uris: [redirectUri],
          token_endpoint_auth_method: "none",
        }),
      }),
    );
  }

  async function merkeClient(antwort: Response) {
    const { client_id } = await antwort.json();
    const gemerkt = await prisma.oAuthClient.findUnique({ where: { clientId: client_id } });
    if (gemerkt) clientDbIds.push(gemerkt.id);
  }

  it("laesst zehn Registrierungen pro Stunde durch und lehnt die elfte mit 429 ab", async () => {
    for (let i = 1; i <= 9; i++) {
      const antwort = await registriere(REDIRECT);
      expect(antwort.status, `Registrierung ${i}`).toBe(201);
      await merkeClient(antwort);
    }

    // Ungueltige Anfragen verbrauchen kein Kontingent: sonst waere die
    // zehnte gueltige Registrierung unten schon gesperrt.
    const ungueltig = await registriere("http://example.com/callback");
    expect(ungueltig.status).toBe(400);
    const keinJson = await registerPost(
      new Request(`${BASIS}/api/oauth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "kein json",
      }),
    );
    expect(keinJson.status).toBe(400);

    const zehnte = await registriere(REDIRECT);
    expect(zehnte.status).toBe(201);
    await merkeClient(zehnte);

    const clientsVorher = await prisma.oAuthClient.count();
    const elfte = await registriere(REDIRECT);
    // Ohne Limit legte die elfte einen Client an; der soll trotzdem weg.
    if (elfte.status === 201) await merkeClient(elfte.clone());
    expect(elfte.status).toBe(429);
    const koerper = await elfte.json();
    expect(koerper.error).toBe("temporarily_unavailable");
    expect(typeof koerper.error_description).toBe("string");
    expect(koerper.client_id).toBeUndefined();
    expect(elfte.headers.get("Retry-After")).toBe("3600");
    // Abgelehnt heisst: kein Client angelegt.
    expect(await prisma.oAuthClient.count()).toBe(clientsVorher);

    expect(await prisma.rateLimitLog.count({ where: REGISTER_LIMIT_SCHLUESSEL })).toBe(10);
  });
});

describe("Authorization-Code-Flow", () => {
  it("lässt denselben Code kein zweites Mal einlösen", async () => {
    const registrierung = await registerPost(
      new Request(`${BASIS}/api/oauth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "Doppelt",
          redirect_uris: [REDIRECT],
          token_endpoint_auth_method: "none",
        }),
      }),
    );
    const { client_id } = await registrierung.json();
    const gemerkt = await prisma.oAuthClient.findUnique({ where: { clientId: client_id } });
    if (gemerkt) clientDbIds.push(gemerkt.id);

    const verifier = "noch-ein-verifier-mit-genug-laenge-0123";
    vi.mocked(requireFamily).mockResolvedValue({
      id: ctx.user.id,
      email: ctx.user.email,
      name: ctx.user.name,
      familyId: ctx.familyId,
      locale: "de",
      role: "user",
    });
    const entscheidung = await authorizePost(
      form("/api/oauth/authorize", {
        client_id,
        redirect_uri: REDIRECT,
        scope: "recipes.read",
        code_challenge: pkceChallengeFor(verifier),
        code_challenge_method: "S256",
        decision: "allow",
      }),
    );
    const code = new URL(entscheidung.headers.get("location")!).searchParams.get("code")!;

    const felder = {
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      client_id,
      code_verifier: verifier,
    };
    expect((await tokenPost(form("/api/oauth/token", felder))).status).toBe(200);

    const zweiter = await tokenPost(form("/api/oauth/token", felder));
    expect(zweiter.status).toBe(400);
    expect((await zweiter.json()).error).toBe("invalid_grant");
  });

  it("weist einen falschen code_verifier ab", async () => {
    const registrierung = await registerPost(
      new Request(`${BASIS}/api/oauth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "PKCE",
          redirect_uris: [REDIRECT],
          token_endpoint_auth_method: "none",
        }),
      }),
    );
    const { client_id } = await registrierung.json();
    const gemerkt = await prisma.oAuthClient.findUnique({ where: { clientId: client_id } });
    if (gemerkt) clientDbIds.push(gemerkt.id);

    vi.mocked(requireFamily).mockResolvedValue({
      id: ctx.user.id,
      email: ctx.user.email,
      name: ctx.user.name,
      familyId: ctx.familyId,
      locale: "de",
      role: "user",
    });
    const entscheidung = await authorizePost(
      form("/api/oauth/authorize", {
        client_id,
        redirect_uri: REDIRECT,
        scope: "recipes.read",
        code_challenge: pkceChallengeFor("das-echte-geheimnis-0123456789ab"),
        code_challenge_method: "S256",
        decision: "allow",
      }),
    );
    const code = new URL(entscheidung.headers.get("location")!).searchParams.get("code")!;

    const antwort = await tokenPost(
      form("/api/oauth/token", {
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT,
        client_id,
        code_verifier: "etwas-ganz-anderes-0123456789abcdef",
      }),
    );
    expect(antwort.status).toBe(400);
    expect((await antwort.json()).error).toBe("invalid_grant");
  });

  it("leitet bei Ablehnung mit access_denied zurück, ohne Code", async () => {
    const registrierung = await registerPost(
      new Request(`${BASIS}/api/oauth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "Abgelehnt",
          redirect_uris: [REDIRECT],
          token_endpoint_auth_method: "none",
        }),
      }),
    );
    const { client_id } = await registrierung.json();
    const gemerkt = await prisma.oAuthClient.findUnique({ where: { clientId: client_id } });
    if (gemerkt) clientDbIds.push(gemerkt.id);

    vi.mocked(requireFamily).mockResolvedValue({
      id: ctx.user.id,
      email: ctx.user.email,
      name: ctx.user.name,
      familyId: ctx.familyId,
      locale: "de",
      role: "user",
    });
    const entscheidung = await authorizePost(
      form("/api/oauth/authorize", {
        client_id,
        redirect_uri: REDIRECT,
        scope: "recipes.read",
        code_challenge: pkceChallengeFor("verifier-0123456789abcdefghijkl"),
        code_challenge_method: "S256",
        decision: "deny",
      }),
    );
    const ziel = new URL(entscheidung.headers.get("location")!);
    expect(ziel.searchParams.get("error")).toBe("access_denied");
    expect(ziel.searchParams.get("code")).toBeNull();
  });

  it("gibt eine unbekannte redirect_uri nicht weiter, sondern bricht ab", async () => {
    const registrierung = await registerPost(
      new Request(`${BASIS}/api/oauth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "Offener Weiterleiter?",
          redirect_uris: [REDIRECT],
          token_endpoint_auth_method: "none",
        }),
      }),
    );
    const { client_id } = await registrierung.json();
    const gemerkt = await prisma.oAuthClient.findUnique({ where: { clientId: client_id } });
    if (gemerkt) clientDbIds.push(gemerkt.id);

    vi.mocked(requireFamily).mockResolvedValue({
      id: ctx.user.id,
      email: ctx.user.email,
      name: ctx.user.name,
      familyId: ctx.familyId,
      locale: "de",
      role: "user",
    });
    const antwort = await authorizePost(
      form("/api/oauth/authorize", {
        client_id,
        redirect_uri: "https://boeser-ort.example/abgriff",
        scope: "recipes.read",
        code_challenge: pkceChallengeFor("verifier-0123456789abcdefghijkl"),
        code_challenge_method: "S256",
        decision: "allow",
      }),
    );
    expect(antwort.status).toBe(400);
    expect(antwort.headers.get("location")).toBeNull();
  });
});

// --- Werkzeuge --------------------------------------------------------

describe("MCP-Werkzeuge", () => {
  let token: string;

  beforeAll(async () => {
    token = (await holeToken(ctx)).accessToken;
  });

  it("listet alle acht Werkzeuge", async () => {
    const response = await mcpPost(
      new Request(`${BASIS}/api/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 999, method: "tools/list" }),
      }),
    );
    const body = await response.json();
    const namen = body.result.tools.map((t: { name: string }) => t.name).sort();
    expect(namen).toEqual([
      "add_shopping_items",
      "create_recipe",
      "delete_recipe",
      "get_recipe",
      "get_shopping_list",
      "list_recent_recipes",
      "search_recipes",
      "update_recipe",
    ]);
    // Die Warengruppe ist kein Pflichtfeld (#397), nur der Name.
    const liste = body.result.tools.find((t: { name: string }) => t.name === "add_shopping_items");
    expect(liste.inputSchema.properties.items.items.required).toEqual(["name"]);
  });

  it("legt ein Rezept an und markiert es als KI-erzeugt", async () => {
    const { text } = await rufeWerkzeug(token, "create_recipe", {
      ...AUBERGINE,
      title: "Angelegtes Rezept",
    });
    const id = idAus(text);

    const gespeichert = await prisma.recipe.findUnique({
      where: { id },
      include: { ingredients: { include: { ingredient: true } }, tags: { include: { tag: true } } },
    });
    expect(gespeichert?.source).toBe("ai_generated");
    expect(gespeichert?.familyId).toBe(ctx.familyId);
    expect(gespeichert?.servings).toBe(2);
    expect(gespeichert?.instructions).toEqual(["Auberginen salzen", "Anbraten", "Servieren"]);
    expect(gespeichert?.ingredients.map((i) => i.ingredient.name).sort()).toEqual([
      "Auberginen",
      "Knoblauch",
    ]);
  });

  it("übersetzt Einheiten-Aliasse wie im Rest der App", async () => {
    const { text } = await rufeWerkzeug(token, "create_recipe", {
      title: "Rezept mit tbsp",
      servings: 2,
      ingredients: [{ name: "Sojasoße", amount: 2, unit: "tbsp", category: "Sonstiges" }],
      steps: ["Verrühren"],
    });
    const id = idAus(text);
    const zutat = await prisma.recipeIngredient.findFirst({ where: { recipeId: id } });
    expect(zutat?.unit).toBe("el");
  });

  it("erklärt bei einer unbekannten Einheit, was möglich ist, und legt nichts an", async () => {
    const vorher = await prisma.recipe.count({ where: { familyId: ctx.familyId } });
    const { text, isError } = await rufeWerkzeug(token, "create_recipe", {
      title: "Rezept mit Unsinn-Einheit",
      servings: 2,
      ingredients: [{ name: "Mehl", amount: 2, unit: "eimer", category: "Sonstiges" }],
      steps: ["Rühren"],
    });
    expect(isError).toBe(true);
    expect(text).toContain("nichts gespeichert");
    expect(text).toContain("prise");
    expect(await prisma.recipe.count({ where: { familyId: ctx.familyId } })).toBe(vorher);
  });

  it("lehnt einen zu langen Schritt ab und legt nichts an (#92)", async () => {
    const vorher = await prisma.recipe.count({ where: { familyId: ctx.familyId } });
    const { text, isError } = await rufeWerkzeug(token, "create_recipe", {
      ...AUBERGINE,
      title: "Rezept mit Roman als Schritt",
      steps: ["a".repeat(RECIPE_LIMITS.instructionMaxLength + 1)],
    });
    expect(isError).toBe(true);
    expect(text).toContain("nichts gespeichert");
    expect(text).toContain("instructions.0");
    expect(await prisma.recipe.count({ where: { familyId: ctx.familyId } })).toBe(vorher);
  });

  it("lehnt beim Ändern zu viele Tags ab und lässt das Rezept stehen (#92)", async () => {
    const angelegt = await rufeWerkzeug(token, "create_recipe", {
      ...AUBERGINE,
      title: "Zu viele Tags",
    });
    const id = idAus(angelegt.text);

    const { text, isError } = await rufeWerkzeug(token, "update_recipe", {
      id,
      tags: Array.from({ length: RECIPE_LIMITS.tagsMaxCount + 1 }, (_, i) => `tag${i}`),
    });
    expect(isError).toBe(true);
    expect(text).toContain("tags");

    const nachher = await prisma.recipe.findUnique({
      where: { id },
      include: { tags: { include: { tag: true } } },
    });
    expect(nachher?.tags.map((t) => t.tag.name)).toEqual(["asiatisch"]);
  });

  it("weist auf ein vorhandenes Rezept mit gleichem Titel hin, statt einen Zwilling anzulegen", async () => {
    const titel = "Doppelt gemoppelt";
    await rufeWerkzeug(token, "create_recipe", { ...AUBERGINE, title: titel });

    const { text } = await rufeWerkzeug(token, "create_recipe", { ...AUBERGINE, title: titel });
    expect(text).toContain("Es gibt schon ein Rezept");
    expect(await prisma.recipe.count({ where: { familyId: ctx.familyId, title: titel } })).toBe(1);

    // Mit force wird trotzdem ein zweites angelegt.
    await rufeWerkzeug(token, "create_recipe", { ...AUBERGINE, title: titel, force: true });
    expect(await prisma.recipe.count({ where: { familyId: ctx.familyId, title: titel } })).toBe(2);
  });

  it("findet ein Rezept über eine Zutat, nicht nur über den Titel", async () => {
    await rufeWerkzeug(token, "create_recipe", {
      title: "Etwas ganz anderes",
      servings: 2,
      ingredients: [{ name: "Pastinake", amount: 300, unit: "g", category: "Gemüse" }],
      steps: ["Schälen"],
    });

    const { text } = await rufeWerkzeug(token, "search_recipes", { query: "Pastinake" });
    expect(text).toContain("Etwas ganz anderes");
  });

  it("findet ein Rezept über ein Tag", async () => {
    // Eigenes Rezept anlegen, damit der Test auch allein (-t, it.only) läuft.
    await rufeWerkzeug(token, "create_recipe", { ...AUBERGINE, title: "Über das Tag gefunden" });

    const { text } = await rufeWerkzeug(token, "search_recipes", { query: "asiatisch" });
    expect(text).toContain("Über das Tag gefunden");
  });

  it("liest ein Rezept vollständig", async () => {
    const angelegt = await rufeWerkzeug(token, "create_recipe", {
      ...AUBERGINE,
      title: "Zum Lesen",
    });
    const id = idAus(angelegt.text);

    const { text } = await rufeWerkzeug(token, "get_recipe", { id });
    expect(text).toContain("Zum Lesen");
    expect(text).toContain("600 g Auberginen");
    expect(text).toContain("1. Auberginen salzen");
  });

  it("ändert nur die geschickten Felder und lässt die Tags stehen", async () => {
    const angelegt = await rufeWerkzeug(token, "create_recipe", {
      ...AUBERGINE,
      title: "Zum Ändern",
    });
    const id = idAus(angelegt.text);

    await rufeWerkzeug(token, "update_recipe", { id, servings: 6 });

    const nachher = await prisma.recipe.findUnique({
      where: { id },
      include: { tags: { include: { tag: true } } },
    });
    expect(nachher?.servings).toBe(6);
    // Das ist der Punkt: ein Update mit nur `servings` darf die Tags nicht
    // zurücksetzen, obwohl das Schema für sie einen Vorgabewert kennt.
    expect(nachher?.tags.map((t) => t.tag.name)).toEqual(["asiatisch"]);
    expect(nachher?.source).toBe("ai_generated");
  });

  it("update_recipe does not change sourceUrl (#421)", async () => {
    const angelegt = await rufeWerkzeug(token, "create_recipe", {
      ...AUBERGINE,
      title: "Source stays",
      sourceUrl: "https://original.com",
    });
    const id = idAus(angelegt.text);

    await rufeWerkzeug(token, "update_recipe", { id, servings: 3, sourceUrl: "https://other.example" });

    const nachher = await prisma.recipe.findUnique({ where: { id } });
    expect(nachher?.servings).toBe(3);
    expect(nachher?.sourceUrl).toBe("https://original.com");
  });

  it("leert veraltete Komponenten, wenn sich Schritte ändern; Unverändertes lässt sie stehen (#379)", async () => {
    const angelegt = await rufeWerkzeug(token, "create_recipe", { ...AUBERGINE, title: "Mit Komponenten" });
    const id = idAus(angelegt.text);
    const komponenten = [{ name: "Aubergine", ingredients: [{ name: "Auberginen" }], instructions: ["Salzen"] }];
    await prisma.recipe.update({ where: { id }, data: { components: komponenten } });
    const lese = async () => (await prisma.recipe.findUniqueOrThrow({ where: { id } })).components;

    const unveraendert = await rufeWerkzeug(token, "update_recipe", { id, servings: 3, steps: AUBERGINE.steps });
    expect(unveraendert.isError).toBe(false);
    expect(await lese()).toEqual(komponenten);

    await rufeWerkzeug(token, "update_recipe", { id, steps: ["Nur noch braten"] });
    expect(await lese()).toBeNull();
  });

  it("meldet sich, wenn beim Ändern kein Feld angegeben wurde", async () => {
    const angelegt = await rufeWerkzeug(token, "create_recipe", {
      ...AUBERGINE,
      title: "Ohne Änderung",
    });
    const { text, isError } = await rufeWerkzeug(token, "update_recipe", {
      id: idAus(angelegt.text),
    });
    expect(isError).toBe(true);
    expect(text).toContain("Kein Feld");
  });

  it("löscht ein Rezept, das nicht im Plan steht", async () => {
    const angelegt = await rufeWerkzeug(token, "create_recipe", {
      ...AUBERGINE,
      title: "Zum Löschen",
    });
    const id = idAus(angelegt.text);

    const { text } = await rufeWerkzeug(token, "delete_recipe", { id });
    expect(text).toContain("gelöscht");
    expect(await prisma.recipe.findUnique({ where: { id } })).toBeNull();
  });

  it("löscht NICHT, solange das Rezept im Wochenplan steht", async () => {
    const angelegt = await rufeWerkzeug(token, "create_recipe", {
      ...AUBERGINE,
      title: "Steht im Plan",
    });
    const id = idAus(angelegt.text);

    const morgen = new Date();
    morgen.setDate(morgen.getDate() + 1);
    morgen.setHours(0, 0, 0, 0);
    await prisma.mealPlan.create({
      data: {
        date: morgen,
        mealType: "dinner",
        recipeId: id,
        userId: ctx.user.id,
        familyId: ctx.familyId,
      },
    });

    const gesperrt = await rufeWerkzeug(token, "delete_recipe", { id });
    expect(gesperrt.text).toContain("Nicht gelöscht");
    expect(gesperrt.text).toContain("Wochenplan");
    expect(await prisma.recipe.findUnique({ where: { id } })).not.toBeNull();

    // Erst mit ausdrücklicher Bestätigung.
    const bestaetigt = await rufeWerkzeug(token, "delete_recipe", { id, confirm: true });
    expect(bestaetigt.text).toContain("gelöscht");
    expect(await prisma.recipe.findUnique({ where: { id } })).toBeNull();
  });

  it("meldet ein unbekanntes Rezept, statt still nichts zu tun", async () => {
    const { text, isError } = await rufeWerkzeug(token, "get_recipe", {
      id: "00000000-0000-0000-0000-000000000000",
    });
    expect(isError).toBe(true);
    expect(text).toContain("Kein Rezept");
  });
});

// --- Abgrenzung -------------------------------------------------------

describe("Familien-Grenze", () => {
  it("zeigt und ändert keine Rezepte einer fremden Familie", async () => {
    const meins = await holeToken(ctx);
    const angelegt = await rufeWerkzeug(meins.accessToken, "create_recipe", {
      ...AUBERGINE,
      title: "Nur für meine Familie",
    });
    const id = idAus(angelegt.text);

    const fremdes = await holeToken(fremd);

    const gelesen = await rufeWerkzeug(fremdes.accessToken, "get_recipe", { id });
    expect(gelesen.isError).toBe(true);

    const gesucht = await rufeWerkzeug(fremdes.accessToken, "search_recipes", {
      query: "Nur für meine Familie",
    });
    expect(gesucht.text).toContain("Nichts gefunden");

    const geaendert = await rufeWerkzeug(fremdes.accessToken, "update_recipe", {
      id,
      servings: 99,
    });
    expect(geaendert.isError).toBe(true);

    const geloescht = await rufeWerkzeug(fremdes.accessToken, "delete_recipe", {
      id,
      confirm: true,
    });
    expect(geloescht.isError).toBe(true);

    // Und das Rezept steht unverändert da.
    const unberuehrt = await prisma.recipe.findUnique({ where: { id } });
    expect(unberuehrt?.servings).toBe(2);
  });
});

describe("Scopes", () => {
  it("lässt einen Nur-Lese-Zugang lesen, aber nicht schreiben", async () => {
    const nurLesen = await holeToken(ctx, "recipes.read");

    const gesucht = await rufeWerkzeug(nurLesen.accessToken, "search_recipes", { query: "" });
    expect(gesucht.isError).toBe(false);

    const angelegt = await rufeWerkzeug(nurLesen.accessToken, "create_recipe", {
      ...AUBERGINE,
      title: "Darf nicht entstehen",
    });
    expect(angelegt.isError).toBe(true);
    expect(angelegt.text).toContain("nur lesen");
    expect(
      await prisma.recipe.count({
        where: { familyId: ctx.familyId, title: "Darf nicht entstehen" },
      }),
    ).toBe(0);
  });
});

describe("Feld leeren und Warengruppe am Rezept (#403, #406)", () => {
  it("update_recipe leert mit null, create_recipe nimmt jede Warengruppe", async () => {
    const token = (await holeToken(ctx)).accessToken;
    const name = `WG-MCP-${Math.random().toString(36).slice(2, 8)}`;
    const angelegt = await rufeWerkzeug(token, "create_recipe", {
      ...AUBERGINE,
      title: name,
      description: "Alt",
      prepTime: 10,
      cookTime: 20,
      ingredients: [{ name, amount: 1, unit: "g", category: "Obst und so" }],
    });
    expect(angelegt.isError).toBe(false);
    const id = idAus(angelegt.text);
    expect((await prisma.ingredient.findUniqueOrThrow({ where: { name } })).category).toBe("Sonstiges");

    const geaendert = await rufeWerkzeug(token, "update_recipe", { id, description: null, cookTime: null });
    expect(geaendert.isError).toBe(false);
    const r = await prisma.recipe.findUniqueOrThrow({ where: { id } });
    expect([r.description, r.prepTime, r.cookTime]).toEqual([null, 10, null]);

    await prisma.recipe.delete({ where: { id } });
    await prisma.ingredient.delete({ where: { name } });
  });

  it("veröffentlicht null für die drei Felder von update_recipe", async () => {
    const token = (await holeToken(ctx)).accessToken;
    const response = await mcpPost(
      new Request(`${BASIS}/api/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/list" }),
      }),
    );
    const { result } = await response.json();
    const werkzeug = result.tools.find((t: { name: string }) => t.name === "update_recipe");
    for (const feld of ["description", "prepTime", "cookTime"]) {
      // zod publishes either `type: [..., "null"]` or an `anyOf` with a null branch.
      expect(JSON.stringify(werkzeug.inputSchema.properties[feld])).toContain('"null"');
    }
    expect(werkzeug.description).toContain("null");
  });
});

describe("Einkaufsliste", () => {
  let token: string;
  let listId: string;

  beforeAll(async () => {
    token = (await holeToken(ctx)).accessToken;
    const liste = await prisma.shoppingList.create({
      data: {
        familyId: ctx.familyId,
        name: "MCP-Testliste",
        startDate: new Date("2026-11-16"),
        endDate: new Date("2026-11-22"),
      },
    });
    listId = liste.id;
  });

  afterAll(async () => {
    // Zutaten sind familienübergreifend und fallen nicht mit der Familie weg.
    await prisma.shoppingItem.deleteMany({ where: { shoppingListId: listId } });
    await prisma.ingredient.deleteMany({ where: { name: { startsWith: "MCP-" } } });
  });

  it("Name bis 300 Zeichen, unbekannte Warengruppe wird Sonstiges (#397)", async () => {
    const name = `MCP-${Math.random().toString(36).slice(2, 8)}`.padEnd(300, "x");
    const { isError } = await rufeWerkzeug(token, "add_shopping_items", {
      items: [{ name, category: "Obst und so" }],
    });
    expect(isError).toBe(false);
    const zutat = await prisma.ingredient.findUniqueOrThrow({ where: { name } });
    expect(zutat.category).toBe("Sonstiges");
    await prisma.shoppingItem.deleteMany({ where: { ingredientId: zutat.id } });
    await prisma.ingredient.delete({ where: { id: zutat.id } });
  });

  it("setzt einen Artikel auf die Liste und führt eine zweite Meldung zusammen", async () => {
    const erst = await rufeWerkzeug(token, "add_shopping_items", {
      items: [{ name: "MCP-Pfefferkörner", unit: "Packung", category: "Gewürze & Kräuter" }],
    });
    expect(erst.isError).toBe(false);
    expect(erst.text).toContain("MCP-Testliste");

    await rufeWerkzeug(token, "add_shopping_items", {
      items: [{ name: "MCP-Pfefferkörner", amount: 1, unit: "packung" }],
    });

    const zeilen = await prisma.shoppingItem.findMany({
      where: { shoppingListId: listId, ingredient: { name: "MCP-Pfefferkörner" } },
    });
    expect(zeilen).toHaveLength(1);
    expect(Number(zeilen[0].amount)).toBe(2);
    expect(zeilen[0].unit).toBe("packung");
    expect(zeilen[0].isManual).toBe(true);

    const gelesen = await rufeWerkzeug(token, "get_shopping_list", {});
    expect(gelesen.text).toContain("MCP-Pfefferkörner (2 packung)");
  });

  it("zeigt bei Menge 0 keine Klammer (Salz und Pfeffer aus Rezepten, #370)", async () => {
    const zutat = await prisma.ingredient.create({ data: { name: "MCP-Pfeffer", category: "Gewürze & Kräuter" } });
    await prisma.shoppingItem.create({
      data: { shoppingListId: listId, ingredientId: zutat.id, amount: 0, unit: "prise", isManual: false },
    });

    const gelesen = await rufeWerkzeug(token, "get_shopping_list", {});

    expect(gelesen.text).toMatch(/- MCP-Pfeffer(\n|$)/);
    expect(gelesen.text).not.toContain("MCP-Pfeffer (");
  });

  it("weist einen Namen nur aus Leerzeichen ab, ohne eine leere Zutat anzulegen (#382)", async () => {
    const vorher = await prisma.shoppingItem.count({ where: { shoppingListId: listId } });
    const { isError } = await rufeWerkzeug(token, "add_shopping_items", { items: [{ name: "   " }] });
    expect(isError).toBe(true);
    expect(await prisma.shoppingItem.count({ where: { shoppingListId: listId } })).toBe(vorher);
    expect(await prisma.ingredient.count({ where: { name: "" } })).toBe(0);
  });

  it("setzt bei einer unbekannten Einheit gar nichts, auch nicht die gültigen Artikel", async () => {
    const vorher = await prisma.shoppingItem.count({ where: { shoppingListId: listId } });
    const { text, isError } = await rufeWerkzeug(token, "add_shopping_items", {
      items: [
        { name: "MCP-Salz", unit: "g", amount: 500 },
        { name: "MCP-Milch", unit: "Kanister" },
      ],
    });
    expect(isError).toBe(true);
    expect(text).toContain("Kanister");
    expect(await prisma.shoppingItem.count({ where: { shoppingListId: listId } })).toBe(vorher);
  });

  it("lässt einen Nur-Lese-Zugang nichts auf die Liste setzen", async () => {
    const nurLesen = await holeToken(ctx, "recipes.read");
    const { isError, text } = await rufeWerkzeug(nurLesen.accessToken, "add_shopping_items", {
      items: [{ name: "MCP-Verboten" }],
    });
    expect(isError).toBe(true);
    expect(text).toContain("nur lesen");
  });

  it("schreibt nie in die Liste einer fremden Familie", async () => {
    const fremdesToken = (await holeToken(fremd)).accessToken;
    const { isError } = await rufeWerkzeug(fremdesToken, "add_shopping_items", {
      items: [{ name: "MCP-Fremd" }],
    });
    // Die fremde Familie hat keine Liste — also Fehler, und meine bleibt sauber.
    expect(isError).toBe(true);
    expect(
      await prisma.shoppingItem.count({
        where: { shoppingListId: listId, ingredient: { name: "MCP-Fremd" } },
      }),
    ).toBe(0);
  });
});

describe("Refresh", () => {
  it("tauscht ein Refresh-Token gegen ein neues Paar und entwertet das alte", async () => {
    const { refreshToken, clientId } = await holeToken(ctx);

    const erneuert = await tokenPost(
      form("/api/oauth/token", {
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: clientId,
      }),
    );
    expect(erneuert.status).toBe(200);
    const neu = await erneuert.json();
    expect(neu.access_token).toBeTruthy();

    // Das neue Token trägt.
    const gesucht = await rufeWerkzeug(neu.access_token, "search_recipes", { query: "" });
    expect(gesucht.isError).toBe(false);

    // Das alte Refresh-Token ist verbraucht (Rotation).
    const nochmal = await tokenPost(
      form("/api/oauth/token", {
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: clientId,
      }),
    );
    expect(nochmal.status).toBe(400);
  });
});
