import { describe, it, expect } from "vitest";
import { buildCookView, matchIngredientsByName, neededIngredients, type CookRecipeInput } from "@/lib/cook-view";
import {
  assignTabOf,
  buildStoredStepIngredients,
  hasCurrentAssignment,
  nothingToAssign,
  parseStepAssignment,
  storedStepsForTab,
  tabFingerprint,
} from "@/lib/step-ingredients";

const tab = {
  name: "",
  steps: ["Kürbis würfeln.", "Mit Salz und Pfeffer würzen.", "Salzkartoffeln abgießen."],
  ingredients: [
    { name: "Hokkaido", amount: "1", unit: "" },
    { name: "Salz, Pfeffer", amount: "", unit: "" },
    { name: "Salz", amount: "", unit: "" },
  ],
};
const assignTab = assignTabOf(tab);

describe("parseStepAssignment: Antwort des Modells prüfen", () => {
  it("macht aus 1-basierten Nummern 0-basierte Indizes", () => {
    const text = '[{"tab":1,"steps":[{"step":1,"ingredients":[1]},{"step":2,"ingredients":[2]},{"step":3,"ingredients":[]}]}]';
    expect(parseStepAssignment(text, [assignTab])).toEqual([[[0], [1], []]]);
  });

  it("wirft unbekannte Zutaten raus, auch Null, Negative, Kommazahlen und Texte", () => {
    const text = '[{"tab":1,"steps":[{"step":1,"ingredients":[1,4,0,-1,1.5,"2",2,2]}]}]';
    expect(parseStepAssignment(text, [assignTab])).toEqual([[[0, 1], null, null]]);
  });

  it("wirft unbekannte Schritte und Reiter raus", () => {
    const text = '[{"tab":2,"steps":[{"step":1,"ingredients":[1]}]},{"tab":1,"steps":[{"step":9,"ingredients":[1]},{"step":2,"ingredients":[1]}]}]';
    expect(parseStepAssignment(text, [assignTab])).toEqual([[null, [0], null]]);
  });

  it("lässt einen nicht genannten Schritt auf null, damit der Namensvergleich greift", () => {
    const text = '[{"tab":1,"steps":[{"step":1,"ingredients":[1]}]}]';
    expect(parseStepAssignment(text, [assignTab])).toEqual([[[0], null, null]]);
  });

  it("überspringt Einträge der falschen Form", () => {
    const text = '[null, 5, {"tab":1,"steps":"x"}, {"tab":1,"steps":[null,{"step":1,"ingredients":"1"},{"step":2,"ingredients":[1]}]}]';
    expect(parseStepAssignment(text, [assignTab])).toEqual([[null, [0], null]]);
  });

  it("gibt bei kaputtem JSON null zurück", () => {
    expect(parseStepAssignment("Gerne! [{", [assignTab])).toBeNull();
    expect(parseStepAssignment("", [assignTab])).toBeNull();
  });

  it("gibt null zurück, wenn kein Eintrag brauchbar ist oder die Antwort kein Array ist", () => {
    expect(parseStepAssignment('{"tab":1}', [assignTab])).toBeNull();
    expect(parseStepAssignment('[{"tab":7,"steps":[{"step":1,"ingredients":[1]}]}]', [assignTab])).toBeNull();
    expect(parseStepAssignment("[]", [assignTab])).toBeNull();
  });

  it("nimmt Markdown-Zäune hin", () => {
    const text = '```json\n[{"tab":1,"steps":[{"step":1,"ingredients":[1]}]}]\n```';
    expect(parseStepAssignment(text, [assignTab])).toEqual([[[0], null, null]]);
  });
});

describe("gespeicherte Zuordnung und veralteter Stand", () => {
  const stored = buildStoredStepIngredients([assignTab], [[[0], [1], []]]);

  it("liefert die Zuordnung, wenn Schritte und Zutaten unverändert sind", () => {
    expect(stored).not.toBeNull();
    expect(storedStepsForTab(stored, 0, tab)).toEqual([[0], [1], []]);
  });

  it("überlebt das Speichern als Json", () => {
    expect(storedStepsForTab(JSON.parse(JSON.stringify(stored)), 0, tab)).toEqual([[0], [1], []]);
  });

  it("ist veraltet, wenn ein Schritt anders lautet", () => {
    expect(storedStepsForTab(stored, 0, { ...tab, steps: ["Kürbis schälen.", ...tab.steps.slice(1)] })).toBeNull();
  });

  it("ist veraltet, wenn ein Schritt dazukommt oder fehlt", () => {
    expect(storedStepsForTab(stored, 0, { ...tab, steps: [...tab.steps, "Servieren."] })).toBeNull();
    expect(storedStepsForTab(stored, 0, { ...tab, steps: tab.steps.slice(0, 2) })).toBeNull();
  });

  it("ist veraltet, wenn Zutaten umbenannt, umsortiert oder ergänzt werden", () => {
    const [a, b, c] = tab.ingredients;
    expect(storedStepsForTab(stored, 0, { ...tab, ingredients: [{ ...a, name: "Butternut" }, b, c] })).toBeNull();
    expect(storedStepsForTab(stored, 0, { ...tab, ingredients: [b, a, c] })).toBeNull();
    expect(storedStepsForTab(stored, 0, { ...tab, ingredients: [...tab.ingredients, { name: "Öl", amount: "", unit: "" }] })).toBeNull();
  });

  it("bleibt gültig, wenn sich nur die Menge ändert", () => {
    const more = { ...tab, ingredients: tab.ingredients.map((i) => ({ ...i, amount: "99" })) };
    expect(storedStepsForTab(stored, 0, more)).toEqual([[0], [1], []]);
  });

  it("gibt null bei fehlendem, kaputtem oder fremdem Feld", () => {
    for (const raw of [null, undefined, "x", 3, {}, { version: 2, tabs: [] }, { version: 1, tabs: "x" }, { version: 1, tabs: [{ hash: 1, steps: [] }] }]) {
      expect(storedStepsForTab(raw, 0, tab)).toBeNull();
    }
  });

  it("gibt null für einen Reiter, der keinen Eintrag hat", () => {
    expect(storedStepsForTab(stored, 1, tab)).toBeNull();
  });

  it("speichert einen Reiter ohne Zuordnung als berechnet, nichts gefunden (#258)", () => {
    for (const assigned of [[null], [[null, null, null]]]) {
      const raw = buildStoredStepIngredients([assignTab], assigned);
      expect(raw).toEqual({ version: 1, tabs: [{ hash: tabFingerprint(assignTab), steps: [null, null, null] }] });
      // Auch nach dem Speichern als Json gilt er als aktuell, mit lauter null (Namensvergleich).
      expect(storedStepsForTab(JSON.parse(JSON.stringify(raw)), 0, tab)).toEqual([null, null, null]);
    }
  });

  it("speichert nichts für einen Reiter ohne Schritte oder ohne Zutaten", () => {
    expect(buildStoredStepIngredients([{ ...assignTab, ingredients: [] }], [null])).toBeNull();
    expect(buildStoredStepIngredients([{ ...assignTab, steps: [] }], [null])).toBeNull();
  });

  it("hat für einen anderen Reiter einen anderen Fingerabdruck", () => {
    expect(tabFingerprint(assignTab)).not.toBe(tabFingerprint({ ...assignTab, steps: ["x"] }));
  });
});

describe("hasCurrentAssignment (Nachlauf)", () => {
  const recipe: CookRecipeInput = {
    instructions: [],
    ingredients: [],
    components: [
      { name: "Teig", ingredients: [{ name: "Mehl" }], instructions: ["Mehl sieben."] },
      { name: "Soße", ingredients: [{ name: "Tomate" }], instructions: ["Tomate kochen."] },
    ],
  };
  const view = buildCookView(recipe);
  const tabs = view.tabs.map(assignTabOf);

  it("verlangt einen passenden Eintrag je Reiter mit Schritten", () => {
    const both = buildStoredStepIngredients(tabs, [[[0]], [[0]]]);
    expect(hasCurrentAssignment(both, view)).toBe(true);
    expect(hasCurrentAssignment(null, view)).toBe(false);
    // Ein Reiter ganz ohne Eintrag (alter Wert null) gilt als nicht berechnet.
    const onlyFirst = { version: 1, tabs: [both!.tabs[0], null] };
    expect(hasCurrentAssignment(onlyFirst, view)).toBe(false);
  });

  it("gilt ein Reiter ohne Zuordnung als aktuell, bis sich Schritte oder Zutaten ändern (#258)", () => {
    const empty = buildStoredStepIngredients(tabs, [[[0]], null]);
    expect(hasCurrentAssignment(empty, view)).toBe(true);
    const changed = buildCookView({
      ...recipe,
      components: [recipe.components![0], { ...recipe.components![1], instructions: ["Tomate pürieren."] }],
    });
    expect(hasCurrentAssignment(empty, changed)).toBe(false);
    const otherIngredient = buildCookView({
      ...recipe,
      components: [recipe.components![0], { ...recipe.components![1], ingredients: [{ name: "Paprika" }] }],
    });
    expect(hasCurrentAssignment(empty, otherIngredient)).toBe(false);
    // Alte Werte (null im Reiter) gelten weiter als nicht berechnet.
    expect(hasCurrentAssignment({ version: 1, tabs: [{ hash: "x", steps: [[0]] }, null] }, view)).toBe(false);
  });

  it("erkennt eine veraltete Zuordnung nach einer Änderung an einer Komponente", () => {
    const both = buildStoredStepIngredients(tabs, [[[0]], [[0]]]);
    const changed = buildCookView({
      ...recipe,
      components: [recipe.components![0], { ...recipe.components![1], instructions: ["Tomate pürieren."] }],
    });
    expect(hasCurrentAssignment(both, changed)).toBe(false);
  });

  it("gilt ein Rezept mit Schritten, aber ohne Zutaten, als nichts zuzuordnen und damit erledigt", () => {
    const view = buildCookView({ instructions: ["Rühren."], components: null, ingredients: [] });
    expect(nothingToAssign(view)).toBe(true);
    expect(hasCurrentAssignment(null, view)).toBe(true);
    expect(nothingToAssign(buildCookView(recipe))).toBe(false);
  });

  it("gilt ein Rezept ohne Schritte als erledigt", () => {
    expect(hasCurrentAssignment(null, buildCookView({ instructions: [], components: null, ingredients: [] }))).toBe(true);
  });
});

describe("Durchreichen: gespeicherte Zuordnung stellt die Fehltreffer des Namensvergleichs richtig", () => {
  const stored = buildStoredStepIngredients([assignTab], [[[0], [1], []]]);
  const steps = storedStepsForTab(stored, 0, tab)!;
  const ings = tab.ingredients;

  it("Salz trifft Salzkartoffeln nur beim Namensvergleich", () => {
    expect(matchIngredientsByName(tab.steps[2], ings)).toEqual([2]);
    expect(neededIngredients(tab.steps[2], ings, steps[2])).toEqual([]);
  });

  it("\"Salz, Pfeffer\" wird in \"Salz und Pfeffer würzen\" gefunden", () => {
    expect(neededIngredients(tab.steps[1], ings, steps[1])).toEqual([1]);
  });

  it("\"Kürbis\" findet den Hokkaido", () => {
    expect(matchIngredientsByName(tab.steps[0], ings)).toEqual([]);
    expect(neededIngredients(tab.steps[0], ings, steps[0])).toEqual([0]);
  });

  it("\"Ei\" trifft \"Eintopf\" nicht mehr", () => {
    const t = { name: "", steps: ["Den Eintopf umrühren."], ingredients: [{ name: "Ei", amount: "", unit: "" }] };
    const s = storedStepsForTab(buildStoredStepIngredients([assignTabOf(t)], [[[]]]), 0, t)!;
    expect(neededIngredients(t.steps[0], t.ingredients, s[0])).toEqual([]);
  });

  it("fällt bei einem Schritt ohne Zuordnung (null) auf den Namensvergleich zurück", () => {
    const partial = storedStepsForTab(buildStoredStepIngredients([assignTab], [[[0], null, null]]), 0, tab)!;
    expect(neededIngredients(tab.steps[1], ings, partial[1])).toEqual(matchIngredientsByName(tab.steps[1], ings));
  });
});
