import { describe, it, expect } from "vitest";
import { createRecipeSchema } from "@/lib/validators";

const base = { title: "T", instructions: ["x"], ingredients: [{ name: "Tomate", unit: "g" }] };

describe("Leerraum an Zutatennamen und Tags (#401)", () => {
  it("trimmt Namen (auch in Komponenten) und Tags", () => {
    const r = createRecipeSchema.parse({
      ...base,
      tags: [" Suppe "],
      ingredients: [{ name: " Tomate ", unit: "g" }],
      components: [{ name: "K", ingredients: [{ name: "Tomate " }], instructions: [] }],
    });
    expect(r.ingredients[0].name).toBe("Tomate");
    expect(r.components![0].ingredients[0].name).toBe("Tomate");
    expect(r.tags).toEqual(["Suppe"]);
  });

  it("lehnt nach dem Trimmen leere Namen und Tags ab, wie heute schon \"\"", () => {
    expect(createRecipeSchema.safeParse({ ...base, tags: [" "] }).success).toBe(false);
    expect(createRecipeSchema.safeParse({ ...base, ingredients: [{ name: "  ", unit: "g" }] }).success).toBe(false);
  });
});
