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

// Bewusst eine Adresse, die es nirgends gibt: .invalid ist per RFC 2606
// reserviert und loest nie auf. Der Test soll nicht davon abhaengen, ob ein
// fremder Dienst erreichbar ist — im CI ist claude.ai es naemlich, und es
// leitet die Callback-URL seinerseits weiter, woran ein Vergleich der
// End-URL scheitert. Cross-origin und https muss sie sein, sonst erlaubte
// `form-action 'self'` die Weiterleitung ohnehin und der Test bewiese nichts.
const RUECKSPRUNG = "https://connector.invalid/api/mcp/auth_callback";
// base64url(sha256(...)) — der Wert ist egal, die Seite verlangt nur eine
// S256-Challenge. Eingeloest wird der Code in diesen Tests nicht.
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
 * Die Navigation zum OAuth-Client beobachten.
 *
 * Beobachtet wird der *Versuch*, nicht das Ergebnis: genau den unterbindet
 * eine zu enge `form-action`-Direktive, und er ist unabhaengig davon, ob
 * das Ziel erreichbar ist (hier ist es das nie, siehe RUECKSPRUNG).
 *
 * Abfangen per page.route hilft hier uebrigens nicht: fuer Playwright ist
 * die Weiterleitung die Fortsetzung der urspruenglichen Anfrage an
 * /api/oauth/authorize, und die wurde bereits durchgewinkt — ein Handler
 * fuer die Zieladresse feuert gar nicht.
 */
function beobachteRuecksprung(page: import("@playwright/test").Page) {
  const versuch = page.waitForRequest(
    (req) => req.isNavigationRequest() && req.url().startsWith(RUECKSPRUNG),
    { timeout: 20_000 },
  );
  return async () => new URL((await versuch).url());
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
    const clientId = await registriereClient(page, "E2E Zustimmung");
    await page.goto(zustimmungsUrl(clientId));
    const ruecksprung = beobachteRuecksprung(page);

    await page.getByRole("button", { name: /Zugriff erlauben/i }).click();

    const ziel = await ruecksprung();
    expect(ziel.origin + ziel.pathname).toBe(RUECKSPRUNG);
    expect(ziel.searchParams.get("code")).toBeTruthy();
    expect(ziel.searchParams.get("state")).toBe("e2e-state");
    expect(ziel.searchParams.get("error")).toBeNull();
  });

  test("leitet nach 'Ablehnen' ohne Code zurueck", async ({ authedPage: page }) => {
    const clientId = await registriereClient(page, "E2E Ablehnung");
    await page.goto(zustimmungsUrl(clientId));
    const ruecksprung = beobachteRuecksprung(page);

    await page.getByRole("button", { name: /Ablehnen/i }).click();

    const ziel = await ruecksprung();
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
