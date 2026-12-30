import type { Unit } from "@prisma/client";
import { prisma } from "./prisma";
import { isSameIngredientName } from "./ingredient-match";
import { combinedSpoonUnit, convertSpoon, isSpoonUnit, sameUnitClass, type SpoonUnit } from "./spoon-units";
import { applyStoredMapping } from "./ingredient-mapping";
import { addRecipeAmounts, type RecipeAmounts } from "./shopping-bought";
import { DEFAULT_CATEGORY } from "./categories";
import { isSprigUnit } from "./units";

// Führt offene Zeilen einer Liste zusammen, die dieselbe Zutat (auch in
// Singular/Plural) in derselben Einheit meinen. EL, TL und ml zählen als eine
// Einheit und werden umgerechnet (#370). Alle anderen Einheiten bleiben
// getrennt, abgehakte Zeilen bleiben unberührt.
//
// Ausnahme Menge 0 (#373): Ein Eintrag mit Menge 0 ("Koriander, 0 Stück") geht
// in einer offenen Zeile derselben Zutat auf, egal in welcher Einheit. Ebenso
// nimmt eine Zeile mit Menge 0 Einheit und Menge eines neuen Eintrags an. Eine
// Zeile derselben Einheitenklasse hat immer Vorrang. "1 Stück" ist eine echte
// Menge und gehört nicht dazu.
//
// Wochenplan-Zeilen (isManual: false) baut "Aktualisieren" jedes Mal neu. Was
// von Hand dazukommt, wird deshalb in manualAmount mitgeführt, damit es beim
// nächsten Aktualisieren weder verloren geht noch doppelt zählt.

export type MergeRow = {
  id: string;
  ingredientId: string;
  name: string;
  unit: string;
  amount: number;
  manualAmount: number;
  isManual: boolean;
  /** Which recipes a plan row is for, see shopping-bought.ts. */
  recipeAmounts?: RecipeAmounts;
};

// Von Hand hinzugefügte Menge ohne eigene Zeile, etwa der manualAmount einer
// Wochenplan-Zeile, die "Aktualisieren" gerade gelöscht hat.
export type ManualExtra = {
  ingredientId: string;
  name: string;
  unit: string;
  amount: number;
};

export type MergePlan = {
  updates: { id: string; amount: number; manualAmount: number; unit: string; recipeAmounts?: RecipeAmounts }[];
  deletes: string[];
  creates: ManualExtra[];
};

type Group = {
  rowId: string | null;
  ingredientId: string;
  name: string;
  unit: string;
  amount: number;
  manualAmount: number;
  isManual: boolean;
  recipeAmounts: RecipeAmounts;
  changed: boolean;
};

// Zwei Mengen in einer Zeile zusammenzählen: gleiche Einheit einfach addieren,
// EL/TL/ml in die gemeinsame Einheit umrechnen.
function sumInto(
  group: { unit: string; amount: number; manualAmount: number },
  entry: { unit: string; amount: number; manualAmount: number }
): void {
  if (group.unit !== entry.unit && isSpoonUnit(group.unit) && isSpoonUnit(entry.unit)) {
    const target = combinedSpoonUnit(group.unit, entry.unit);
    group.amount = convertSpoon(group.amount, group.unit, target) + convertSpoon(entry.amount, entry.unit, target);
    group.manualAmount =
      convertSpoon(group.manualAmount, group.unit, target) + convertSpoon(entry.manualAmount, entry.unit, target);
    group.unit = target;
    return;
  }
  group.amount += entry.amount;
  group.manualAmount += entry.manualAmount;
}

export function planMerge(rows: MergeRow[], extras: ManualExtra[] = []): MergePlan {
  const groups: Group[] = [];
  const deletes: string[] = [];
  // Zeile derselben Einheitenklasse zuerst. Sonst, nur bei Menge 0 auf einer
  // der beiden Seiten, die erste Zeile derselben Zutat in beliebiger Einheit.
  const find = (name: string, unit: string, amount: number) => {
    const sameName = groups.filter((g) => isSameIngredientName(g.name, name));
    return (
      sameName.find((g) => sameUnitClass(g.unit, unit)) ??
      (amount === 0 ? sameName[0] : sameName.find((g) => g.amount === 0))
    );
  };

  const add = (
    entry: { ingredientId: string; name: string; unit: string; amount: number; manualAmount: number; isManual: boolean; recipeAmounts?: RecipeAmounts },
    rowId: string | null
  ) => {
    const group = find(entry.name, entry.unit, entry.amount);
    if (!group) {
      groups.push({ ...entry, recipeAmounts: entry.recipeAmounts ?? {}, rowId, changed: rowId === null });
      return;
    }
    group.recipeAmounts = addRecipeAmounts(group.recipeAmounts, entry.recipeAmounts ?? {});
    if (!sameUnitClass(group.unit, entry.unit)) {
      // Menge 0 auf einer Seite (#373): die Zeile mit Menge > 0 gibt Einheit
      // und Menge vor. Wochenplan-Zeilen zählen das Hinzugekommene als manuell.
      if (entry.amount > 0) {
        group.unit = entry.unit;
        group.amount = entry.amount;
      }
      group.manualAmount += group.isManual ? 0 : entry.isManual ? entry.amount : entry.manualAmount;
      group.changed = true;
      if (rowId) deletes.push(rowId);
      return;
    }
    // Auf einer Wochenplan-Zeile zählt alles Hinzugekommene als manueller Anteil.
    sumInto(group, {
      unit: entry.unit,
      amount: entry.amount,
      manualAmount: group.isManual ? 0 : entry.isManual ? entry.amount : entry.manualAmount,
    });
    group.changed = true;
    if (rowId) deletes.push(rowId);
  };

  // Wochenplan-Zeilen zuerst: sie bleiben stehen, Manuelles wird auf sie addiert.
  for (const row of rows.filter((r) => !r.isManual)) add(row, row.id);
  for (const row of rows.filter((r) => r.isManual)) add({ ...row, manualAmount: 0 }, row.id);
  for (const extra of extras) add({ ...extra, manualAmount: 0, isManual: true }, null);

  return {
    updates: groups
      .filter((g) => g.rowId && g.changed)
      .map((g) => ({
        id: g.rowId!, amount: g.amount, manualAmount: g.manualAmount, unit: g.unit,
        ...(Object.keys(g.recipeAmounts).length > 0 && { recipeAmounts: g.recipeAmounts }),
      })),
    deletes,
    creates: groups
      .filter((g) => !g.rowId)
      .map(({ ingredientId, name, unit, amount }) => ({ ingredientId, name, unit, amount })),
  };
}

export async function mergeListItems(listId: string, extras: ManualExtra[] = []): Promise<void> {
  const items = await prisma.shoppingItem.findMany({
    where: { shoppingListId: listId, checked: false },
    include: { ingredient: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
  });
  const plan = planMerge(
    items.map((i) => ({
      id: i.id,
      ingredientId: i.ingredientId,
      name: i.ingredient.name,
      unit: i.unit,
      amount: Number(i.amount),
      manualAmount: Number(i.manualAmount),
      isManual: i.isManual,
      recipeAmounts: i.recipeAmounts as RecipeAmounts,
    })),
    extras
  );
  if (plan.updates.length + plan.deletes.length + plan.creates.length === 0) return;

  await prisma.$transaction([
    ...plan.updates.map((u) =>
      prisma.shoppingItem.update({
        where: { id: u.id },
        data: { amount: u.amount, manualAmount: u.manualAmount, unit: u.unit as Unit, recipeAmounts: u.recipeAmounts },
      })
    ),
    prisma.shoppingItem.deleteMany({ where: { id: { in: plan.deletes } } }),
    prisma.shoppingItem.createMany({
      data: plan.creates.map((c) => ({
        shoppingListId: listId,
        ingredientId: c.ingredientId,
        amount: c.amount,
        unit: c.unit as Unit,
        isManual: true,
      })),
    }),
  ]);
}

// Fügt eine Zutat hinzu, egal ob aus der App oder per Agent. Der Name geht
// zuerst durch die gespeicherte Zuordnung der Familie (#370), ohne Modellaufruf.
// Steht die Zutat in Singular oder Plural schon offen in derselben Einheit auf
// der Liste, wird die Menge addiert (EL, TL und ml zählen als eine Einheit);
// sonst entsteht eine neue Zeile, bei vorhandener Zutat unter deren Namen.
// Abgehakte Zeilen bleiben außen vor.
// Zweige und Stiele werden ein Bund; steht schon eins offen da, bleibt die
// Menge und Einheit bleiben, und diese Zeile kommt zurück (#425). Eine
// Wochenplan-Zeile merkt sich den Handeintrag als manualAmount von einem Bund,
// sonst verschwände er mit dem Gericht.
// Grenze: Es kann ein Bund zu viel auf der Liste stehen, ein Handeintrag geht
// dabei nicht verloren. Die Zeile hält nicht fest, ob ihr Bund nur für Zweige
// steht. Kommt zu den Zweigen noch ein Bund derselben Zutat, zählt es dazu.
export async function addOrMergeItem(
  listId: string,
  input: { name: string; amount: number; unit: Unit; category: string }
) {
  const list = await prisma.shoppingList.findUnique({
    where: { id: listId },
    select: { familyId: true },
  });
  const mapped = list
    ? await applyStoredMapping(list.familyId, input)
    : { name: input.name, amount: input.amount, unit: input.unit as string, category: null };
  const sprigs = isSprigUnit(mapped.unit);
  if (sprigs) Object.assign(mapped, { amount: 1, unit: "bund" });
  const unitIn = mapped.unit as Unit;
  const name = mapped.name;
  const category = mapped.category && input.category === DEFAULT_CATEGORY ? mapped.category : input.category;

  const readMatches = async () => {
    const openItems = await prisma.shoppingItem.findMany({
      where: { shoppingListId: listId, checked: false },
      include: { ingredient: true },
      orderBy: { createdAt: "asc" },
    });
    return openItems
      .filter((i) => isSameIngredientName(i.ingredient.name, name))
      .sort((a, b) => Number(b.ingredient.name === name) - Number(a.ingredient.name === name));
  };

  // Schreibzugriffe auf bestehende Zeilen sind an den gelesenen Stand gebunden
  // (nicht abgehakt, Einheit, bei 0-Zeilen Menge 0). Hat ein gleichzeitiger
  // Aufruf die Zeile inzwischen geändert, wird neu gelesen und gesucht. Nach
  // MAX_TRIES entsteht eine eigene Zeile, damit nie eine Menge verloren geht.
  const MAX_TRIES = 4;
  let matches: Awaited<ReturnType<typeof readMatches>> = [];
  for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
    matches = await readMatches();

    const bunches = sprigs ? matches.filter((i) => i.unit === "bund" && Number(i.amount) > 0) : [];
    if (bunches.length > 0) {
      // Trägt eine Zeile schon etwas von Hand, ist nichts zu merken.
      const kept = bunches.find((i) => i.isManual || Number(i.manualAmount) >= 1);
      if (kept) return kept;
      const plan = bunches[0];
      const { count } = await prisma.shoppingItem.updateMany({
        where: { id: plan.id, checked: false, unit: "bund", amount: plan.amount, manualAmount: plan.manualAmount },
        data: { manualAmount: 1 },
      });
      if (count === 0) continue;
      return prisma.shoppingItem.findUniqueOrThrow({ where: { id: plan.id }, include: { ingredient: true } });
    }

    // Gleiche Einheit (EL/TL/ml: umgerechnet): Menge addieren. Andere Einheit: eigene Zeile.
    // Ausnahme Menge 0 (#373): ein Eintrag mit Menge 0 geht in der ersten Zeile
    // derselben Zutat auf, und eine Zeile mit Menge 0 nimmt Einheit und Menge
    // des Neuen an. Eine Zeile derselben Einheitenklasse hat Vorrang.
    const sameUnit = matches.find((i) => sameUnitClass(i.unit, unitIn));
    if (!sameUnit) {
      if (mapped.amount === 0 && matches[0]) return matches[0];
      const empty = matches.find((i) => Number(i.amount) === 0);
      if (empty) {
        const { count } = await prisma.shoppingItem.updateMany({
          where: { id: empty.id, checked: false, amount: 0, unit: empty.unit },
          data: {
            amount: mapped.amount,
            unit: unitIn,
            ...(empty.isManual ? {} : { manualAmount: { increment: mapped.amount } }),
          },
        });
        if (count === 0) continue;
        return prisma.shoppingItem.findUniqueOrThrow({ where: { id: empty.id }, include: { ingredient: true } });
      }
    }
    if (sameUnit) {
      // Gleiche Einheit: atomar erhöhen, wie bisher (zwei Agent-Aufrufe gleichzeitig).
      // An die gelesene Einheit gebunden: stellt ein anderer Aufruf die 0-Zeile
      // gerade auf eine andere Einheit um, würde sonst in der falschen gezählt.
      if (sameUnit.unit === unitIn) {
        const { count } = await prisma.shoppingItem.updateMany({
          where: { id: sameUnit.id, checked: false, unit: unitIn },
          data: {
            amount: { increment: mapped.amount },
            ...(sameUnit.isManual ? {} : { manualAmount: { increment: mapped.amount } }),
          },
        });
        if (count === 0) continue;
        return prisma.shoppingItem.findUniqueOrThrow({ where: { id: sameUnit.id }, include: { ingredient: true } });
      }
      // EL/TL/ml in der Zeile in eine gemeinsame Einheit umrechnen (nicht atomar, seit #370 bekannt).
      const from = sameUnit.unit as SpoonUnit;
      const target = combinedSpoonUnit(from, unitIn as SpoonUnit);
      const added = convertSpoon(mapped.amount, unitIn as SpoonUnit, target);
      return prisma.shoppingItem.update({
        where: { id: sameUnit.id },
        data: {
          amount: convertSpoon(Number(sameUnit.amount), from, target) + added,
          unit: target as Unit,
          ...(sameUnit.isManual
            ? {}
            : { manualAmount: convertSpoon(Number(sameUnit.manualAmount), from, target) + added }),
        },
        include: { ingredient: true },
      });
    }
    break;
  }

  const ingredient = matches[0]?.ingredient ?? await prisma.ingredient.upsert({
    where: { name },
    update: {},
    create: { name, category },
  });

  return prisma.shoppingItem.create({
    data: {
      shoppingListId: listId,
      ingredientId: ingredient.id,
      amount: mapped.amount,
      unit: unitIn,
      isManual: true,
    },
    include: { ingredient: true },
  });
}
