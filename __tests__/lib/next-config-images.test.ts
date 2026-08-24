/**
 * Der Image-Proxy darf nicht wieder für alle Hosts offenstehen.
 *
 * Vorgeschichte: `next.config.ts` enthielt neben den engen r2.dev-Mustern
 * ein `hostname: "**"`. Next.js prüft remotePatterns als Oder-Verknüpfung,
 * das Catch-all hob die engen Muster also auf — der Fix sah im Diff
 * erledigt aus und wirkte nicht. Jeder mit der Deployment-URL konnte
 * beliebige externe Bilder über /_next/image proxyen und optimieren
 * lassen, auf unsere Railway-Rechnung.
 *
 * Fremde Bilder brauchen hier kein Muster: alle Render-Stellen setzen
 * `unoptimized` und liefern die Original-URL direkt aus.
 */
import { describe, expect, it } from "vitest";

import nextConfig from "../../next.config";

describe("next.config images.remotePatterns", () => {
  const patterns = nextConfig.images?.remotePatterns ?? [];

  it("enthält überhaupt Muster", () => {
    expect(patterns.length).toBeGreaterThan(0);
  });

  it("erlaubt kein Catch-all als Hostname", () => {
    const catchAll = patterns.filter(
      (p) => typeof p === "object" && (p.hostname === "**" || p.hostname === "*"),
    );
    expect(
      catchAll,
      "hostname '**' hebt alle engen Muster auf — siehe Kommentar in next.config.ts",
    ).toEqual([]);
  });

  it("erlaubt nur eigene R2-Hosts", () => {
    for (const p of patterns) {
      if (typeof p !== "object" || !p.hostname) continue;
      expect(
        p.hostname.endsWith("r2.dev"),
        `unerwarteter Host '${p.hostname}' — fremde Bilder gehören auf unoptimized`,
      ).toBe(true);
    }
  });

  it("verlangt https", () => {
    for (const p of patterns) {
      if (typeof p !== "object") continue;
      expect(p.protocol).toBe("https");
    }
  });
});
