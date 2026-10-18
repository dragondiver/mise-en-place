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
    expect(result.updates).toEqual([{ id: plan.id, amount: 11, manualAmount: 1 }]);
    expect(result.deletes).toEqual([manual.id]);
    expect(result.creates).toEqual([]);
  });

  it("führt doppelte manuelle Zeilen zusammen: 2 + 1 Tomaten = 3", () => {
    const a = row("Tomaten", 2, "stueck", true);
    const b = row("Tomaten", 1, "stueck", true);
    const result = planMerge([a, b]);
    expect(result.updates).toEqual([{ id: a.id, amount: 3, manualAmount: 0 }]);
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
    expect(result.updates).toEqual([{ id: plan.id, amount: 13, manualAmount: 3 }]);
  });

  it("legt manuelle Mengen ohne passende Wochenplan-Zeile als eigene Zeile an", () => {
    const result = planMerge([], [{ ingredientId: "ing-Ei", name: "Ei", unit: "stueck", amount: 3 }]);
    expect(result.creates).toEqual([{ ingredientId: "ing-Ei", name: "Ei", unit: "stueck", amount: 3 }]);
  });

  it("addiert eine manuelle Menge auf eine schon vorhandene manuelle Zeile", () => {
    const manual = row("Eier", 2, "stueck", true);
    const result = planMerge([manual], [{ ingredientId: "ing-Ei", name: "Ei", unit: "stueck", amount: 3 }]);
    expect(result.updates).toEqual([{ id: manual.id, amount: 5, manualAmount: 0 }]);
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
