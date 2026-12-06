import { describe, it, expect } from "vitest";
import de from "../../messages/de.json";
import en from "../../messages/en.json";

function keyPaths(obj: unknown, prefix = ""): string[] {
  if (obj === null || typeof obj !== "object") return [prefix];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => keyPaths(v, prefix ? `${prefix}.${k}` : k));
}

describe("messages", () => {
  it("de.json und en.json haben dieselben Schlüssel", () => {
    expect(keyPaths(en).sort()).toEqual(keyPaths(de).sort());
  });
});
