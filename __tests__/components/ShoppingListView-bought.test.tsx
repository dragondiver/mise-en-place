import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import de from "../../messages/de.json";

vi.mock("next-intl", () => {
  const make = (ns: string) => {
    const find = (key: string) =>
      `${ns}.${key}`.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], de);
    return Object.assign((key: string) => String(find(key) ?? key), { has: (key: string) => typeof find(key) === "string" });
  };
  // One function per namespace, as in next-intl: a new one on every render would reload the list each time.
  const made = new Map<string, ReturnType<typeof make>>();
  return {
    useLocale: () => "de",
    useTranslations: (ns: string) => made.get(ns) ?? made.set(ns, make(ns)).get(ns)!,
  };
});

import { ShoppingListView } from "@/components/ShoppingListView";

function setup({ patchStatus = 200 } = {}) {
  const item = (id: string, name: string, checked: boolean) => ({
    id, amount: "1", unit: "stueck", checked, isDynamic: true,
    ingredient: { id: `i-${id}`, name, category: "Sonstiges" },
  });
  const list = {
    id: "L1", name: "Liste", startDate: "2026-12-21", endDate: "2026-12-27",
    items: [item("a", "Apfel", false), item("b", "Birne", false), item("c", "Chili", true)],
  };
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (init?.method === "PATCH") return json({}, patchStatus);
    return json(input === "/api/shopping" ? [list] : {});
  }));
  render(<ShoppingListView />);
  return screen.findByText("Apfel");
}
const box = (name: string) => screen.queryByRole("checkbox", { name: new RegExp(name) }) as HTMLInputElement | null;

afterEach(() => vi.unstubAllGlobals());

describe("bought items on the shopping list", () => {
  it("are hidden at first, and one tap shows and hides them", async () => {
    await setup();
    expect(box("Chili")).toBeNull();

    const toggle = screen.getByRole("button", { name: /Eingekauftes einblenden/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(box("Chili")?.checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Eingekauftes ausblenden/ }));
    expect(box("Chili")).toBeNull();
  });

  it("a ticked item stays a moment, then leaves", async () => {
    await setup();
    fireEvent.click(box("Apfel")!);
    expect(box("Apfel")?.checked).toBe(true);
    await waitFor(() => expect(box("Apfel")).toBeNull(), { timeout: 2000 });
    expect(box("Birne")).not.toBeNull();
  });

  it("a wrong tap can be taken back right away", async () => {
    await setup();
    fireEvent.click(box("Apfel")!);
    fireEvent.click(box("Apfel")!);
    await new Promise((r) => setTimeout(r, 800));
    expect(box("Apfel")?.checked).toBe(false);
  });

  it("stays on the list when saving fails", async () => {
    await setup({ patchStatus: 500 });
    fireEvent.click(box("Apfel")!);
    await screen.findByRole("alert");
    await new Promise((r) => setTimeout(r, 800));
    expect(box("Apfel")?.checked).toBe(false);
  });
});
