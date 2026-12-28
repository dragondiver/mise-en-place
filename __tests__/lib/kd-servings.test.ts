import { describe, it, expect } from "vitest";
import { initialServings, maxServings, formatQuantity, parseServingsParam, scaleAmount } from "@/lib/kd-servings";

describe("scaleAmount", () => {
  it("rechnet Menge × Portionen / Rezeptportionen", () => {
    expect(scaleAmount(300, "g", 4, 2)).toBe(150);
    expect(scaleAmount(300, "g", 4, 6)).toBe(450);
    expect(scaleAmount(1, "el", 4, 3)).toBe(0.75);
  });

  it("lässt gleiche Portionen unverändert", () => {
    expect(scaleAmount(2.5, "l", 4, 4)).toBe(2.5);
  });

  it("lässt Prise unverändert", () => {
    expect(scaleAmount(1, "prise", 4, 12)).toBe(1);
    expect(scaleAmount(1, "Prise", 4, 1)).toBe(1);
  });

  it("gibt für fehlende Mengen null zurück (keine Zahl, nichts anzuzeigen)", () => {
    expect(scaleAmount(undefined, "g", 4, 2)).toBeNull();
    expect(scaleAmount(null, "", 4, 2)).toBeNull();
    expect(scaleAmount(Number.NaN, "g", 4, 2)).toBeNull();
  });

  it("lässt die Menge unverändert, wenn der Faktor unbrauchbar ist", () => {
    expect(scaleAmount(300, "g", 0, 2)).toBe(300);
    expect(scaleAmount(300, "g", 4, 0)).toBe(300);
    expect(scaleAmount(300, "g", Number.NaN, 2)).toBe(300);
  });
});

describe("formatQuantity", () => {
  it("formatiert mit Locale und höchstens zwei Nachkommastellen", () => {
    expect(formatQuantity(1.5, "de")).toBe("1,5");
    expect(formatQuantity(1.5, "en")).toBe("1.5");
    expect(formatQuantity(0.1 * 3, "de")).toBe("0,3");
    expect(formatQuantity(450, "de")).toBe("450");
    expect(formatQuantity(1500, "de")).toBe("1500");
    expect(formatQuantity(1500, "en")).toBe("1500");
  });
  it("gibt für keine Zahl einen leeren Text zurück", () => {
    expect(formatQuantity(null, "de")).toBe("");
    expect(formatQuantity(undefined, "de")).toBe("");
  });
});

describe("initialServings / maxServings / parseServingsParam", () => {
  it("Startwert: mindestens 1, nach oben offen; Plus-Grenze ab 12", () => {
    expect(initialServings(0)).toBe(1);
    expect(initialServings(-3)).toBe(1);
    expect(initialServings(16)).toBe(16);
    expect(initialServings(20)).toBe(20);
    expect(initialServings(3.4)).toBe(3);
    expect(initialServings(undefined)).toBeNull();
    expect(initialServings(null)).toBeNull();
    expect(initialServings(NaN)).toBeNull();
    expect(initialServings(Infinity)).toBeNull();
    expect(maxServings(4)).toBe(12);
    expect(maxServings(12)).toBe(12);
    expect(maxServings(16)).toBe(16);
  });
  it("liest nur ganze positive Zahlen", () => {
    expect(parseServingsParam("4")).toBe(4);
    expect(parseServingsParam(["2", "5"])).toBe(2);
    expect(parseServingsParam("0")).toBeNull();
    expect(parseServingsParam("-1")).toBeNull();
    expect(parseServingsParam("2.5")).toBeNull();
    expect(parseServingsParam("abc")).toBeNull();
    expect(parseServingsParam(undefined)).toBeNull();
    expect(parseServingsParam("500")).toBeNull();
  });
});
