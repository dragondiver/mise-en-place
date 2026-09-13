/**
 * Sicherheits-Header aus next.config.ts (#48).
 *
 * Gepruft wird die Konfiguration, nicht die ausgelieferte Antwort — dass
 * Next.js die Header dann auch setzt, ist Next.js' Aufgabe. Was hier
 * schiefgehen kann und wovor der Test schuetzt: eine Direktive faellt beim
 * Umbau raus, oder jemand ergaenzt ein `script-src` mit `unsafe-inline`
 * und haelt das fuer eine CSP.
 */
import { describe, expect, it } from "vitest";

import nextConfig from "../../next.config";

async function headerMap(pfad = "/de/recipes") {
  const regeln = (await nextConfig.headers?.()) ?? [];
  const treffer = regeln.filter((r) => r.source === "/:path*");
  expect(treffer.length, `keine Regel greift fuer ${pfad}`).toBeGreaterThan(0);
  return new Map(treffer.flatMap((r) => r.headers.map((h) => [h.key, h.value])));
}

/** Die Regeln in der Reihenfolge, in der next.config sie ausliefert. */
async function regeln() {
  return (await nextConfig.headers?.()) ?? [];
}

const ZUSTIMMUNGSSEITE = "/:locale(de|en)/oauth/authorize";

describe("next.config Sicherheits-Header", () => {
  it("verbietet das Einbetten in fremde Seiten", async () => {
    const h = await headerMap();
    expect(h.get("X-Frame-Options")).toBe("DENY");
    expect(h.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
  });

  it("unterbindet Content-Type-Raten", async () => {
    const h = await headerMap();
    expect(h.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("gibt beim Verlassen der Seite nur die Herkunft preis", async () => {
    const h = await headerMap();
    expect(h.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });

  it("setzt die nonce-freien CSP-Direktiven", async () => {
    const csp = (await headerMap()).get("Content-Security-Policy") ?? "";
    for (const direktive of [
      "base-uri 'self'",
      "object-src 'none'",
      "form-action 'self'",
    ]) {
      expect(csp, `${direktive} fehlt`).toContain(direktive);
    }
  });

  it("enthält kein script-src mit unsafe-inline", async () => {
    // Der Kern der Entscheidung in next.config.ts: lieber keine
    // Skript-Direktive als eine, die alles erlaubt und Schutz vortäuscht.
    // Wer hier script-src ergänzen will, braucht erst Nonces aus
    // src/proxy.ts — und muss dann in Kauf nehmen, dass alle statisch
    // vorgerenderten Seiten dynamisch werden.
    const csp = (await headerMap()).get("Content-Security-Policy") ?? "";
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).not.toMatch(/script-src[^;]*unsafe-eval/);
  });
});

describe("CSP der OAuth-Zustimmungsseite", () => {
  it("erlaubt dort die Weiterleitung zum OAuth-Client", async () => {
    // Chrome prueft form-action auch gegen das Ziel der Weiterleitung nach
    // dem Absenden. Mit 'self' allein verwirft es den 303 zurueck zu
    // claude.ai stumm — der Knopf "Zugriff erlauben" tut dann scheinbar
    // nichts, obwohl der Code serverseitig schon erzeugt ist.
    const regel = (await regeln()).find((r) => r.source === ZUSTIMMUNGSSEITE);
    expect(regel, "keine eigene Header-Regel fuer die Zustimmungsseite").toBeDefined();

    const csp = regel!.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
    const formAction = csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("form-action"));
    expect(formAction).toContain("'self'");
    expect(formAction).toContain("https:");
  });

  it("steht hinter der allgemeinen Regel, sonst gewinnt diese", async () => {
    // Next.js laesst bei gleichem Header-Schluessel die spaetere Regel
    // gewinnen. Steht die spezielle vorne, wird sie von /:path* wieder
    // ueberschrieben und der Fix ist wirkungslos.
    const alle = await regeln();
    const allgemein = alle.findIndex((r) => r.source === "/:path*");
    const speziell = alle.findIndex((r) => r.source === ZUSTIMMUNGSSEITE);
    expect(speziell).toBeGreaterThan(allgemein);
  });

  it("lockert form-action nur dort und nirgends sonst", async () => {
    const allgemein = (await headerMap()).get("Content-Security-Policy") ?? "";
    expect(allgemein).toContain("form-action 'self'");
    expect(allgemein).not.toContain("https:");
  });

  it("behaelt die uebrigen Direktiven auch auf der Zustimmungsseite", async () => {
    const regel = (await regeln()).find((r) => r.source === ZUSTIMMUNGSSEITE)!;
    const csp = regel.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
    for (const direktive of ["frame-ancestors 'none'", "base-uri 'self'", "object-src 'none'"]) {
      expect(csp).toContain(direktive);
    }
    expect(regel.headers.find((h) => h.key === "X-Frame-Options")?.value).toBe("DENY");
    expect(regel.headers.find((h) => h.key === "X-Content-Type-Options")?.value).toBe("nosniff");
  });
});
