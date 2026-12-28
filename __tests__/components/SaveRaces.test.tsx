import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import de from "../../messages/de.json";

function lookup(ns: string, key: string): unknown {
  return `${ns}.${key}`.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), de);
}

vi.mock("next-intl", () => ({
  useTranslations: (ns: string) => {
    const t = (key: string) => String(lookup(ns, key) ?? `${ns}.${key}`);
    t.has = (key: string) => typeof lookup(ns, key) === "string";
    return t;
  },
}));
vi.mock("@/lib/use-category-label", () => ({ useCategoryLabel: () => (c: string) => c }));

import { CategorySortOrder } from "@/components/CategorySortOrder";
import { ShoppingStandards } from "@/components/ShoppingStandards";

/** Every PUT waits until the test answers it; GET gets an empty list. */
function holdWrites() {
  const answers: Array<(status: number) => Promise<void>> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((_url: string, init?: RequestInit) => {
      if (!init) return Promise.resolve(new Response("[]"));
      return new Promise<Response>((resolve) => {
        answers.push((status) => act(async () => resolve(new Response("{}", { status }))));
      });
    })
  );
  return answers;
}

afterEach(() => vi.unstubAllGlobals());

const shown = () => screen.getAllByRole("listitem").map((li) => li.textContent);

describe("CategorySortOrder: zwei Speichervorgänge (#410)", () => {
  it("eine späte Ablehnung des ersten nimmt den zweiten nicht zurück", async () => {
    const answers = holdWrites();
    render(<CategorySortOrder initialOrder={["a", "b", "c"]} />);
    const down = () => fireEvent.click(screen.getAllByRole("button", { name: de.settings.categoryMoveDown })[0]);
    await act(async () => down());
    await act(async () => down());
    const after = shown();
    await answers.at(-1)!(200);
    await answers[0](500);
    expect(shown()).toEqual(after);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("ShoppingStandards: Feld während des Speicherns (#410)", () => {
  const edit = (name: string, value: string) => {
    fireEvent.click(screen.getByRole("button", { name }));
    fireEvent.change(screen.getByDisplayValue(name), { target: { value } });
  };

  it("Enter und Verlassen speichern nur einmal", async () => {
    const answers = holdWrites();
    render(<ShoppingStandards initialStandards={["Brot"]} />);
    edit("Brot", "Brötchen");
    const field = screen.getByDisplayValue("Brötchen");
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.blur(field);
    expect(answers).toHaveLength(1);
  });

  it("der Wechsel zu Abbrechen speichert nicht", () => {
    const answers = holdWrites();
    render(<ShoppingStandards initialStandards={["Brot"]} />);
    edit("Brot", "Brötchen");
    const cancel = screen.getByRole("button", { name: de.common.cancel });
    fireEvent.blur(screen.getByDisplayValue("Brötchen"), { relatedTarget: cancel });
    expect(answers).toHaveLength(0);
    fireEvent.click(cancel);
    expect(screen.getByRole("button", { name: "Brot" })).toBeTruthy();
    expect(answers).toHaveLength(0);
  });

  it("ein später Erfolg schließt kein inzwischen geöffnetes Feld", async () => {
    const answers = holdWrites();
    render(<ShoppingStandards initialStandards={["Brot", "Milch"]} />);
    edit("Brot", "Zopf");
    fireEvent.keyDown(screen.getByDisplayValue("Zopf"), { key: "Enter" });
    edit("Milch", "Hafermilch");
    await answers[0](200);
    expect(screen.getByDisplayValue("Hafermilch")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Zopf" })).toBeTruthy();
  });
});
