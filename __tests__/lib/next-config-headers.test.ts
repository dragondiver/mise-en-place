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
