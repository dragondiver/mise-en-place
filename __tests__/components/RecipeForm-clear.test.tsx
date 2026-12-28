import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("next-intl", () => ({
  useLocale: () => "de",
  useTranslations: () => Object.assign((key: string) => key, { has: () => false }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));

import { RecipeForm } from "@/components/RecipeForm";

const filled = { title: "Suppe", description: "Heiß servieren.", prepTime: 10, cookTime: 25 };

async function save(props: Parameters<typeof RecipeForm>[0], edit: () => void = () => {}) {
  const fetchMock = vi.fn((url: string, _init?: RequestInit) =>
    Promise.resolve(new Response(url === "/api/tags" ? "[]" : JSON.stringify({ id: "r1" })))
  );
  vi.stubGlobal("fetch", fetchMock);
  const { container } = render(<RecipeForm {...props} />);
  edit();
  fireEvent.submit(container.querySelector("form")!);
  await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url !== "/api/tags")).toBe(true));
  const [, init] = fetchMock.mock.calls.find(([url]) => url !== "/api/tags")!;
  return JSON.parse(String(init!.body));
}

/** The two time inputs share the placeholder: preparation first, then cooking. */
const times = () => screen.getAllByPlaceholderText("minutes");
const description = () => screen.getByDisplayValue("Heiß servieren.");
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

function emptyAll() {
  type(description(), "");
  type(times()[0], "");
  type(times()[1], "");
}

afterEach(() => vi.unstubAllGlobals());

describe("RecipeForm: clearing optional fields (#403)", () => {
  it("sends null for emptied fields when editing", async () => {
    const body = await save({ recipeId: "r1", initial: filled }, emptyAll);
    expect(body).toMatchObject({ description: null, prepTime: null, cookTime: null });
  });

  it("keeps a time of 0 as 0, stored or typed", async () => {
    const body = await save({ recipeId: "r1", initial: { ...filled, prepTime: 0 } }, () => type(times()[1], "0"));
    expect(body).toMatchObject({ prepTime: 0, cookTime: 0 });
  });

  it("creating: a time of 0 from an import leaves the field empty, as before", async () => {
    const body = await save({ initial: { ...filled, prepTime: 0 } }, () =>
      expect((times()[0] as HTMLInputElement).value).toBe("")
    );
    expect(body).not.toHaveProperty("prepTime");
  });

  it("creates as before: empty times are left out, the description stays a string", async () => {
    const body = await save({ initial: filled }, emptyAll);
    expect(body.description).toBe("");
    expect(body).not.toHaveProperty("prepTime");
    expect(body).not.toHaveProperty("cookTime");
  });
});
