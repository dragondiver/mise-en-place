/**
 * Screenshots für die Projektseite (mise-en-place#264): Weboberfläche am Desktop
 * (1440 × 900) und Küchen-Display /kd (1280 × 800), je auf Deutsch und Englisch.
 *
 * Startet einen eigenen Next-Dev-Server auf Port 3000 und den Rezeptfoto-Server auf Port 3100.
 * Der Server bekommt nur eine kleine, ausdrückliche Umgebung: Resend und Anthropic mit den
 * Platzhaltern aus playwright.config.ts, alle anderen externen Dienste, die der Code oder
 * .env.example nennen (R2, Google, AGENT_SECRET, ...), leer. Next lädt zwar .env und .env.local
 * aus dem Repo, füllt damit aber nur Variablen auf, die in der Umgebung fehlen; ausdrücklich
 * gesetzte, auch leere, gewinnen. Ein Name, den weder der Code noch .env.example kennen, käme
 * aus einer .env im Repo durch. Läuft auf Port 3000 oder 3100 schon etwas,
 * bricht das Skript ab: ein fremder Dev-Server mit echten Schlüsseln wird nie benutzt.
 *
 * Voraussetzung: Datenbank mise_test migriert, seed.ts gelaufen.
 *
 *   AUTH_SECRET=ci-dummy-secret-not-for-production \
 *   DATABASE_URL=postgresql://postgres:postgres@localhost:5432/mise_test \
 *     npx tsx scripts/schaufenster/screenshots.ts
 *
 * Mit --nur-server startet es nur die beiden Server und wartet (für die iPhone-Bilder,
 * siehe iphone.sh).
 *
 * Ergebnis: docs/projekt/bilder/<web|kd>-<ansicht>-<de|en>.webp. Die App kennt keinen
 * Dunkelmodus (DESIGN.md), deshalb gibt es nur hell.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { mkdir } from "node:fs/promises";
import { chromium, type Page } from "@playwright/test";
import { ANMELDUNG, BILDER_URL, pruefeDatenbank } from "./seed";
import { starteBilderServer } from "./bilder-server";
import { alsWebp } from "./webp";
import { REZEPTE, type Sprache } from "./rezepte";

const PORT = 3000;
const BASIS = `http://localhost:${PORT}`;
const ZIEL = path.resolve("docs/projekt/bilder");

type Ansicht = {
  name: string;
  pfad: (l: Sprache, id: (i: number) => string) => string;
  /** ganze Seite statt nur das Fenster */
  ganzeSeite?: boolean;
  /** Schritte nach dem Laden, z. B. eine Eingabe */
  vorher?: (p: Page, l: Sprache) => Promise<void>;
};

/**
 * Die Vorschau eines URL-Imports, mit abgefangener Antwort: Der Server ruft keine
 * fremde Seite ab und keine KI. Gezeigt wird das Kichererbsen-Curry samt Foto.
 */
async function importVorschau(page: Page, l: Sprache): Promise<void> {
  const r = REZEPTE[9];
  await page.route("**/api/recipes/import/preview", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        recipes: [{
          title: r[l].titel,
          description: r[l].beschreibung,
          servings: r.portionen,
          prepTime: r.vorbereiten,
          cookTime: r.kochen,
          instructions: r[l].schritte,
          ingredients: r.zutaten.map((z) => ({ name: z[l], amount: z.menge, unit: z.einheit })),
          imageUrl: `${BILDER_URL}/${r.bild}.jpg`,
        }],
      }),
    }),
  );
  await page.locator('input[type="url"]').fill(
    l === "de"
      ? "https://www.beispiel-rezepte.example/kichererbsen-curry"
      : "https://www.example-recipes.example/chickpea-curry",
  );
  await page.locator('input[type="url"]').press("Enter");
  await page.getByText(r[l].titel).first().waitFor({ timeout: 15_000 });
}

const WEB: Ansicht[] = [
  { name: "rezepte", pfad: (l) => `/${l}` },
  { name: "rezept", pfad: (l, id) => `/${l}/recipes/${id(0)}`, ganzeSeite: true },
  { name: "kalender", pfad: (l) => `/${l}/calendar` },
  { name: "einkaufsliste", pfad: (l) => `/${l}/shopping` },
  { name: "kochbuch", pfad: (l) => `/${l}/kochbuch` },
  { name: "import", pfad: (l) => `/${l}/recipes/import`, vorher: importVorschau },
];

const KD: Ansicht[] = [
  { name: "auswahl", pfad: (l) => `/${l}/kd/recipes` },
  { name: "uebersicht", pfad: (l, id) => `/${l}/kd/recipes/${id(2)}/overview` },
  { name: "kochen", pfad: (l, id) => `/${l}/kd/recipes/${id(2)}?servings=4` },
];

function portBelegt(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect(port, "127.0.0.1");
    s.once("connect", () => (s.destroy(), resolve(true)));
    s.once("error", () => resolve(false));
  });
}

async function warteAufServer(kind: ChildProcess): Promise<void> {
  const ende = Date.now() + 180_000;
  while (Date.now() < ende) {
    if (kind.exitCode !== null) throw new Error("Der Next-Server ist beendet worden.");
    try {
      const r = await fetch(`${BASIS}/api/health`);
      if (r.status < 500) return;
    } catch {
      // noch nicht bereit
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("Der Next-Server ist nach 180 s nicht bereit.");
}

async function bereit(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      Array.from(document.images).map((i) => (i.complete ? null : new Promise((r) => ((i.onload = i.onerror = r), undefined)))),
    );
  });
  await page.waitForTimeout(600);
}

async function main() {
  pruefeDatenbank();
  if (!process.env.AUTH_SECRET) throw new Error("AUTH_SECRET fehlt (Platzhalter siehe docs/schaufenster.md).");
  for (const port of [PORT, 3100]) {
    if (await portBelegt(port)) {
      throw new Error(`Auf Port ${port} läuft schon etwas. Beenden und neu starten: dieses Skript benutzt nie einen fremden Server.`);
    }
  }

  // Nur das Nötige. Resend und Anthropic bekommen Platzhalter (kein Mailversand, kein KI-Aufruf),
  // die übrigen externen Dienste leere Werte, damit eine .env im Repo sie nicht auffüllt.
  const env = {
    PATH: process.env.PATH ?? "",
    HOME: process.env.HOME ?? "",
    NODE_ENV: "development",
    DATABASE_URL: process.env.DATABASE_URL!,
    AUTH_SECRET: process.env.AUTH_SECRET,
    ALLOW_TEST_AUTH: "true",
    AUTH_TRUST_HOST: "true", // wie in ci.yml; der Produktions-Build verlangt es
    NEXTAUTH_URL: BASIS,
    RESEND_API_KEY: "e2e-no-mail",
    ANTHROPIC_API_KEY: "e2e-no-ai",
    R2_ACCOUNT_ID: "",
    R2_ACCESS_KEY_ID: "",
    R2_SECRET_ACCESS_KEY: "",
    R2_BUCKET_NAME: "",
    R2_PUBLIC_URL: "",
    GOOGLE_CLIENT_ID: "",
    GOOGLE_CLIENT_SECRET: "",
    AGENT_SECRET: "",
    AGENT_FAMILY_EMAIL: "",
    NEXTAUTH_SECRET: "",
    MCP_ISSUER_URL: "",
    APP_URL: "",
    EMAIL_FROM: "",
    ADMIN_EMAILS: "",
    NEXT_TELEMETRY_DISABLED: "1",
  };
  const bilder = await starteBilderServer(3100);
  // Für den Simulator ein Produktions-Build: Der Dev-Server blendet unten links ein Next-Symbol ein.
  const produktion = process.argv.includes("--nur-server");
  if (produktion) {
    console.log("next build …");
    const build = spawnSync("npx", ["next", "build"], { env: { ...env, NODE_ENV: "production" }, stdio: "inherit" });
    if (build.status !== 0) throw new Error("next build ist fehlgeschlagen.");
  }
  const server = spawn("npx", produktion ? ["next", "start", "-p", String(PORT)] : ["next", "dev", "-p", String(PORT)], {
    env: { ...env, NODE_ENV: produktion ? "production" : "development" },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  const log: string[] = [];
  server.stdout?.on("data", (d) => log.push(String(d)));
  server.stderr?.on("data", (d) => log.push(String(d)));
  const aufraeumen = () => {
    try {
      if (server.pid) process.kill(-server.pid);
    } catch {
      // schon beendet
    }
    bilder.close();
  };
  process.on("SIGINT", () => (aufraeumen(), process.exit(130)));

  try {
    await warteAufServer(server);
    if (process.argv.includes("--nur-server")) {
      // Für den iOS-Simulator: Server laufen lassen, bis Strg+C kommt.
      console.log(`Bereit: ${BASIS} (App) und ${BILDER_URL} (Fotos). Beenden mit Strg+C.`);
      await new Promise<never>(() => {});
    }
    await mkdir(ZIEL, { recursive: true });
    const browser = await chromium.launch();
    for (const sprache of ["de", "en"] as Sprache[]) {
      for (const [gruppe, ansichten, viewport] of [
        ["web", WEB, { width: 1440, height: 900 }],
        ["kd", KD, { width: 1280, height: 800 }],
      ] as const) {
        const context = await browser.newContext({
          viewport,
          locale: sprache === "de" ? "de-DE" : "en-GB",
          timezoneId: "Europe/Berlin",
          colorScheme: "light",
        });
        const page = await context.newPage();
        await page.goto(`${BASIS}/api/auth/test-signin?email=${encodeURIComponent(ANMELDUNG[sprache])}`);
        await page.waitForURL(`${BASIS}/de`, { timeout: 60_000 });
        const rezepte = (await (await page.request.get(`${BASIS}/api/recipes`)).json()) as { id: string; title: string }[];
        const id = (i: number) => {
          const titel = REZEPTE[i][sprache].titel;
          const r = rezepte.find((x) => x.title === titel);
          if (!r) throw new Error(`Rezept "${titel}" fehlt, Seed gelaufen?`);
          return r.id;
        };
        for (const a of ansichten) {
          await page.goto(`${BASIS}${a.pfad(sprache, id)}`, { waitUntil: "domcontentloaded", timeout: 90_000 });
          await a.vorher?.(page, sprache);
          await bereit(page);
          await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
          const datei = path.join(ZIEL, `${gruppe}-${a.name}-${sprache}.webp`);
          await alsWebp(await page.screenshot({ fullPage: a.ganzeSeite ?? false }), datei);
          console.log(datei);
        }
        await context.close();
      }
    }
    await browser.close();
  } catch (e) {
    console.error(log.slice(-30).join(""));
    throw e;
  } finally {
    aufraeumen();
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
