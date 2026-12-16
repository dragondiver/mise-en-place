/**
 * Küche, Diät und Saison für bestehende Rezepte nachtragen (#157).
 * Anleitung: docs/kochbuch-profil-nachlauf.md
 *
 * Ohne Flag ist das ein Probelauf: Das Skript ruft das Modell auf, zeigt je
 * Rezept das Urteil und schreibt nichts. Geschrieben wird nur mit `--apply`.
 * `--dry-run` ist erlaubt und ändert nichts am Verhalten, damit alte
 * Gewohnheiten (und die Anleitung der Hauptzutaten) nicht ins Schreiben führen.
 * Ohne `--all` werden nur Rezepte ohne Diät-Urteil angefasst. Eine von Hand gesetzte Küche (`cuisineManual`) überschreibt das Skript nie, auch mit `--all` nicht.
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { profileRecipe } from "../src/lib/ai";
import { dietHints, type Diet, type RecipeProfile } from "../src/lib/cuisines";

const apply = process.argv.includes("--apply") && !process.argv.includes("--dry-run");
const all = process.argv.includes("--all");

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL fehlt. Die Anleitung steht in docs/kochbuch-profil-nachlauf.md.");
  process.exit(1);
}
if (!process.env.ANTHROPIC_API_KEY) {
  console.error("ANTHROPIC_API_KEY fehlt. Die Anleitung steht in docs/kochbuch-profil-nachlauf.md.");
  process.exit(1);
}

/** Host und Datenbankname ohne Zugangsdaten, damit man vor dem Lauf sieht, wohin es schreibt. */
function describeTarget(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname}:${u.port || "5432"}${u.pathname}`;
  } catch {
    return "(DATABASE_URL nicht lesbar)";
  }
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

function tally<K extends string | number>(map: Map<K, number>, key: K) {
  map.set(key, (map.get(key) ?? 0) + 1);
}
const list = <K extends string | number>(map: Map<K, number>) =>
  [...map.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), "de")).map(([k, n]) => `${k}: ${n}`).join(", ") || "-";

async function main() {
  console.log(`Ziel: ${describeTarget(connectionString!)}`);
  console.log(apply ? "Modus: schreibt (--apply)" : "Modus: Probelauf, schreibt nichts (zum Schreiben --apply)");

  const recipes = await prisma.recipe.findMany({
    include: { ingredients: { include: { ingredient: true } }, tags: { include: { tag: true } } },
    orderBy: { createdAt: "asc" },
  });
  const todo = all ? recipes : recipes.filter((r) => r.diet === null);
  console.log(`${todo.length} von ${recipes.length} Rezepten zu beurteilen.`);

  const cuisines = new Map<string, number>();
  const diets = new Map<string, number>();
  const months = new Map<number, number>();
  const hints: string[] = [];
  let success = 0;
  let failed = 0;

  for (const [i, r] of todo.entries()) {
    const names = r.ingredients.map((ri) => ri.ingredient.name);
    const profile: RecipeProfile | null = await profileRecipe(r.title, names, r.mainIngredients, r.tags.map((t) => t.tag.name));
    if (!profile) {
      console.log(`[${i + 1}/${todo.length}] ⚠ ${r.title}: kein Urteil, übersprungen (Grund in der Warnung davor)`);
      failed++;
      continue;
    }
    // Von Hand gesetzt: Die Küche bleibt, wie sie ist, und zählt so in der Übersicht.
    const cuisineKept = r.cuisineManual;
    tally(cuisines, cuisineKept ? (r.cuisine ?? "(keine, von Hand)") : (profile.cuisine ?? "(offen)"));
    tally(diets, profile.diet ?? "(offen)");
    profile.seasonMonths.forEach((m) => tally(months, m));
    const hit = dietHints(profile.diet as Diet | null, names);
    if (hit.length > 0) hints.push(`${r.title} (${profile.diet}): ${hit.join(", ")}`);

    // Nur, was das Modell brauchbar beantwortet hat. Ein verworfenes Feld überschreibt kein altes Urteil.
    if (apply) {
      await prisma.recipe.update({
        where: { id: r.id },
        data: {
          ...(profile.cuisine !== null && !r.cuisineManual && { cuisine: profile.cuisine }),
          ...(profile.diet !== null && { diet: profile.diet }),
          ...(profile.seasonMonths.length > 0 && { seasonMonths: profile.seasonMonths }),
        },
      });
    }
    const season = profile.seasonMonths.length === 12 ? "ganzjährig" : profile.seasonMonths.join(",") || "-";
    console.log(`[${i + 1}/${todo.length}] ✓ ${r.title}: ${cuisineKept ? `${r.cuisine ?? "keine"} (von Hand, bleibt)` : (profile.cuisine ?? "?")} | ${profile.diet ?? "?"} | Saison ${season}`);
    success++;
  }

  console.log(`\nFertig${apply ? "" : " (Probelauf, nichts geschrieben)"}. ${success} erfolgreich, ${failed} ohne Urteil.`);
  console.log(`Küchen: ${list(cuisines)}`);
  console.log(`Diät: ${list(diets)}`);
  console.log(`Rezepte je Monat: ${[...months.entries()].sort((a, b) => a[0] - b[0]).map(([m, n]) => `${m}: ${n}`).join(", ") || "-"}`);
  console.log(`\nHinweise der Diät-Prüfung (${hints.length}), zum Nachsehen, nichts wird geändert:`);
  for (const h of hints) console.log(`  - ${h}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
