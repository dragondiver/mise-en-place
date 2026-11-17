import { describe, it, expect } from "vitest";
import { STEP_MIN_SIZE, paginate, sizeCandidates, startSize } from "@/lib/kd-step-text";

describe("startSize", () => {
  it("behält die drei Stufen", () => {
    expect(startSize("x".repeat(100))).toBe(46);
    expect(startSize("x".repeat(170))).toBe(46);
    expect(startSize("x".repeat(171))).toBe(38);
    expect(startSize("x".repeat(260))).toBe(38);
    expect(startSize("x".repeat(261))).toBe(32);
    expect(startSize("x".repeat(439))).toBe(32);
  });
});

describe("sizeCandidates", () => {
  it("geht von der Startgröße in 2-px-Schritten bis 24", () => {
    const c = sizeCandidates("x".repeat(439));
    expect(c[0]).toBe(32);
    expect(c.at(-1)).toBe(STEP_MIN_SIZE);
    expect(c).toEqual([32, 30, 28, 26, 24]);
    expect(sizeCandidates("kurz")[0]).toBe(46);
    expect(sizeCandidates("kurz")).toContain(24);
  });
});

describe("paginate", () => {
  const cap = (n: number) => (page: string) => page.length <= n;

  it("passt alles: eine Seite, unverändert", () => {
    expect(paginate("eins zwei drei", cap(100))).toEqual(["eins zwei drei"]);
  });

  it("teilt an Wortgrenzen, Seiten enden mit … und beginnen (außer der ersten) mit …", () => {
    const pages = paginate("aaa bbb ccc ddd eee fff", cap(12));
    expect(pages.length).toBeGreaterThan(1);
    pages.forEach((p, i) => {
      expect(p.length).toBeLessThanOrEqual(12);
      if (i < pages.length - 1) expect(p.endsWith(" …")).toBe(true);
      if (i > 0) expect(p.startsWith("… ")).toBe(true);
    });
    expect(pages[0].startsWith("…")).toBe(false);
    expect(pages.at(-1)!.endsWith("…")).toBe(false);
  });

  it("verliert kein Wort und wiederholt keins", () => {
    const text = "Gut umrühren, das Fleisch darauflegen und in den Reis drücken. Reichlich Pfeffer würzen.";
    const pages = paginate(text, cap(30));
    const words = pages.flatMap((p) => p.split(" ").filter((w) => w !== "…"));
    expect(words).toEqual(text.split(" "));
  });

  it("schneidet nie mitten im Wort", () => {
    const pages = paginate("Wort Wörterbuch Wortwahl Wortschatz", cap(16));
    for (const p of pages) {
      for (const w of p.split(" ")) expect(["Wort", "Wörterbuch", "Wortwahl", "Wortschatz", "…"]).toContain(w);
    }
  });

  it("ein Wort, das allein nicht passt, bekommt trotzdem eine Seite (keine Endlosschleife)", () => {
    const pages = paginate("Donaudampfschifffahrtsgesellschaft und mehr", cap(5));
    expect(pages.length).toBeGreaterThan(0);
    expect(pages.flatMap((p) => p.split(" ").filter((w) => w !== "…")).join(" ")).toBe("Donaudampfschifffahrtsgesellschaft und mehr");
  });

  it("die letzte Seite endet nie mit …, auch wenn das letzte Wort allein nicht passt", () => {
    for (const text of ["kurz Donaudampfschifffahrtsgesellschaft", "Donaudampfschifffahrtsgesellschaft", "a b c d e f g h Donaudampfschifffahrtsgesellschaft"]) {
      const pages = paginate(text, cap(8));
      expect(pages.at(-1)!.endsWith("…")).toBe(false);
      pages.slice(0, -1).forEach((p) => expect(p.endsWith(" …")).toBe(true));
    }
  });

  it("leerer Text: eine Seite", () => {
    expect(paginate("   ", cap(5))).toEqual(["   "]);
  });
});
