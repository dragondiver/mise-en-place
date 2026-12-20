import { prisma } from "./prisma";
import { allowAiEnrichment } from "./ai-budget";
import {
  applyMapping,
  HANDLINGS,
  PARTS,
  identityMapping,
  mappingKey,
  type Handling,
  type Mapping,
  type Part,
} from "./shopping-names";

// Gespeicherte Zuordnung Rohname -> Einkaufsname je Familie (#370).

type Row = {
  shoppingName: string;
  category: string | null;
  handling: string;
  part: string | null;
};

function toMapping(row: Row): Mapping {
  return {
    shoppingName: row.shoppingName,
    category: row.category,
    handling: HANDLINGS.find((h) => h === row.handling) ?? "normal",
    part: PARTS.find((p) => p === row.part) ?? null,
  };
}

/**
 * Die Zuordnung für jeden Rohnamen. Unbekannte Namen ordnet das Modell einmal
 * zu, das Ergebnis wird gespeichert. Ohne Budget, bei unlesbarer Antwort oder
 * fehlender Nummer gilt der Rohname; dieser Rückfall wird nicht gespeichert,
 * das nächste Aktualisieren versucht es neu.
 * Eine Korrektur von Hand (source "manual") wird nie überschrieben: gespeichert
 * wird mit skipDuplicates, gelesen wird vor dem Modellaufruf.
 *
 * Wirft, wenn der Modellaufruf selbst scheitert (wie vorher bei der
 * Namensnormalisierung), damit keine halb gebaute Liste entsteht.
 */
export async function resolveMappings(
  familyId: string,
  rawNames: string[],
  language: string,
  listLabel: string,
  handNames: string[] = []
): Promise<Map<string, Mapping>> {
  const result = new Map<string, Mapping>();
  const allNames = [...rawNames, ...handNames];
  const keys = [...new Set(allNames.map(mappingKey))];
  const stored = await prisma.ingredientMapping.findMany({
    where: { familyId, rawKey: { in: keys } },
  });
  const byKey = new Map(stored.map((r) => [r.rawKey, toMapping(r)]));

  // Einkaufsnamen, die die Familie schon vergeben hat. Ein Handeintrag, der
  // schon so heißt (auch ein früherer Handeintrag unter dem Einkaufsnamen),
  // braucht keine Zuordnung und kein Modell.
  const all = await prisma.ingredientMapping.findMany({
    where: { familyId },
    select: { shoppingName: true, category: true, handling: true, part: true, source: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  const existing = [...new Set(all.map((e) => e.shoppingName))].sort((a, b) => a.localeCompare(b));
  // Zu jedem vergebenen Einkaufsnamen die Zuordnung, deren handling und part
  // für einen Handeintrag unter diesem Namen gelten: eine von Hand gesetzte
  // gewinnt, sonst die älteste (die Liste ist nach createdAt sortiert).
  const bySharedName = new Map<string, (typeof all)[number]>();
  for (const e of [...all.filter((x) => x.source === "manual"), ...all]) {
    const key = mappingKey(e.shoppingName);
    if (!bySharedName.has(key)) bySharedName.set(key, e);
  }
  const shoppingNames = new Set(bySharedName.keys());
  const handOnly = new Set(handNames.map(mappingKey));
  for (const n of rawNames) handOnly.delete(mappingKey(n));

  const unknown: string[] = [];
  const seen = new Set<string>();
  for (const name of allNames) {
    const key = mappingKey(name);
    if (byKey.has(key) || seen.has(key)) continue;
    seen.add(key);
    if (handOnly.has(key) && shoppingNames.has(key)) {
      // Kein Modellaufruf, aber handling und part des Einkaufsnamens gelten
      // (ein Handeintrag "Salz 1 Prise" steht danach ohne Menge da).
      const shared = bySharedName.get(key)!;
      byKey.set(key, { ...toMapping(shared), shoppingName: shared.shoppingName });
      continue;
    }
    unknown.push(name);
  }

  if (unknown.length > 0) {
    if (await allowAiEnrichment(familyId, `Einkaufsnamen fuer ${listLabel}`)) {
      // Dynamic import: ai.ts instantiates Anthropic at module scope which conflicts with jsdom unit tests.
      const { assignShoppingNames } = await import("./ai");
      const assigned = await assignShoppingNames(
        unknown,
        existing,
        language
      );
      const toStore: {
        familyId: string;
        rawKey: string;
        rawName: string;
        shoppingName: string;
        category: string | null;
        handling: Handling;
        part: Part | null;
        source: string;
      }[] = [];
      unknown.forEach((raw, i) => {
        const a = assigned[i];
        if (!a) return; // Rückfall: nicht speichern, geloggt hat ai.ts
        byKey.set(mappingKey(raw), {
          shoppingName: a.shoppingName,
          category: a.category,
          handling: a.handling,
          part: a.part,
        });
        toStore.push({
          familyId,
          rawKey: mappingKey(raw),
          rawName: raw,
          shoppingName: a.shoppingName,
          category: a.category,
          handling: a.handling,
          part: a.part,
          source: "ai",
        });
      });
      if (toStore.length > 0) {
        await prisma.ingredientMapping.createMany({ data: toStore, skipDuplicates: true });
        // Zwei Aktualisierungen gleichzeitig: gilt, was zuerst gespeichert wurde.
        const winners = await prisma.ingredientMapping.findMany({
          where: { familyId, rawKey: { in: toStore.map((t) => t.rawKey) } },
        });
        for (const w of winners) byKey.set(w.rawKey, toMapping(w));
      }
    }
  }

  for (const name of allNames) {
    result.set(name, byKey.get(mappingKey(name)) ?? identityMapping(name));
  }
  return result;
}

/**
 * Zuordnung für einen von Hand, per Telefon oder MCP hinzugefügten Namen.
 * Kein Modellaufruf: gibt es keine gespeicherte Zuordnung, bleibt alles, wie
 * es ist. Sonst gilt `applyMapping`: Name, Zehen und Knollen als ganze Knollen,
 * Salz und Pfeffer ohne Menge (#370).
 */
export async function applyStoredMapping(
  familyId: string,
  input: { name: string; amount: number; unit: string }
): Promise<{ name: string; amount: number; unit: string; category: string | null }> {
  const row = await prisma.ingredientMapping.findUnique({
    where: { familyId_rawKey: { familyId, rawKey: mappingKey(input.name) } },
  });
  if (!row) return { ...input, category: null };
  return applyMapping(toMapping(row), input);
}

export type { Handling, Part };
