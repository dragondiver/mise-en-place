/**
 * Einkaufslisten-Werkzeuge für den Custom Connector.
 *
 * Dieselbe Logik wie `POST /api/agent/shopping/items` (Telefon) und das
 * Hinzufügen in der App: `addOrMergeItem` führt Singular/Plural in derselben
 * Einheit zusammen. Geschrieben wird immer in die neueste Liste der Familie.
 *
 * Schreiben verlangt denselben Scope wie bei Rezepten (`recipes.write`) —
 * ein eigener Scope hiesse, den Connector neu zu verbinden, ohne dass es
 * etwas schützt, das `recipes.write` nicht ohnehin darf.
 */
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { prisma } from "@/lib/prisma";
import { addOrMergeItem } from "@/lib/shopping-merge";
import { canWrite, type McpPrincipal } from "@/lib/mcp-auth";
import { UNITS, toUnit } from "@/lib/units";
import { connectorUnit } from "@/lib/mcp/unit-text";
import { INGREDIENT_CATEGORIES } from "@/lib/categories";
import { RECIPE_LIMITS, ingredientCategorySchema } from "@/lib/validators";

function text(inhalt: string) {
  return { content: [{ type: "text" as const, text: inhalt }] };
}

function fehler(inhalt: string) {
  return { content: [{ type: "text" as const, text: inhalt }], isError: true };
}

function menge(amount: unknown, unit: string): string {
  const zahl = Number(amount);
  const wert = Number.isInteger(zahl) ? String(zahl) : String(Number(zahl.toFixed(2)));
  return unit === "stueck" ? `${wert}×` : `${wert} ${connectorUnit(unit, zahl)}`;
}

function neuesteListe(familyId: string) {
  return prisma.shoppingList.findFirst({
    where: { familyId },
    orderBy: { createdAt: "desc" },
  });
}

const artikelSchema = z.object({
  name: z.string().trim().min(1).max(RECIPE_LIMITS.ingredientNameMax).describe("Was gekauft werden soll, z.B. 'Pfefferkörner'"),
  amount: z.number().nonnegative().default(1).describe("Menge; 1 wenn ohne Angabe"),
  unit: z
    .string()
    .default("stueck")
    .describe(`Einheit — eine von: ${UNITS.join(", ")}. 'Stück', 'tbsp', 'Packung' werden erkannt.`),
  category: ingredientCategorySchema
    .describe(`Warengruppe — eine von: ${INGREDIENT_CATEGORIES.join(", ")}`),
});

export function registerShoppingTools(server: McpServer, principal: McpPrincipal): void {
  server.registerTool(
    "add_shopping_items",
    {
      title: "Auf die Einkaufsliste setzen",
      description:
        "Einen oder mehrere Artikel auf die aktuelle Einkaufsliste der Familie setzen. " +
        "Steht ein Artikel schon offen in derselben Einheit drauf, wird die Menge addiert.",
      inputSchema: {
        items: z.array(artikelSchema).min(1).max(50).describe("Die Artikel"),
      },
    },
    async ({ items }) => {
      if (!canWrite(principal)) {
        return fehler(
          "Dieser Zugang darf nur lesen — nichts auf die Liste gesetzt. Der Connector müsste " +
            "mit dem Recht 'recipes.write' neu verbunden werden.",
        );
      }

      // Erst alles prüfen, dann schreiben — sonst landet die Hälfte auf der Liste.
      const unbekannt = items.filter((i) => !toUnit(i.unit)).map((i) => `${i.name} (${i.unit})`);
      if (unbekannt.length > 0) {
        return fehler(
          `Unbekannte Einheit bei ${unbekannt.join(", ")} — nichts auf die Liste gesetzt. ` +
            `Möglich: ${UNITS.join(", ")}.`,
        );
      }

      const liste = await neuesteListe(principal.familyId);
      if (!liste) {
        return fehler("Es gibt noch keine Einkaufsliste — in der App eine anlegen. Nichts gesetzt.");
      }

      const zeilen: string[] = [];
      for (const i of items) {
        const item = await addOrMergeItem(liste.id, {
          name: i.name.trim(),
          amount: i.amount,
          unit: toUnit(i.unit)!,
          category: i.category,
        });
        zeilen.push(`- ${item.ingredient.name}: jetzt ${menge(item.amount, item.unit)}`);
      }
      return text(`Auf „${liste.name}" gesetzt:\n${zeilen.join("\n")}`);
    },
  );

  server.registerTool(
    "get_shopping_list",
    {
      title: "Einkaufsliste lesen",
      description: "Die aktuelle Einkaufsliste der Familie lesen — offene Artikel, nach Warengruppe.",
      inputSchema: {
        includeChecked: z.boolean().default(false).describe("Auch abgehakte Artikel zeigen"),
      },
    },
    async ({ includeChecked }) => {
      const liste = await prisma.shoppingList.findFirst({
        where: { familyId: principal.familyId },
        orderBy: { createdAt: "desc" },
        include: {
          items: {
            where: includeChecked ? {} : { checked: false },
            include: { ingredient: true },
            orderBy: [{ ingredient: { category: "asc" } }, { ingredient: { name: "asc" } }],
          },
        },
      });
      if (!liste) return text("Es gibt noch keine Einkaufsliste.");
      if (liste.items.length === 0) return text(`„${liste.name}" ist leer.`);

      const zeilen: string[] = [];
      let gruppe = "";
      for (const i of liste.items) {
        if (i.ingredient.category !== gruppe) {
          gruppe = i.ingredient.category;
          zeilen.push(`\n${gruppe}:`);
        }
        // Menge 0: Salz und Pfeffer aus Rezepten stehen ohne Menge da (#370), also keine Klammer.
        const angabe = Number(i.amount) > 0 ? ` (${menge(i.amount, i.unit)})` : "";
        zeilen.push(`- ${i.ingredient.name}${angabe}${i.checked ? " ✓" : ""}`);
      }
      return text(`„${liste.name}":${zeilen.join("\n")}`);
    },
  );
}
