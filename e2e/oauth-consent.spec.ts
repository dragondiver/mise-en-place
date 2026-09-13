/**
 * Die Zustimmungsseite des MCP-Connectors — im echten Browser.
 *
 * Dieser Test existiert wegen eines Fehlers, den die HTTP-Tests nicht
 * fangen konnten: /api/oauth/authorize antwortet korrekt mit einem 303
 * zurueck zum OAuth-Client, aber Chrome prueft `form-action` auch gegen das
 * Ziel der Weiterleitung nach einem Formular-Absenden. Mit `form-action
 * 'self'` verwarf es diese Weiterleitung stumm — der Knopf "Zugriff
 * erlauben" tat scheinbar nichts, obwohl der Code serverseitig laengst
 * erzeugt war. Nur ein Klick in einem Browser zeigt das.
 */
import { test, expect } from "./fixtures";

const RUECKSPRUNG = "https://claude.ai/api/mcp/auth_callback";
const RUECKSPRUNG_HERKUNFT = "https://claude.ai";

/**
 * Warten, bis der Browser wirklich beim OAuth-Client gelandet ist.
 *
 * Bewusst ueber die Herkunft und nicht ueber ein Muster wie /claude\.ai/:
 * die Zeichenkette steht schon im redirect_uri-Parameter der
 * Zustimmungsseite, ein solches Muster traefe sofort zu und wuerde gar
 * nicht warten.
 */
const beimClientGelandet = (url: URL) => url.origin === RUECKSPRUNG_HERKUNFT;

// Die beiden Weiterleitungstests brauchen je rund 15 Sekunden. Das liegt
// am Abfangen einer cross-origin-Navigation, nicht an der App: ohne
// page.route ist derselbe Klick in unter einer Sekunde durch. `noWaitAfter`
// am Klick macht es nicht schneller, sondern nur unzuverlaessig — dann
// laeuft waitForURL in seinen Timeout. Ein erreichbares Ziel statt der
// Abfangung ginge auch, muesste aber cross-origin und https sein, sonst
// erlaubt `form-action 'self'` die Weiterleitung ohnehin und der Test
// bewiese nichts.
// base64url(sha256("e2e-verifier-mit-ausreichender-laenge")) — der Wert ist
// egal, die Seite verlangt nur eine S256-Challenge.
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

async function registriereClient(page: import("@playwright/test").Page, name: string) {
  const res = await page.request.post("/api/oauth/register", {
    data: {
      client_name: name,
      redirect_uris: [RUECKSPRUNG],
      token_endpoint_auth_method: "none",
    },
  });
  expect(res.status()).toBe(201);
  const { client_id } = (await res.json()) as { client_id: string };
  return client_id;
}

function zustimmungsUrl(clientId: string) {
  const p = new URLSearchParams({
    client_id: clientId,
    redirect_uri: RUECKSPRUNG,
    response_type: "code",
    scope: "recipes.read recipes.write",
    code_challenge: CHALLENGE,
    code_challenge_method: "S256",
    state: "e2e-state",
  });
  return `/de/oauth/authorize?${p}`;
}

/**
 * claude.ai ist aus der Testumgebung nicht erreichbar und soll es auch
 * nicht sein — die Weiterleitung wird abgefangen statt wirklich
 * ausgeliefert. Bewusst im Test selbst und nicht in einem beforeEach: dort
 * registriert, greift die Abfangung nicht.
 */
async function fangeRuecksprungAb(page: import("@playwright/test").Page) {
  await page.route("https://claude.ai/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<html>callback</html>" }),
  );
}

test.describe("OAuth-Zustimmungsseite", () => {
  test("zeigt die angefragten Rechte im Klartext, nicht als Schluessel", async ({
    authedPage: page,
  }) => {
    const clientId = await registriereClient(page, "E2E Rechte");
    await page.goto(zustimmungsUrl(clientId));

    await expect(page.getByText("Deine Rezepte lesen und durchsuchen")).toBeVisible();
    await expect(page.getByText("Rezepte anlegen, ändern und löschen")).toBeVisible();
    // next-intl faellt bei einem unerreichbaren Schluessel auf dessen Pfad
    // zurueck — der darf nirgends auf der Seite stehen.
    await expect(page.locator("body")).not.toContainText("oauth.scope");
  });

  test("leitet nach 'Zugriff erlauben' mit Code zum Client zurueck", async ({
    authedPage: page,
  }) => {
    await fangeRuecksprungAb(page);
    const clientId = await registriereClient(page, "E2E Zustimmung");
    await page.goto(zustimmungsUrl(clientId));

    await page.getByRole("button", { name: /Zugriff erlauben/i }).click();
    await page.waitForURL(beimClientGelandet, { timeout: 20_000, waitUntil: "commit" });

    const ziel = new URL(page.url());
    expect(ziel.origin + ziel.pathname).toBe(RUECKSPRUNG);
    expect(ziel.searchParams.get("code")).toBeTruthy();
    expect(ziel.searchParams.get("state")).toBe("e2e-state");
    expect(ziel.searchParams.get("error")).toBeNull();
  });

  test("leitet nach 'Ablehnen' ohne Code zurueck", async ({ authedPage: page }) => {
    await fangeRuecksprungAb(page);
    const clientId = await registriereClient(page, "E2E Ablehnung");
    await page.goto(zustimmungsUrl(clientId));

    await page.getByRole("button", { name: /Ablehnen/i }).click();
    await page.waitForURL(beimClientGelandet, { timeout: 20_000, waitUntil: "commit" });

    const ziel = new URL(page.url());
    expect(ziel.searchParams.get("error")).toBe("access_denied");
    expect(ziel.searchParams.get("code")).toBeNull();
  });

  test("bleibt bei einer fremden Ruecksprungadresse stehen, statt weiterzuleiten", async ({
    authedPage: page,
  }) => {
    const clientId = await registriereClient(page, "E2E Fremdziel");
    const p = new URLSearchParams({
      client_id: clientId,
      redirect_uri: "https://boeser-ort.example/abgriff",
      response_type: "code",
      scope: "recipes.read",
      code_challenge: CHALLENGE,
      code_challenge_method: "S256",
    });
    await page.goto(`/de/oauth/authorize?${p}`);

    // Kein Formular, kein Knopf — die Seite erklaert nur, warum Schluss ist.
    await expect(page.getByRole("button", { name: /Zugriff erlauben/i })).toHaveCount(0);
    await expect(page.getByText(/Rücksprungadresse/i)).toBeVisible();
  });
});
