import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import de from "../../messages/de.json";
import en from "../../messages/en.json";

let messages: Record<string, unknown> = de;
let locale = "de";

function lookup(ns: string, key: string): unknown {
  return `${ns}.${key}`.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), messages);
}

vi.mock("next-intl", () => ({
  useLocale: () => locale,
  useTranslations: (ns: string) => {
    const t = ((key: string) => String(lookup(ns, key) ?? `${ns}.${key}`)) as ((key: string) => string) & { has: (key: string) => boolean };
    t.has = (key: string) => typeof lookup(ns, key) === "string";
    return t;
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));

import { RecipeForm } from "@/components/RecipeForm";

function respond(status: number, body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      Promise.resolve(
        url === "/api/tags"
          ? new Response("[]", { status: 200 })
          : new Response(body === undefined ? "" : JSON.stringify(body), { status })
      )
    )
  );
}

async function submit() {
  const { container } = render(<RecipeForm recipeId="r1" initial={{ title: "Suppe" }} />);
  fireEvent.submit(container.querySelector("form")!);
}

beforeEach(() => {
  messages = de;
  locale = "de";
});
afterEach(() => vi.unstubAllGlobals());

describe("RecipeForm: Fehler der API", () => {
  it("zeigt den übersetzten Text zu invalid_input, nicht das JSON", async () => {
    respond(400, { error: "invalid_input", fieldErrors: { title: ["Required"] } });
    await submit();
    expect(await screen.findByText(de.apiErrors.invalid_input)).toBeTruthy();
    expect(document.body.textContent).not.toContain("fieldErrors");
  });

  it("übersetzt auch ins Englische", async () => {
    messages = en;
    locale = "en";
    respond(400, { error: "invalid_input" });
    await submit();
    expect(await screen.findByText(en.apiErrors.invalid_input)).toBeTruthy();
  });

  it("unbekannter Code oder Klartext: bisheriger Fallback", async () => {
    respond(500, { error: "Something odd" });
    await submit();
    expect(await screen.findByText(de.recipe.saveFailed)).toBeTruthy();
    expect(document.body.textContent).not.toContain("Something odd");
  });

  it("Antwort ohne JSON wirft nicht, es bleibt der Fallback", async () => {
    respond(502, undefined);
    await submit();
    await waitFor(() => expect(screen.getByText(de.recipe.saveFailed)).toBeTruthy());
  });

  it.each([
    ["Netzfehler", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["200 ohne JSON", () => Promise.resolve(new Response("<h1>Login</h1>", { status: 200 }))],
  ])("%s: Meldung, Knopf frei, Eingabe steht noch da (#410)", async (_name, answer) => {
    vi.stubGlobal("fetch", vi.fn((url: string) => (url === "/api/tags" ? Promise.resolve(new Response("[]")) : answer())));
    await submit();
    expect(await screen.findByText(de.recipe.saveFailed)).toBeTruthy();
    expect((screen.getByRole("button", { name: de.recipe.save }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByDisplayValue("Suppe")).toBeTruthy();
  });
});
