import type { Unit } from "@prisma/client";
import { prisma } from "./prisma";
import { isSameIngredientName } from "./ingredient-match";

// Führt offene Zeilen einer Liste zusammen, die dieselbe Zutat (auch in
// Singular/Plural) in derselben Einheit meinen. Verschiedene Einheiten bleiben
// getrennt, abgehakte Zeilen bleiben unberührt.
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
  updates: { id: string; amount: number; manualAmount: number }[];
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
  changed: boolean;
};

export function planMerge(rows: MergeRow[], extras: ManualExtra[] = []): MergePlan {
  const groups: Group[] = [];
  const deletes: string[] = [];
  const find = (name: string, unit: string) =>
    groups.find((g) => g.unit === unit && isSameIngredientName(g.name, name));

  const add = (
    entry: { ingredientId: string; name: string; unit: string; amount: number; manualAmount: number; isManual: boolean },
    rowId: string | null
  ) => {
    const group = find(entry.name, entry.unit);
    if (!group) {
      groups.push({ ...entry, rowId, changed: rowId === null });
      return;
    }
    group.amount += entry.amount;
    // Auf einer Wochenplan-Zeile zählt alles Hinzugekommene als manueller Anteil.
    group.manualAmount += group.isManual ? 0 : entry.isManual ? entry.amount : entry.manualAmount;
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
      .map((g) => ({ id: g.rowId!, amount: g.amount, manualAmount: g.manualAmount })),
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
    })),
    extras
  );
  if (plan.updates.length + plan.deletes.length + plan.creates.length === 0) return;

  await prisma.$transaction([
    ...plan.updates.map((u) =>
      prisma.shoppingItem.update({
        where: { id: u.id },
        data: { amount: u.amount, manualAmount: u.manualAmount },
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

// Fügt eine Zutat hinzu, egal ob aus der App oder per Agent. Steht sie in
// Singular oder Plural schon offen in derselben Einheit auf der Liste, wird die
// Menge addiert; sonst entsteht eine neue Zeile, bei vorhandener Zutat unter
// deren Namen. Abgehakte Zeilen bleiben außen vor.
export async function addOrMergeItem(
  listId: string,
  input: { name: string; amount: number; unit: Unit; category: string }
) {
  const openItems = await prisma.shoppingItem.findMany({
    where: { shoppingListId: listId, checked: false },
    include: { ingredient: true },
    orderBy: { createdAt: "asc" },
  });
  const matches = openItems
    .filter((i) => isSameIngredientName(i.ingredient.name, input.name))
    .sort((a, b) => Number(b.ingredient.name === input.name) - Number(a.ingredient.name === input.name));

  // Gleiche Einheit: Menge addieren. Andere Einheit: eigene Zeile, keine Umrechnung.
  const sameUnit = matches.find((i) => i.unit === input.unit);
  if (sameUnit) {
    return prisma.shoppingItem.update({
      where: { id: sameUnit.id },
      data: {
        amount: { increment: input.amount },
        ...(sameUnit.isManual ? {} : { manualAmount: { increment: input.amount } }),
      },
      include: { ingredient: true },
    });
  }

  const ingredient = matches[0]?.ingredient ?? await prisma.ingredient.upsert({
    where: { name: input.name },
    update: {},
    create: { name: input.name, category: input.category },
  });

  return prisma.shoppingItem.create({
    data: {
      shoppingListId: listId,
      ingredientId: ingredient.id,
      amount: input.amount,
      unit: input.unit,
      isManual: true,
    },
    include: { ingredient: true },
  });
}
