import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { planMerge, type MergeRow } from "@/lib/shopping-merge";

let n = 0;
function row(name: string, amount: number, unit: string, isManual: boolean, manualAmount = 0): MergeRow {
  n++;
  return { id: `r${n}`, ingredientId: `ing-${name}`, name, unit, amount, manualAmount, isManual };
}

describe("planMerge", () => {
  it("two plan rows become one that is for the recipes of both", () => {
    const a = { ...row("Tomate", 500, "g", false), recipeAmounts: { a: 500 } };
    const b = { ...row("Tomaten", 400, "g", false), recipeAmounts: { a: 100, b: 300 } };
    expect(planMerge([a, b]).updates).toMatchObject([{ amount: 900, recipeAmounts: { a: 600, b: 300 } }]);
  });

  it("führt eine Agent-/App-Zeile in die Wochenplan-Zeile: 10 Ei + 1 Eier = 11", () => {
    const plan = row("Ei", 10, "stueck", false);
    const manual = row("Eier", 1, "stueck", true);
    const result = planMerge([plan, manual]);
    expect(result.updates).toEqual([{ id: plan.id, amount: 11, manualAmount: 1, unit: "stueck" }]);
    expect(result.deletes).toEqual([manual.id]);
    expect(result.creates).toEqual([]);
  });

  it("führt doppelte manuelle Zeilen zusammen: 2 + 1 Tomaten = 3", () => {
    const a = row("Tomaten", 2, "stueck", true);
    const b = row("Tomaten", 1, "stueck", true);
    const result = planMerge([a, b]);
    expect(result.updates).toEqual([{ id: a.id, amount: 3, manualAmount: 0, unit: "stueck" }]);
    expect(result.deletes).toEqual([b.id]);
  });

  it("lässt verschiedene Einheiten getrennt: 900 g Tomate und 3 Stück Tomaten", () => {
    const g = row("Tomate", 900, "g", false);
    const st = row("Tomaten", 3, "stueck", true);
    expect(planMerge([g, st])).toEqual({ updates: [], deletes: [], creates: [] });
  });

  it("lässt verschiedene Zutaten getrennt", () => {
    expect(planMerge([row("Ei", 1, "stueck", true), row("Eis", 1, "stueck", true)]).deletes).toEqual([]);
    expect(planMerge([row("Joghurt", 1, "stueck", true), row("Joghurt, natur", 1, "stueck", true)]).deletes).toEqual([]);
  });

  it("trägt manuelle Mengen gelöschter Wochenplan-Zeilen auf die neue Zeile", () => {
    const plan = row("Ei", 10, "stueck", false);
    const result = planMerge([plan], [{ ingredientId: "ing-Ei", name: "Ei", unit: "stueck", amount: 3 }]);
    expect(result.updates).toEqual([{ id: plan.id, amount: 13, manualAmount: 3, unit: "stueck" }]);
  });

  it("legt manuelle Mengen ohne passende Wochenplan-Zeile als eigene Zeile an", () => {
    const result = planMerge([], [{ ingredientId: "ing-Ei", name: "Ei", unit: "stueck", amount: 3 }]);
    expect(result.creates).toEqual([{ ingredientId: "ing-Ei", name: "Ei", unit: "stueck", amount: 3 }]);
  });

  it("addiert eine manuelle Menge auf eine schon vorhandene manuelle Zeile", () => {
    const manual = row("Eier", 2, "stueck", true);
    const result = planMerge([manual], [{ ingredientId: "ing-Ei", name: "Ei", unit: "stueck", amount: 3 }]);
    expect(result.updates).toEqual([{ id: manual.id, amount: 5, manualAmount: 0, unit: "stueck" }]);
    expect(result.creates).toEqual([]);
  });

  it("ändert nichts, wenn nichts doppelt ist", () => {
    expect(planMerge([row("Mehl", 500, "g", false), row("Milch", 1, "l", true)])).toEqual({
      updates: [],
      deletes: [],
      creates: [],
    });
  });
});

describe("planMerge mit EL, TL und ml (#370)", () => {
  it("Wochenplan-Zeile 2 EL + Handzeile 60 ml = 90 ml, die Wochenplan-Zeile ändert ihre Einheit", () => {
    const plan = row("Olivenöl", 2, "el", false);
    const manual = row("Olivenöl", 60, "ml", true);
    const result = planMerge([plan, manual]);
    expect(result.updates).toEqual([{ id: plan.id, amount: 90, manualAmount: 60, unit: "ml" }]);
    expect(result.deletes).toEqual([manual.id]);
  });

  it("zwei Handzeilen 1 EL und 1 TL werden zu 4 TL", () => {
    const a = row("Honig", 1, "el", true);
    const b = row("Honig", 1, "tl", true);
    const result = planMerge([a, b]);
    expect(result.updates).toEqual([{ id: a.id, amount: 4, manualAmount: 0, unit: "tl" }]);
  });

  it("manualAmount wird mit umgerechnet: Zeile 3 EL (davon 1 EL von Hand) + extra 30 ml = 75 ml, davon 45 ml von Hand", () => {
    const plan = row("Öl", 3, "el", false, 1);
    const result = planMerge([plan], [{ ingredientId: "i", name: "Öl", unit: "ml", amount: 30 }]);
    expect(result.updates).toEqual([{ id: plan.id, amount: 75, manualAmount: 45, unit: "ml" }]);
  });

  it("Liter bleibt eine eigene Zeile", () => {
    expect(planMerge([row("Milch", 1, "l", false), row("Milch", 100, "ml", true)])).toEqual({
      updates: [],
      deletes: [],
      creates: [],
    });
  });

  it("zweimal angewendet ändert sich nichts mehr", () => {
    const plan = row("Öl", 2, "el", false);
    const manual = row("Öl", 60, "ml", true);
    const first = planMerge([plan, manual]);
    const merged = { ...plan, amount: first.updates[0].amount, unit: first.updates[0].unit, manualAmount: first.updates[0].manualAmount };
    expect(planMerge([merged])).toEqual({ updates: [], deletes: [], creates: [] });
  });
});

describe("planMerge mit Menge 0 (#373)", () => {
  it("Handzeile 0 Stück geht in der Wochenplan-Zeile 6 EL auf", () => {
    const plan = row("Koriandergrün", 6, "el", false);
    const manual = row("Koriandergrün", 0, "stueck", true);
    const result = planMerge([plan, manual]);
    expect(result.updates).toEqual([{ id: plan.id, amount: 6, manualAmount: 0, unit: "el" }]);
    expect(result.deletes).toEqual([manual.id]);
    expect(result.creates).toEqual([]);
  });

  it("Handzeile 6 EL kommt zur Handzeile 0 Stück: die Zeile übernimmt Einheit und Menge", () => {
    const zero = row("Koriandergrün", 0, "stueck", true);
    const qty = row("Koriandergrün", 6, "el", true);
    const result = planMerge([zero, qty]);
    expect(result.updates).toEqual([{ id: zero.id, amount: 6, manualAmount: 0, unit: "el" }]);
    expect(result.deletes).toEqual([qty.id]);
  });

  it("Handmenge auf Wochenplan-Zeile mit Menge 0 landet in manualAmount, in der Einheit der Handmenge", () => {
    const plan = row("Salz", 0, "prise", false);
    const manual = row("Salz", 2, "tl", true);
    const result = planMerge([plan, manual]);
    expect(result.updates).toEqual([{ id: plan.id, amount: 2, manualAmount: 2, unit: "tl" }]);
    expect(result.deletes).toEqual([manual.id]);
  });

  it("Menge aus ManualExtra (gelöschte Wochenplan-Zeile) geht in die 0-Zeile", () => {
    const zero = row("Koriandergrün", 0, "stueck", true);
    const result = planMerge([zero], [{ ingredientId: "i", name: "Koriandergrün", unit: "el", amount: 3 }]);
    expect(result.updates).toEqual([{ id: zero.id, amount: 3, manualAmount: 0, unit: "el" }]);
    expect(result.creates).toEqual([]);
  });

  it("eine ManualExtra mit Menge 0 geht in der vorhandenen Zeile auf, ohne eigene Zeile", () => {
    const plan = row("Koriandergrün", 6, "el", false);
    const result = planMerge([plan], [{ ingredientId: "i", name: "Koriandergrün", unit: "stueck", amount: 0 }]);
    expect(result.creates).toEqual([]);
    expect(result.updates).toEqual([{ id: plan.id, amount: 6, manualAmount: 0, unit: "el" }]);
  });

  it("Zeile derselben Einheitenklasse hat Vorrang vor der ersten Zeile mit anderer Einheit", () => {
    const el = row("Koriander", 6, "el", true);
    const bund = row("Koriander", 2, "bund", true);
    const zero = row("Koriander", 0, "bund", true);
    const result = planMerge([el, bund, zero]);
    expect(result.updates).toEqual([{ id: bund.id, amount: 2, manualAmount: 0, unit: "bund" }]);
    expect(result.deletes).toEqual([zero.id]);
  });

  it("0 Stück neben 6 EL und 2 Bund geht in genau einer Zeile auf, die andere bleibt unverändert", () => {
    const el = row("Koriander", 6, "el", true);
    const zero = row("Koriander", 0, "stueck", true);
    const bund = row("Koriander", 2, "bund", true);
    const result = planMerge([el, zero, bund]);
    expect(result.updates).toEqual([{ id: el.id, amount: 6, manualAmount: 0, unit: "el" }]);
    expect(result.deletes).toEqual([zero.id]);
  });

  it("drei Zeilen (0 Stück, 6 EL, 2 Bund): EL und Bund werden nicht vermischt, die 0-Zeile geht in genau einer auf", () => {
    for (const order of [[0, 1, 2], [1, 2, 0], [2, 1, 0], [0, 2, 1]]) {
      const base = [
        row("Koriander", 0, "stueck", true),
        row("Koriander", 6, "el", true),
        row("Koriander", 2, "bund", true),
      ];
      const result = planMerge(order.map((i) => base[i]));
      expect(result.deletes).toHaveLength(1);
      const units = new Set([
        ...base.filter((r) => !result.deletes.includes(r.id)).map((r) => {
          const u = result.updates.find((x) => x.id === r.id);
          return `${u?.amount ?? r.amount} ${u?.unit ?? r.unit}`;
        }),
      ]);
      expect([...units].sort()).toEqual(["2 bund", "6 el"]);
    }
  });

  it("1 Stück ist eine echte Menge: bleibt neben 6 EL eine eigene Zeile", () => {
    const plan = row("Koriandergrün", 6, "el", false);
    const manual = row("Koriandergrün", 1, "stueck", true);
    expect(planMerge([plan, manual])).toEqual({ updates: [], deletes: [], creates: [] });
  });

  it("Salz und Pfeffer: zwei 0-Zeilen derselben Zutat in prise fallen wie bisher zusammen", () => {
    const plan = row("Salz", 0, "prise", false);
    const manual = row("Salz", 0, "prise", true);
    const result = planMerge([plan, manual]);
    expect(result.updates).toEqual([{ id: plan.id, amount: 0, manualAmount: 0, unit: "prise" }]);
    expect(result.deletes).toEqual([manual.id]);
  });

  it("abgehakte Zeilen sind nicht in den Zeilen, also unberührt: nur die 0-Zeile bleibt allein stehen", () => {
    expect(planMerge([row("Koriander", 0, "stueck", true)])).toEqual({ updates: [], deletes: [], creates: [] });
  });

  it("zweimal angewendet ändert sich nichts mehr", () => {
    const plan = row("Koriandergrün", 0, "stueck", false);
    const manual = row("Koriandergrün", 6, "el", true);
    const first = planMerge([plan, manual]);
    const u = first.updates[0];
    const merged = { ...plan, amount: u.amount, unit: u.unit, manualAmount: u.manualAmount };
    expect(u).toEqual({ id: plan.id, amount: 6, manualAmount: 6, unit: "el" });
    expect(planMerge([merged])).toEqual({ updates: [], deletes: [], creates: [] });
  });
});
