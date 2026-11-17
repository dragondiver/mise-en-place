import { describe, it, expect } from "vitest";
import { berlinDateString, dayChangedSince, sortByMealType } from "@/lib/kd-today";

describe("berlinDateString", () => {
  it("nimmt den Berliner Tag, wenn UTC noch beim Vortag ist (Winter)", () => {
    expect(berlinDateString(new Date("2026-11-16T23:30:00Z"))).toBe("2026-11-17");
    expect(berlinDateString(new Date("2026-11-16T22:59:59Z"))).toBe("2026-11-16");
  });
  it("nimmt den Berliner Tag in der Sommerzeit (UTC+2)", () => {
    expect(berlinDateString(new Date("2026-07-16T22:00:00Z"))).toBe("2026-07-17");
    expect(berlinDateString(new Date("2026-07-16T21:59:59Z"))).toBe("2026-07-16");
  });
  it("stimmt um Mitternacht UTC", () => {
    expect(berlinDateString(new Date("2026-11-17T00:00:00Z"))).toBe("2026-11-17");
    expect(berlinDateString(new Date("2026-07-17T00:00:00Z"))).toBe("2026-07-17");
  });
  it("stimmt am Jahreswechsel", () => {
    expect(berlinDateString(new Date("2026-12-31T23:00:00Z"))).toBe("2027-01-01");
  });
});

describe("sortByMealType", () => {
  it("ordnet nach Tagesreihenfolge", () => {
    const sorted = sortByMealType([{ mealType: "dinner" as const }, { mealType: "lunch" as const }, { mealType: "snack" as const }, { mealType: "breakfast" as const }]);
    expect(sorted.map((e) => e.mealType)).toEqual(["breakfast", "lunch", "dinner", "snack"]);
  });
});

describe("dayChangedSince", () => {
  it("meldet den Wechsel um Mitternacht Berliner Zeit, nicht um Mitternacht UTC", () => {
    expect(dayChangedSince("2026-11-17", new Date("2026-11-17T22:59:00Z"))).toBe(false);
    expect(dayChangedSince("2026-11-17", new Date("2026-11-17T23:00:00Z"))).toBe(true);
  });
  it("meldet nichts, solange noch nichts geladen wurde", () => {
    expect(dayChangedSince(null, new Date("2030-01-01T00:00:00Z"))).toBe(false);
  });
});
