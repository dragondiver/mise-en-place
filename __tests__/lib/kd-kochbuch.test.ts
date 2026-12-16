import { describe, it, expect } from "vitest";
import { parseKochbuchAuswahl } from "@/lib/kd-kochbuch";

describe("parseKochbuchAuswahl", () => {
  it("ohne Angaben: kein Filter, keine Küche", () => {
    expect(parseKochbuchAuswahl(null, null)).toEqual({ filters: [], cuisine: null });
    expect(parseKochbuchAuswahl("", " ")).toEqual({ filters: [], cuisine: null });
  });

  it("liest Filter und Küche, jeder Filter einmal", () => {
    expect(parseKochbuchAuswahl("vegetarian, inSeason,vegetarian", "indisch")).toEqual({
      filters: ["vegetarian", "inSeason"],
      cuisine: "indisch",
    });
  });

  it("unbekannte Filter und Küchen sind null, auch die anderen Kochbuch-Filter", () => {
    expect(parseKochbuchAuswahl("quick", null)).toBeNull();
    expect(parseKochbuchAuswahl("vegan,x", null)).toBeNull();
    expect(parseKochbuchAuswahl(null, "Italienisch")).toBeNull();
  });
});
