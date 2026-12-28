import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

// The page's effect depends on the translator, so the mock has to return a stable one.
const t = Object.assign((key: string) => key, { has: () => false });
vi.mock("next-intl", () => ({ useLocale: () => "de", useTranslations: () => t }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "r1" }),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next/image", () => ({ default: () => null }));

import EditRecipePage from "@/app/[locale]/recipes/[id]/edit/page";

const stored = {
  title: "Suppe",
  description: null,
  servings: 2,
  prepTime: null,
  cookTime: null,
  sourceUrl: null,
  instructions: ["Kochen"],
  tags: [],
  ingredients: [{ ingredient: { name: "Salz", category: "Sonstiges" }, amount: "1", unit: "prise" }],
};

async function open(recipe: Record<string, unknown>) {
  const fetchMock = vi.fn((url: string, init?: RequestInit) =>
    Promise.resolve(
      new Response(url === "/api/tags" ? "[]" : JSON.stringify(init?.method === "PUT" ? { id: "r1" } : recipe))
    )
  );
  vi.stubGlobal("fetch", fetchMock);
  const { container } = render(<EditRecipePage />);
  await waitFor(() => expect(container.querySelector("form")).not.toBeNull());

  return {
    times: () => screen.getAllByPlaceholderText<HTMLInputElement>("minutes"),
    source: () => screen.getByPlaceholderText<HTMLInputElement>("sourceUrlPlaceholder"),
    async save() {
      fireEvent.submit(container.querySelector("form")!);
      await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true));
      const [, init] = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT")!;
      return JSON.parse(String(init!.body));
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("edit recipe page: stored values in the form (#421)", () => {
  it("shows the stored source and sends it back unchanged", async () => {
    const page = await open({ ...stored, sourceUrl: "Omas Kochbuch, S. 12" });
    expect(page.source().value).toBe("Omas Kochbuch, S. 12");
    expect(await page.save()).toMatchObject({ sourceUrl: "Omas Kochbuch, S. 12" });
  });

  it("sends null for an emptied source", async () => {
    const page = await open({ ...stored, sourceUrl: "https://example.com/suppe" });
    fireEvent.change(page.source(), { target: { value: "" } });
    expect(await page.save()).toMatchObject({ sourceUrl: null });
  });

  it("shows a stored time of 0 as 0", async () => {
    const page = await open({ ...stored, prepTime: 0, cookTime: 0 });
    expect(page.times().map((i) => i.value)).toEqual(["0", "0"]);
    expect(await page.save()).toMatchObject({ prepTime: 0, cookTime: 0 });
  });

  it("keeps stored null times empty and null", async () => {
    const page = await open(stored);
    expect(page.times().map((i) => i.value)).toEqual(["", ""]);
    expect(await page.save()).toMatchObject({ prepTime: null, cookTime: null });
  });
});
