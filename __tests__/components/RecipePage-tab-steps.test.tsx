import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

// The page's effect depends on the translator, so the mock has to return a stable one.
const t = Object.assign((key: string) => key, { has: () => false });
vi.mock("next-intl", () => ({ useLocale: () => "de", useTranslations: () => t }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "r1" }),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next/image", () => ({ default: () => null }));

import RecipeDetailPage from "@/app/[locale]/recipes/[id]/page";

// "Servieren." stands in no component, so only the flat list can show it.
const stored = {
  id: "r1",
  title: "Menü",
  description: null,
  imageUrl: null,
  servings: 2,
  prepTime: null,
  cookTime: null,
  sourceUrl: null,
  instructions: ["Braten anbraten.", "Servieren."],
  components: [
    { name: "Braten", ingredients: [{ name: "Rind", amount: 1, unit: "kg" }], instructions: ["Braten anbraten."] },
    { name: "Beilage", ingredients: [{ name: "Reis", amount: 1, unit: "g" }], instructions: ["", " "] },
  ],
  tags: [],
  ingredients: [
    { id: "i1", amount: "1", unit: "kg", ingredient: { name: "Rind" } },
    { id: "i2", amount: "1", unit: "g", ingredient: { name: "Reis" } },
  ],
  favorites: [],
  seasonMonths: [],
  notes: [],
};

async function open(recipe: Record<string, unknown> = stored) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => Promise.resolve(new Response(url.endsWith("/similar") ? "[]" : JSON.stringify(recipe))))
  );
  render(<RecipeDetailPage />);
  await screen.findByRole("heading", { level: 1 });
}

const openTab = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const steps = () =>
  screen
    .queryAllByRole("list")
    .filter((list) => list.tagName === "OL")
    .map((list) => [...list.querySelectorAll("p")].map((p) => p.textContent));

afterEach(() => vi.unstubAllGlobals());

describe("recipe page: flat step list under component tabs (#426)", () => {
  it("shows only the component's steps in a tab that has its own", async () => {
    await open();
    openTab("Braten");
    expect(steps()).toEqual([["Braten anbraten."]]);
    expect(screen.getAllByRole("heading", { name: "instructions" })).toHaveLength(1);
  });

  it("opens on the 'all' tab with the flat list, also after visiting a component", async () => {
    await open();
    expect(steps()).toEqual([["Braten anbraten.", "Servieren."]]);
    openTab("Braten");
    openTab("componentAll");
    expect(steps()).toEqual([["Braten anbraten.", "Servieren."]]);
  });

  it("keeps the flat list in a tab without steps of its own", async () => {
    await open();
    openTab("Beilage");
    expect(steps()).toEqual([["Braten anbraten.", "Servieren."]]);
  });

  it("keeps the flat list for a recipe without tabs", async () => {
    await open({ ...stored, components: null });
    expect(screen.queryByRole("button", { name: "componentAll" })).toBeNull();
    expect(steps()).toEqual([["Braten anbraten.", "Servieren."]]);
  });
});
