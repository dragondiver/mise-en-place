/**
 * Schaufenster-Familien für die Screenshots der Projektseite (mise-en-place#264).
 *
 * Legt zwei erfundene Familien an, eine deutsche und eine englische, mit je zwei
 * Mitgliedern, zehn Rezepten samt Foto, einem Wochenplan und einer Einkaufsliste.
 * Die englische Familie gibt es, damit auch die englischen Screenshots Rezepte
 * in englischer Sprache zeigen.
 *
 * Läuft NUR gegen die Wegwerf-Datenbank `mise_test` auf localhost und bricht sonst ab.
 * Ein zweiter Lauf setzt die beiden Familien auf denselben Stand zurück: Rezepte,
 * Wochenplan und Einkaufsliste werden gelöscht und neu angelegt, nichts entsteht doppelt.
 *
 * Aufruf (im Repo-Wurzelverzeichnis):
 *   DATABASE_URL=postgresql://postgres:postgres@localhost:5432/mise_test \
 *     npx tsx scripts/schaufenster/seed.ts
 *
 * Die Rezeptfotos liefert scripts/schaufenster/bilder-server.ts auf Port 3100
 * (BILDER_URL ändert die Adresse).
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { E2E_DATABASE_NAME, databaseNameFromUrl } from "../../src/lib/test-auth";
import { NAEHRWERTE, REZEPTE, TAGS, type Sprache } from "./rezepte";

export type Mitglied = { email: string; name: string };
export type Schaufenster = { sprache: Sprache; familie: string; mitglieder: [Mitglied, Mitglied]; liste: string };

export const FAMILIEN: Schaufenster[] = [
  {
    sprache: "de",
    familie: "Familie Lindner",
    mitglieder: [
      { email: "mara.lindner@schaufenster.example", name: "Mara Lindner" },
      { email: "jonas.lindner@schaufenster.example", name: "Jonas Lindner" },
    ],
    liste: "Einkaufsliste",
  },
  {
    sprache: "en",
    familie: "The Marlowe Family",
    mitglieder: [
      { email: "nora.marlowe@schaufenster.example", name: "Nora Marlowe" },
      { email: "ben.marlowe@schaufenster.example", name: "Ben Marlowe" },
    ],
    liste: "Shopping list",
  },
];

/** Anmelde-E-Mail je Sprache: die erste Person der Familie. */
export const ANMELDUNG: Record<Sprache, string> = {
  de: FAMILIEN[0].mitglieder[0].email,
  en: FAMILIEN[1].mitglieder[0].email,
};

export const BILDER_URL = process.env.BILDER_URL ?? "http://localhost:3100";

/** Bricht ab, wenn DATABASE_URL nicht die Wegwerf-Datenbank auf localhost ist. */
export function pruefeDatenbank(url: string | undefined = process.env.DATABASE_URL): void {
  const name = databaseNameFromUrl(url);
  let host = "";
  try {
    host = new URL(url ?? "").hostname;
  } catch {
    // host bleibt leer und fällt unten durch
  }
  const lokal = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(host);
  if (name !== E2E_DATABASE_NAME || !lokal) {
    console.error(
      `ABBRUCH: Das Seed läuft nur gegen die Datenbank "${E2E_DATABASE_NAME}" auf localhost.\n` +
        `DATABASE_URL zeigt auf Datenbank "${name ?? "(keine)"}", Host "${host || "(keiner)"}". Nichts wurde verändert.`,
    );
    process.exit(1);
  }
}

function tagTag(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const berlin = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return berlin;
}

async function main() {
  pruefeDatenbank();
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  try {
    for (const fam of FAMILIEN) await seedFamilie(prisma, fam);
    console.log(`Fertig. Anmeldung: /api/auth/test-signin?email=${ANMELDUNG.de} (de), ${ANMELDUNG.en} (en)`);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

async function seedFamilie(prisma: PrismaClient, fam: Schaufenster) {
  const s = fam.sprache;
  const [ersteE] = fam.mitglieder;

  // Familie: über das erste Mitglied wiederfinden, sonst neu anlegen.
  const vorhanden = await prisma.user.findUnique({ where: { email: ersteE.email }, select: { familyId: true } });
  const familie = vorhanden?.familyId
    ? await prisma.family.update({ where: { id: vorhanden.familyId }, data: { name: fam.familie } })
    : await prisma.family.create({ data: { name: fam.familie } });

  const [a, b] = await Promise.all(
    fam.mitglieder.map((m) =>
      prisma.user.upsert({
        where: { email: m.email },
        update: { name: m.name, familyId: familie.id, locale: s },
        create: { email: m.email, name: m.name, familyId: familie.id, locale: s },
      }),
    ),
  );

  // Zurücksetzen: alles, was die Familie an Inhalten hat.
  await prisma.mealPlan.deleteMany({ where: { familyId: familie.id } });
  await prisma.shoppingList.deleteMany({ where: { familyId: familie.id } }); // Positionen gehen mit
  await prisma.recipe.deleteMany({ where: { familyId: familie.id } }); // Zutaten, Tags, Favoriten, Notizen gehen mit

  // Zutaten und Tags sind global eindeutig nach Name.
  const zutatIds = new Map<string, string>();
  for (const r of REZEPTE) {
    for (const z of r.zutaten) {
      const name = z[s];
      if (zutatIds.has(name)) continue;
      const row = await prisma.ingredient.upsert({
        where: { name },
        update: { category: z.kategorie },
        create: { name, category: z.kategorie },
      });
      zutatIds.set(name, row.id);
    }
  }
  const tagIds = new Map<string, string>();
  for (const t of Object.values(TAGS)) {
    const row = await prisma.tag.upsert({ where: { name: t[s] }, update: {}, create: { name: t[s] } });
    tagIds.set(t[s], row.id);
  }

  const rezeptIds: string[] = [];
  for (const [i, r] of REZEPTE.entries()) {
    const text = r[s];
    const n = NAEHRWERTE[r.bild];
    const recipe = await prisma.recipe.create({
      data: {
        title: text.titel,
        description: text.beschreibung,
        servings: r.portionen,
        prepTime: r.vorbereiten,
        cookTime: r.kochen,
        caloriesPerServing: n[0], proteinPerServing: n[1], fatPerServing: n[2], saturatedFatPerServing: n[3],
        carbsPerServing: n[4], sugarPerServing: n[5], fiberPerServing: n[6],
        instructions: text.schritte,
        mainIngredients: r.zutaten.slice(0, 3).map((z) => z[s]),
        imageUrl: `${BILDER_URL}/${r.bild}.jpg`,
        source: "manual",
        language: s,
        rating: [5, 4, 4, 5, 3, 4, 5, 4, 5, 4][i] ?? null,
        createdById: (i % 2 === 0 ? a : b).id,
        familyId: familie.id,
        tags: { create: r.tags.map((k) => ({ tagId: tagIds.get(TAGS[k][s])! })) },
      },
    });
    await prisma.recipeIngredient.createMany({
      data: r.zutaten.map((z) => ({ recipeId: recipe.id, ingredientId: zutatIds.get(z[s])!, amount: z.menge, unit: z.einheit })),
    });
    rezeptIds.push(recipe.id);
  }

  // Favoriten beider Mitglieder.
  await prisma.userFavorite.createMany({
    data: [0, 2, 3, 6, 8].map((i) => ({ userId: a.id, recipeId: rezeptIds[i] })).concat([1, 3, 9].map((i) => ({ userId: b.id, recipeId: rezeptIds[i] }))),
  });

  // Wochenplan: jeden Abend der nächsten sieben Tage ein Gericht, dazu einige Mittage, ein Frühstück, ein Snack.
  // [Tag ab heute, Rezept-Index, Portionen]
  const plan: Array<[number, "breakfast" | "lunch" | "dinner" | "snack", number, number]> = [
    [0, "dinner", 0, 4], [1, "dinner", 1, 4], [2, "dinner", 9, 4], [3, "dinner", 5, 2],
    [4, "dinner", 7, 4], [5, "dinner", 4, 4], [6, "dinner", 3, 4],
    [0, "lunch", 6, 2], [2, "lunch", 2, 4], [3, "lunch", 1, 2],
    [1, "breakfast", 3, 4], [3, "snack", 8, 2],
  ];
  await prisma.mealPlan.createMany({
    data: plan.map(([tag, art, rezept, portionen], i) => ({
      date: new Date(tagTag(tag)), mealType: art, recipeId: rezeptIds[rezept], servings: portionen, userId: (i % 2 === 0 ? a : b).id, familyId: familie.id,
    })),
  });

  // Einkaufsliste: Zutaten aus den geplanten Gerichten, einige abgehakt, ein paar von Hand.
  const liste = await prisma.shoppingList.create({
    data: { name: fam.liste, startDate: new Date(tagTag(0)), endDate: new Date(tagTag(6)), familyId: familie.id },
  });
  const posten: Array<{ ref: [number, number]; menge: number; abgehakt: boolean }> = [
    { ref: [0, 1], menge: 1, abgehakt: true }, // Dosentomaten
    { ref: [0, 0], menge: 6, abgehakt: true }, // Eier
    { ref: [0, 5], menge: 250, abgehakt: false }, // Feta
    { ref: [0, 2], menge: 2, abgehakt: false }, // Paprika
    { ref: [1, 0], menge: 400, abgehakt: true }, // Spaghetti
    { ref: [1, 3], menge: 1, abgehakt: false }, // Basilikum
    { ref: [1, 4], menge: 60, abgehakt: false }, // Parmesan
    { ref: [5, 0], menge: 300, abgehakt: false }, // Lachsfilet
    { ref: [5, 4], menge: 2, abgehakt: false }, // Zitrone
    { ref: [3, 1], menge: 500, abgehakt: true }, // Milch
    { ref: [8, 0], menge: 5, abgehakt: false }, // Äpfel
    { ref: [9, 2], menge: 250, abgehakt: false }, // Blattspinat
  ];
  await prisma.shoppingItem.createMany({
    data: posten.map((p) => {
      const z = REZEPTE[p.ref[0]].zutaten[p.ref[1]];
      return { shoppingListId: liste.id, ingredientId: zutatIds.get(z[s])!, amount: p.menge, unit: z.einheit, checked: p.abgehakt };
    }),
  });
  // Von Hand ergänzt.
  const hand: Array<[string, string, string, number, "g" | "stueck" | "packung"]> = [
    ["Haferflocken", "Oat flakes", "Nudeln, Reis & Getreide", 500, "g"],
    ["Bananen", "Bananas", "Obst & Gemüse", 6, "stueck"],
    ["Kaffee", "Coffee", "Sonstiges", 1, "packung"],
  ];
  for (const [de, en, kategorie, menge, einheit] of hand) {
    const name = s === "de" ? de : en;
    const ing = await prisma.ingredient.upsert({ where: { name }, update: { category: kategorie }, create: { name, category: kategorie } });
    await prisma.shoppingItem.create({
      data: { shoppingListId: liste.id, ingredientId: ing.id, amount: menge, unit: einheit, isManual: true, checked: false },
    });
  }

  console.log(`${fam.familie} (${s}): ${rezeptIds.length} Rezepte, ${posten.length + hand.length} Einkaufsposten, Mitglieder ${a.name} und ${b.name}`);
}

// Nur ausführen, wenn direkt gestartet (screenshots.ts importiert die Konstanten).
if (process.argv[1] && /seed\.ts$/.test(process.argv[1])) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
