/**
 * Die Werkzeuge, die Claude über den Custom Connector bekommt.
 *
 * Die eigentliche Arbeit steckt in `@/lib/recipes` — dieselben Funktionen,
 * die auch die Browser-Routen und der Telefon-Pfad benutzen. Hier liegt nur
 * die Übersetzung: Werkzeug-Schema rein, verständlicher Text raus.
 *
 * Zum Ton der Fehlermeldungen: Claude soll dem Nutzer sagen können, was
 * schiefging, statt einen Validierungs-Dump vorzulesen. Also immer benennen,
 * was fehlt, was stattdessen möglich ist, und dass nichts passiert ist.
 * Vorbild ist `heim_agent/mcp_server.py` im Repo `heim-agent`.
 */
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createRecipeSchema, ingredientCategorySchema, updateRecipeSchema } from "@/lib/validators";
import {
  createRecipe,
  deleteRecipe,
  findByTitle,
  getRecipe,
  listRecentRecipes,
  searchRecipes,
  updateRecipe,
  type Actor,
  type RecipeWithRelations,
} from "@/lib/recipes";
import { canWrite, type McpPrincipal } from "@/lib/mcp-auth";
import { UNITS } from "@/lib/units";
import { connectorUnit } from "@/lib/mcp/unit-text";
import { INGREDIENT_CATEGORIES } from "@/lib/categories";

const EINHEITEN = UNITS;

/** Ein Werkzeug-Ergebnis als Text. */
function text(inhalt: string) {
  return { content: [{ type: "text" as const, text: inhalt }] };
}

/** Ein Fehler, den Claude dem Nutzer vorlesen kann. */
function fehler(inhalt: string) {
  return { content: [{ type: "text" as const, text: inhalt }], isError: true };
}

function formatMenge(amount: unknown, unit: string): string {
  const zahl = Number(amount);
  if (!Number.isFinite(zahl) || zahl === 0) return unit === "stueck" ? "" : connectorUnit(unit, 0);
  // Ganze Zahlen ohne Nachkommastellen: "600 g", nicht "600.00 g".
  const menge = Number.isInteger(zahl) ? String(zahl) : String(Number(zahl.toFixed(2)));
  return unit === "stueck" ? menge : `${menge} ${connectorUnit(unit, zahl)}`;
}

/** Ein Rezept so darstellen, dass Claude es vorlesen und weiterverwenden kann. */
function rezeptAlsText(r: RecipeWithRelations, ausführlich = true): string {
  const kopf = [
    `${r.title} (id: ${r.id})`,
    `${r.servings} Portionen`,
    r.description || null,
  ].filter(Boolean);

  if (!ausführlich) {
    const zutaten = r.ingredients.map((i) => i.ingredient.name).slice(0, 6).join(", ");
    return `${kopf.join(" — ")}${zutaten ? ` — Zutaten u.a.: ${zutaten}` : ""}`;
  }

  const zeilen = [kopf.join("\n")];

  if (r.ingredients.length > 0) {
    zeilen.push(
      "\nZutaten:\n" +
        r.ingredients
          .map((i) => `- ${formatMenge(i.amount, i.unit)} ${i.ingredient.name}`.replace("  ", " "))
          .join("\n"),
    );
  }

  const schritte = Array.isArray(r.instructions) ? (r.instructions as string[]) : [];
  if (schritte.length > 0) {
    zeilen.push("\nZubereitung:\n" + schritte.map((s, i) => `${i + 1}. ${s}`).join("\n"));
  }

  const tags = r.tags.map((t) => t.tag.name);
  if (tags.length > 0) zeilen.push(`\nTags: ${tags.join(", ")}`);

  if (r.caloriesPerServing) {
    zeilen.push(
      `\nNährwerte je Portion: ${Number(r.caloriesPerServing)} kcal, ` +
        `${Number(r.proteinPerServing ?? 0)} g Eiweiß`,
    );
  }

  return zeilen.join("\n");
}

// --- Werkzeug-Schemata ------------------------------------------------

const zutatSchema = z.object({
  name: z.string().min(1).describe("Name der Zutat, z.B. 'Auberginen'"),
  amount: z.number().nonnegative().default(1).describe("Menge; 1 wenn ohne Angabe"),
  unit: z
    .string()
    .default("stueck")
    .describe(`Einheit — eine von: ${EINHEITEN.join(", ")}. 'Stück', 'tbsp', 'tsp' werden erkannt.`),
  category: ingredientCategorySchema
    .describe(`Warengruppe für die Einkaufsliste — eine von: ${INGREDIENT_CATEGORIES.join(", ")}`),
});

const createShape = {
  title: z.string().min(1).max(200).describe("Titel des Rezepts"),
  description: z.string().optional().describe("Ein, zwei Sätze, worum es geht"),
  servings: z.number().min(1).max(100).default(4).describe("Für wie viele Portionen"),
  ingredients: z.array(zutatSchema).min(1).describe("Alle Zutaten mit Menge und Einheit"),
  steps: z
    .array(z.string().min(1))
    .min(1)
    .describe(
      "Zubereitungsschritte als Sätze, in Reihenfolge. Zeitangaben gehören in den Text " +
        "('10 Minuten ziehen lassen') — es gibt kein eigenes Timer-Feld.",
    ),
  tags: z.array(z.string().min(1)).default([]).describe("Schlagworte, z.B. 'vegetarisch', 'asiatisch'"),
  prepTime: z.number().nonnegative().optional().describe("Vorbereitungszeit in Minuten"),
  cookTime: z.number().nonnegative().optional().describe("Koch-/Backzeit in Minuten"),
  sourceUrl: z.string().optional().describe("Woher das Rezept stammt (URL oder Freitext)"),
  force: z
    .boolean()
    .default(false)
    .describe("Auch anlegen, wenn es schon ein Rezept mit diesem Titel gibt"),
};

// --- Registrierung ----------------------------------------------------

export function registerRecipeTools(server: McpServer, principal: McpPrincipal): void {
  const actor: Actor = { userId: principal.userId, familyId: principal.familyId };

  const braucheSchreibrecht = () =>
    canWrite(principal)
      ? null
      : fehler(
          "Dieser Zugang darf nur lesen — nichts geändert. Der Connector müsste mit dem " +
            "Recht 'recipes.write' neu verbunden werden.",
        );

  server.registerTool(
    "create_recipe",
    {
      title: "Rezept speichern",
      description:
        "Ein Rezept in mise-en-place anlegen. Nutze das, wenn im Gespräch ein Rezept " +
        "entstanden ist und es gespeichert werden soll. Gibt es schon eines mit demselben " +
        "Titel, wird nichts angelegt und stattdessen darauf hingewiesen — frag dann nach, " +
        "ob geändert (update_recipe) oder trotzdem neu angelegt werden soll (force).",
      inputSchema: createShape,
    },
    async (args) => {
      const verweigert = braucheSchreibrecht();
      if (verweigert) return verweigert;

      if (!args.force) {
        const vorhanden = await findByTitle(args.title, actor);
        if (vorhanden) {
          return text(
            `Es gibt schon ein Rezept „${vorhanden.title}" (id: ${vorhanden.id}) — nichts angelegt.\n` +
              `Soll es geändert werden (update_recipe mit dieser id) oder trotzdem ein zweites ` +
              `angelegt werden (force: true)?\n\n${rezeptAlsText(vorhanden)}`,
          );
        }
      }

      // Über dasselbe Schema wie Browser und Telefon — inklusive der
      // Einheiten-Aliasse (tbsp → el, Stück → stueck).
      const parsed = createRecipeSchema.safeParse({
        title: args.title,
        description: args.description,
        servings: args.servings,
        ingredients: args.ingredients,
        instructions: args.steps,
        tags: args.tags,
        prepTime: args.prepTime,
        cookTime: args.cookTime,
        sourceUrl: args.sourceUrl,
        source: "ai_generated",
      });
      if (!parsed.success) return fehler(validierungsText(parsed.error));

      const rezept = await createRecipe(parsed.data, actor);
      return text(`Gespeichert als „${rezept.title}" (id: ${rezept.id}).`);
    },
  );

  server.registerTool(
    "search_recipes",
    {
      title: "Rezepte suchen",
      description:
        "Rezepte der Familie durchsuchen — über Titel, Beschreibung, Zutaten und Tags. " +
        "Also auch Fragen wie „was kann ich mit Auberginen machen“.",
      inputSchema: {
        query: z.string().describe("Suchbegriff; leer listet die zuletzt geänderten"),
        limit: z.number().min(1).max(100).default(20).describe("Höchstzahl der Treffer"),
      },
    },
    async ({ query, limit }) => {
      const treffer = await searchRecipes(query, actor, { limit });
      if (treffer.length === 0) {
        return text(`Nichts gefunden für „${query}".`);
      }
      return text(
        `${treffer.length} Treffer:\n` + treffer.map((r) => `- ${rezeptAlsText(r, false)}`).join("\n"),
      );
    },
  );

  server.registerTool(
    "list_recent_recipes",
    {
      title: "Zuletzt geänderte Rezepte",
      description:
        "Die zuletzt angelegten oder geänderten Rezepte auflisten — für „das Rezept von " +
        "gestern“, wenn der Titel nicht mehr präsent ist.",
      inputSchema: { limit: z.number().min(1).max(100).default(10).describe("Wie viele") },
    },
    async ({ limit }) => {
      const rezepte = await listRecentRecipes(actor, { limit });
      if (rezepte.length === 0) return text("Noch keine Rezepte gespeichert.");
      return text(rezepte.map((r) => `- ${rezeptAlsText(r, false)}`).join("\n"));
    },
  );

  server.registerTool(
    "get_recipe",
    {
      title: "Rezept lesen",
      description: "Ein Rezept vollständig lesen — mit Zutaten, Zubereitung, Tags und Nährwerten.",
      inputSchema: { id: z.string().describe("Die id aus search_recipes oder create_recipe") },
    },
    async ({ id }) => {
      const rezept = await getRecipe(id, actor);
      if (!rezept) return fehler(`Kein Rezept mit der id ${id} — vielleicht gelöscht?`);
      return text(rezeptAlsText(rezept));
    },
  );

  server.registerTool(
    "update_recipe",
    {
      title: "Rezept ändern",
      description:
        "Ein gespeichertes Rezept ändern. Nur die Felder mitschicken, die sich ändern sollen — " +
        "alles andere bleibt, wie es ist. Um Beschreibung oder Zeiten zu entfernen, das Feld " +
        "(`description`, `prepTime`, `cookTime`) als null schicken. Wer `ingredients` oder " +
        "`steps` schickt, ersetzt die jeweilige Liste vollständig.",
      inputSchema: {
        id: z.string().describe("Die id des Rezepts"),
        title: z.string().min(1).max(200).optional(),
        description: z.string().nullable().optional().describe("null leert die Beschreibung"),
        servings: z.number().min(1).max(100).optional(),
        ingredients: z.array(zutatSchema).optional().describe("Ersetzt die bisherigen Zutaten"),
        steps: z.array(z.string().min(1)).optional().describe("Ersetzt die bisherige Zubereitung"),
        tags: z.array(z.string().min(1)).optional().describe("Ersetzt die bisherigen Tags"),
        prepTime: z.number().nonnegative().nullable().optional().describe("Minuten; null leert das Feld"),
        cookTime: z.number().nonnegative().nullable().optional().describe("Minuten; null leert das Feld"),
      },
    },
    async ({ id, steps, ...rest }) => {
      const verweigert = braucheSchreibrecht();
      if (verweigert) return verweigert;

      // Nur was wirklich mitkam, darf geschrieben werden — sonst setzte ein
      // Update mit nur `servings` stillschweigend die Tags zurück.
      const roh: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(rest)) if (v !== undefined) roh[k] = v;
      if (steps !== undefined) roh.instructions = steps;

      if (Object.keys(roh).length === 0) {
        return fehler("Kein Feld zum Ändern angegeben — nichts geändert.");
      }

      const parsed = updateRecipeSchema.safeParse(roh);
      if (!parsed.success) return fehler(validierungsText(parsed.error));

      const rezept = await updateRecipe(id, parsed.data, Object.keys(roh), actor);
      if (!rezept) return fehler(`Kein Rezept mit der id ${id} — nichts geändert.`);

      return text(`„${rezept.title}" geändert (id: ${rezept.id}).\n\n${rezeptAlsText(rezept)}`);
    },
  );

  server.registerTool(
    "delete_recipe",
    {
      title: "Rezept löschen",
      description:
        "Ein Rezept endgültig löschen. Steht es noch im Wochenplan, wird es NICHT gelöscht, " +
        "sondern die Termine werden zurückgemeldet — frag dann nach und rufe erneut mit " +
        "confirm: true auf. Gelöscht ist gelöscht, es gibt keinen Papierkorb.",
      inputSchema: {
        id: z.string().describe("Die id des Rezepts"),
        confirm: z
          .boolean()
          .default(false)
          .describe("Trotz Kalender-Einträgen löschen — nur nach Rückfrage beim Nutzer setzen"),
      },
    },
    async ({ id, confirm }) => {
      const verweigert = braucheSchreibrecht();
      if (verweigert) return verweigert;

      const ergebnis = await deleteRecipe(id, actor, { confirm });
      if (ergebnis.ok) return text(`Rezept ${id} gelöscht.`);
      if (ergebnis.reason === "not_found") {
        return fehler(`Kein Rezept mit der id ${id} — nichts gelöscht.`);
      }

      const termine = ergebnis.mealPlans
        .map((m) => `${m.date.toISOString().slice(0, 10)} (${m.mealType})`)
        .join(", ");
      return text(
        `Nicht gelöscht: das Rezept steht noch im Wochenplan — ${termine}. ` +
          `Mit dem Rezept verschwänden auch diese Einträge und damit der zugehörige Teil der ` +
          `Einkaufsliste. Frag nach, ob das gewollt ist, und ruf dann erneut mit confirm: true auf.`,
      );
    },
  );
}

/** Zod-Fehler in einen Satz übersetzen, den Claude vorlesen kann. */
function validierungsText(error: z.ZodError): string {
  const felder = error.issues
    .map((i) => {
      const pfad = i.path.join(".") || "(Wurzel)";
      if (i.code === "invalid_value" || i.message.includes("Invalid option")) {
        return `${pfad}: ungültiger Wert — bei Einheiten möglich: ${EINHEITEN.join(", ")}`;
      }
      return `${pfad}: ${i.message}`;
    })
    .join("; ");
  return `Das hat so nicht gepasst — nichts gespeichert. ${felder}`;
}
