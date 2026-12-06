import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import de from "../../messages/de.json";

function lookup(ns: string, key: string): unknown {
  return `${ns}.${key}`.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), de);
}

vi.mock("next-intl", () => ({
  useTranslations: (ns: string) => {
    const t = ((key: string) => String(lookup(ns, key) ?? `${ns}.${key}`)) as ((key: string) => string) & { has: (key: string) => boolean };
    t.has = (key: string) => typeof lookup(ns, key) === "string";
    return t;
  },
}));
vi.mock("next/image", () => ({ default: () => null }));

import { ImageUpload } from "@/components/ImageUpload";

function pickFile(init: Response) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(init));
  const { container } = render(<ImageUpload onChange={vi.fn()} />);
  const input = container.querySelector("input[type=file]")!;
  fireEvent.change(input, { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
}

afterEach(() => vi.unstubAllGlobals());

describe("ImageUpload: Fehler der Upload-Route", () => {
  it("zeigt den übersetzten Text zum Code der Route", async () => {
    pickFile(new Response(JSON.stringify({ error: "invalid_file_size" }), { status: 400 }));
    expect(await screen.findByText(de.apiErrors.invalid_file_size)).toBeTruthy();
  });

  it("Antwort ohne JSON oder mit Klartext: bisheriger Fallback", async () => {
    pickFile(new Response("", { status: 502 }));
    expect(await screen.findByText(de.recipe.uploadFailed)).toBeTruthy();
  });
});
