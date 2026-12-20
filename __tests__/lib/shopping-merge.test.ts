import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { planMerge, type MergeRow } from "@/lib/shopping-merge";

let n = 0;
function row(name: string, amount: number, unit: string, isManual: boolean, manualAmount = 0): MergeRow {
  n++;
  return { id: `r${n}`, ingredientId: `ing-${name}`, name, unit, amount, manualAmount, isManual };
}

describe("planMerge", () => {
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
