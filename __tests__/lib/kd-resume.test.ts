import { describe, it, expect } from "vitest";
import {
  KD_RESUME_KEY,
  buildResume,
  clearResume,
  discardResume,
  clampToRecipe,
  freshResume,
  isStale,
  loadResume,
  parseResume,
  saveResume,
  startServings,
  startState,
  type KdResume,
  type KdStore,
} from "@/lib/kd-resume";

const NOW = new Date("2026-11-17T18:00:00Z"); // 19 Uhr in Berlin
const base: KdResume = { recipeId: "r1", title: "Risotto", servings: 3, tab: 1, steps: [2, 1], part: "Ofenkürbis", total: 2, date: "2026-11-17" };

function memory(initial?: string): KdStore & { data: Map<string, string> } {
  const data = new Map<string, string>(initial ? [[KD_RESUME_KEY, initial]] : []);
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

describe("parseResume", () => {
  it("liest einen gültigen Stand", () => {
    expect(parseResume(JSON.stringify(base))).toEqual(base);
  });
  it.each([
    ["null", null],
    ["leer", ""],
    ["kein JSON", "{kaputt"],
    ["kein Objekt", "42"],
    ["ohne Rezept", JSON.stringify({ ...base, recipeId: "" })],
    ["Portionen 0", JSON.stringify({ ...base, servings: 0 })],
    ["Portionen Text", JSON.stringify({ ...base, servings: "3" })],
    ["Reiter negativ", JSON.stringify({ ...base, tab: -1 })],
    ["Schritte kein Array", JSON.stringify({ ...base, steps: "1" })],
    ["Schritt Bruch", JSON.stringify({ ...base, steps: [1.5] })],
    ["Datum falsch", JSON.stringify({ ...base, date: "gestern" })],
  ])("verwirft %s", (_n, raw) => {
    expect(parseResume(raw as string | null)).toBeNull();
  });
});

describe("Veralten", () => {
  it("ist von heute nicht veraltet, von gestern schon (Berliner Tag, nicht UTC)", () => {
    expect(isStale(base, NOW)).toBe(false);
    expect(isStale({ ...base, date: "2026-11-16" }, NOW)).toBe(true);
    // 23:30 UTC ist in Berlin schon der nächste Tag
    expect(isStale(base, new Date("2026-11-17T23:30:00Z"))).toBe(true);
  });
  it("freshResume gibt veraltete und kaputte Stände nicht zurück", () => {
    expect(freshResume(JSON.stringify(base), NOW)).toEqual(base);
    expect(freshResume(JSON.stringify({ ...base, date: "2026-11-16" }), NOW)).toBeNull();
    expect(freshResume("x", NOW)).toBeNull();
  });
});

describe("clampToRecipe / startState", () => {
  it("begrenzt Reiter und Schritte auf die heutigen Zahlen", () => {
    expect(clampToRecipe({ ...base, tab: 5, steps: [9, 9, 9] }, [3, 2])).toEqual({ tab: 1, steps: [2, 1] });
  });
  it("füllt fehlende Schritte mit 0 auf", () => {
    expect(clampToRecipe({ ...base, tab: 0, steps: [1] }, [3, 2])).toEqual({ tab: 0, steps: [1, 0] });
  });
  it("Rezept ohne Schritte: nichts zu merken", () => {
    expect(clampToRecipe(base, [])).toBeNull();
    expect(startState(base, "r1", [])).toEqual({ tab: 0, steps: [] });
  });
  it("startState: anderes Rezept oder kein Stand beginnt von vorn", () => {
    expect(startState(base, "anderes", [3, 2])).toEqual({ tab: 0, steps: [] });
    expect(startState(null, "r1", [3, 2])).toEqual({ tab: 0, steps: [] });
    expect(startState(base, "r1", [3, 2])).toEqual({ tab: 1, steps: [2, 1] });
  });
});

describe("startServings", () => {
  it("die Adresse gilt, wenn sie 1 bis 100 nennt", () => {
    expect(startServings("5", base, "r1", 4)).toBe(5);
    expect(startServings("5", null, "r1", 4)).toBe(5);
    expect(startServings("13", base, "r1", 4)).toBe(13);
    expect(startServings("100", base, "r1", 4)).toBe(100);
  });
  it("ohne gültige Adresse: gemerkte Portionen desselben Rezepts", () => {
    expect(startServings(null, base, "r1", 4)).toBe(3);
    expect(startServings("0", base, "r1", 4)).toBe(3);
    expect(startServings("101", base, "r1", 4)).toBe(3);
    expect(startServings("abc", base, "r1", 4)).toBe(3);
  });
  it("sonst die Portionen des Rezepts, auch über 12", () => {
    expect(startServings(null, base, "anderes", 4)).toBe(4);
    expect(startServings(null, null, "r1", 20)).toBe(20);
  });
});

describe("Speicher", () => {
  it("schreibt und liest", () => {
    const store = memory();
    saveResume(base, store);
    expect(loadResume(store, NOW)).toEqual(base);
  });
  it("liest nichts Veraltetes", () => {
    const store = memory(JSON.stringify({ ...base, date: "2026-11-16" }));
    expect(loadResume(store, NOW)).toBeNull();
  });
  it("übersteht einen Speicher, der wirft, und einen fehlenden", () => {
    const broken: KdStore = {
      getItem: () => {
        throw new Error("gesperrt");
      },
      setItem: () => {
        throw new Error("voll");
      },
      removeItem: () => {},
    };
    expect(() => saveResume(base, broken)).not.toThrow();
    expect(loadResume(broken, NOW)).toBeNull();
    expect(() => saveResume(base, null)).not.toThrow();
    expect(loadResume(null, NOW)).toBeNull();
  });
  it("clearResume löscht nur den Stand des genannten Rezepts", () => {
    const store = memory(JSON.stringify(base));
    clearResume("anderes", store);
    expect(store.data.has(KD_RESUME_KEY)).toBe(true);
    clearResume("r1", store);
    expect(store.data.has(KD_RESUME_KEY)).toBe(false);
  });
  it("buildResume setzt den Berliner Tag", () => {
    expect(buildResume({ recipeId: "r", title: "T", servings: 2, tab: 0, steps: [], part: "", total: 3, now: new Date("2026-11-16T23:30:00Z") }).date).toBe("2026-11-17");
  });
});

describe("Los beginnt bei Schritt 1 (#223)", () => {
  const counts = [3, 2];
  it("Los: der gemerkte Stand desselben Rezepts ist verworfen, Start bei Reiter 1, Schritt 1", () => {
    const store = memory(JSON.stringify(base));
    clearResume("r1", store); // das tut "Los" in der Übersicht
    expect(startState(loadResume(store, NOW), "r1", counts)).toEqual({ tab: 0, steps: [] });
  });
  it("Los behält die Portionen aus der Adresse", () => {
    const store = memory(JSON.stringify(base));
    clearResume("r1", store);
    expect(startServings("5", loadResume(store, NOW), "r1", 4)).toBe(5);
  });
  it("Los lässt den Stand eines anderen Rezepts stehen", () => {
    const store = memory(JSON.stringify(base));
    clearResume("r2", store);
    expect(loadResume(store, NOW)).toEqual(base);
  });
  it("Weiterkochen (ohne Los): der gemerkte Stand gilt", () => {
    const store = memory(JSON.stringify(base));
    expect(startState(loadResume(store, NOW), "r1", counts)).toEqual({ tab: 1, steps: [2, 1] });
  });
});

describe("discardResume (#350)", () => {
  it("löscht den Stand, auch den eines anderen Rezepts, und verträgt einen leeren Speicher", () => {
    const data = new Map<string, string>([[KD_RESUME_KEY, JSON.stringify(buildResume({ recipeId: "a", title: "A", servings: 2, tab: 0, steps: [1], part: "", total: 3 }))]]);
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    discardResume(store);
    expect(data.has(KD_RESUME_KEY)).toBe(false);
    expect(() => discardResume(store)).not.toThrow();
    expect(() => discardResume(null)).not.toThrow();
  });
});
