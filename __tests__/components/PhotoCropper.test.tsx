import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import en from "../../messages/en.json";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => (en.cropper as Record<string, string>)[key] }));

import { PhotoCropper } from "@/components/PhotoCropper";

describe("PhotoCropper", () => {
  it("nimmt den Knopftext aus den Übersetzungen", () => {
    // Das Bild wird nie fertig: Die Knöpfe stehen schon vorher da.
    vi.stubGlobal("createImageBitmap", () => new Promise(() => {}));
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    render(<PhotoCropper file={new File([], "a.jpg")} onConfirm={() => {}} onSkip={() => {}} />);
    expect(screen.getByRole("button", { name: "Use photo" })).toBeDefined();
  });
});
