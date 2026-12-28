import { describe, it, expect } from "vitest";
import { formatAmount } from "@/lib/format-amount";
import { isHttpUrl } from "@/lib/is-http-url";

describe("formatAmount", () => {
  it("höchstens zwei Nachkommastellen, keine Nullen, nach Sprache", () => {
    expect(formatAmount(0.25, "de")).toBe("0,25");
    expect(formatAmount(0.25, "en")).toBe("0.25");
    expect(formatAmount(2, "de")).toBe("2");
    expect(formatAmount(1.5, "de")).toBe("1,5");
    expect(formatAmount(1 / 3, "en")).toBe("0.33");
  });
});

describe("isHttpUrl", () => {
  it("nur http und https", () => {
    expect(isHttpUrl("https://example.com/r")).toBe(true);
    expect(isHttpUrl("HTTP://example.com")).toBe(true);
    for (const v of ["Ottolenghi Simple S. 42", "javascript:alert(1)", "data:text/html,x", "example.com", "Buch: Seite 3"]) {
      expect(isHttpUrl(v)).toBe(false);
    }
  });
});
