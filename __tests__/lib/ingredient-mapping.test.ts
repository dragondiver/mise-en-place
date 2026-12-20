import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: { ingredientMapping: { findMany: vi.fn(), createMany: vi.fn() } },
}));
vi.mock("@/lib/ai-budget", () => ({ allowAiEnrichment: vi.fn().mockResolvedValue(true) }));
vi.mock("@/lib/ai", () => ({ assignShoppingNames: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { assignShoppingNames } from "@/lib/ai";
import { resolveMappings } from "@/lib/ingredient-mapping";

const find = prisma.ingredientMapping.findMany as ReturnType<typeof vi.fn>;

const row = (shoppingName: string, extra: Record<string, unknown> = {}) => ({
  shoppingName,
  category: null,
  handling: "normal",
  part: null,
  source: "ai",
  createdAt: new Date("2026-12-01"),
  ...extra,
});

// Erster Aufruf: gespeicherte Zuordnungen zu den Namen, zweiter: alle der Familie.
function stored(forNames: unknown[], all: unknown[]) {
  find.mockReset().mockResolvedValueOnce(forNames).mockResolvedValueOnce(all);
}

beforeEach(() => vi.mocked(assignShoppingNames).mockReset().mockResolvedValue([]));

describe("resolveMappings für Handnamen (#370)", () => {
  it("ein Handname, der schon Einkaufsname ist, bekommt handling noAmount der Zuordnung dazu, ohne Modellaufruf", async () => {
    stored([], [row("Salz", { handling: "noAmount" })]);

    const result = await resolveMappings("fam", [], "de", "Liste", ["Salz"]);

    expect(result.get("Salz")).toMatchObject({ shoppingName: "Salz", handling: "noAmount", part: null });
    expect(assignShoppingNames).not.toHaveBeenCalled();
  });

  it("bei mehreren Zuordnungen mit demselben Einkaufsnamen gewinnt die von Hand gesetzte", async () => {
    stored([], [
      row("Knoblauchknolle", { part: "zehe", source: "ai", createdAt: new Date("2026-12-01") }),
      row("Knoblauchknolle", { part: "ganz", source: "manual", createdAt: new Date("2026-12-10") }),
    ]);

    const result = await resolveMappings("fam", [], "de", "Liste", ["Knoblauchknolle"]);

    expect(result.get("Knoblauchknolle")?.part).toBe("ganz");
  });

  it("ohne Handsetzung gewinnt die älteste", async () => {
    stored([], [
      row("Salz", { handling: "noAmount", createdAt: new Date("2026-12-01") }),
      row("Salz", { handling: "normal", createdAt: new Date("2026-12-05") }),
    ]);

    const result = await resolveMappings("fam", [], "de", "Liste", ["salz"]);

    expect(result.get("salz")?.handling).toBe("noAmount");
  });

  it("ein unbekannter Handname geht weiter ans Modell, mit den vergebenen Namen als Liste", async () => {
    stored([], [row("Salz")]);

    await resolveMappings("fam", [], "de", "Liste", ["Koriander"]);

    expect(assignShoppingNames).toHaveBeenCalledWith(["Koriander"], ["Salz"], "de");
  });
});
