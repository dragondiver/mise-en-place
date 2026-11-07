import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

// #180: MODELS in src/lib/ai.ts und MODELLE.md duerfen nicht auseinanderlaufen.
// Geprueft wird nur die Code-Spalte, nicht die Geraetewerte aus 1Password.
const root = path.resolve(__dirname, "../..");

function parseModels(source: string): Record<string, string> {
  const block = source.match(/const MODELS = \{([\s\S]*?)\} as const;/);
  if (!block) throw new Error("MODELS-Block in src/lib/ai.ts nicht gefunden");
  const out: Record<string, string> = {};
  for (const m of block[1].matchAll(/^\s*(\w+):\s*"([^"]+)"/gm)) out[m[1]] = m[2];
  return out;
}

function parseTable(md: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of md.split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    // | Stelle | Zweck | Anbieter | Code | Gerät | Denken |
    const key = cells[1]?.match(/^`(\w+)`$/);
    const code = cells[4]?.match(/^`([^`]+)`$/);
    if (key && code) out[key[1]] = code[1];
  }
  return out;
}

describe("MODELLE.md gegen MODELS (#180)", () => {
  const models = parseModels(fs.readFileSync(path.join(root, "src/lib/ai.ts"), "utf8"));
  const table = parseTable(fs.readFileSync(path.join(root, "MODELLE.md"), "utf8"));

  it("liest beide Seiten nicht leer", () => {
    expect(Object.keys(models).length).toBeGreaterThan(0);
    expect(Object.keys(table).length).toBeGreaterThan(0);
  });

  it("jede Stelle aus MODELS steht mit gleichem Modell in MODELLE.md", () => {
    for (const [stelle, modell] of Object.entries(models)) {
      expect(table[stelle], `MODELLE.md: ${stelle} fehlt oder weicht ab`).toBe(modell);
    }
  });

  it("jede Stelle in MODELLE.md gibt es im Code", () => {
    for (const [stelle, modell] of Object.entries(table)) {
      expect(models[stelle], `Code: ${stelle} (${modell}) fehlt`).toBe(modell);
    }
  });
});
