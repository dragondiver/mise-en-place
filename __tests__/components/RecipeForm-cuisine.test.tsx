/**
 * Küche im Bearbeiten-Formular (#157): Die Auswahl erscheint nur beim
 * Bearbeiten, und die Küche geht nur mit, wenn man sie geändert hat. Ein
 * unverändertes KI-Urteil darf beim Speichern nicht zur Handwahl werden.
 */
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import de from "../../messages/de.json";

function lookup(ns: string, key: string): unknown {
  return `${ns}.${key}`.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), de);
}
vi.mock("next-intl", () => ({
  useLocale: () => "de",
  useTranslations: (ns: string) => {
    const t = ((key: string) => String(lookup(ns, key) ?? `${ns}.${key}`)) as ((key: string) => string) & { has: (key: string) => boolean };
    t.has = (key: string) => typeof lookup(ns, key) === "string";
    return t;
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));

import { RecipeForm } from "@/components/RecipeForm";

function stubFetch() {
  const fn = vi.fn((url: string, _init?: RequestInit) =>
    Promise.resolve(url === "/api/tags" ? new Response("[]") : new Response(JSON.stringify({ id: "r1" }), { status: 200 }))
  );
  vi.stubGlobal("fetch", fn);
  return fn;
}
function sentBody(fn: ReturnType<typeof stubFetch>) {
  const call = fn.mock.calls.find(([url]) => url !== "/api/tags")!;
  return JSON.parse((call[1] as RequestInit).body as string) as Record<string, unknown>;
}

afterEach(() => vi.unstubAllGlobals());

describe("RecipeForm: Küche", () => {
  it("beim Bearbeiten: Auswahl mit keine und allen elf Küchen, Deutsch heißt Deutsch/österreichisch", () => {
    stubFetch();
    render(<RecipeForm recipeId="r1" initial={{ title: "Suppe", cuisine: "deutsch" }} />);
    const select = screen.getByTestId("recipe-cuisine") as HTMLSelectElement;
    expect(select.value).toBe("deutsch");
    const labels = [...select.options].map((o) => o.textContent);
    expect(labels).toHaveLength(12);
    expect(labels[0]).toBe("keine");
    expect(labels).toContain("Deutsch/österreichisch");
  });

  it("beim Anlegen gibt es die Auswahl nicht", () => {
    stubFetch();
    render(<RecipeForm initial={{ title: "Suppe" }} />);
    expect(screen.queryByTestId("recipe-cuisine")).toBeNull();
  });

  it("unverändert gespeichert: die Küche geht nicht mit (bleibt KI-Urteil)", async () => {
    const fn = stubFetch();
    const { container } = render(<RecipeForm recipeId="r1" initial={{ title: "Suppe", cuisine: "deutsch", cuisineManual: false }} />);
    fireEvent.submit(container.querySelector("form")!);
    await waitFor(() => expect(fn.mock.calls.some(([u]) => u !== "/api/tags")).toBe(true));
    const body = sentBody(fn);
    expect(body).not.toHaveProperty("cuisine");
    expect(body).not.toHaveProperty("cuisineManual");
  });

  it("geändert: die neue Küche geht mit, keine als null", async () => {
    const fn = stubFetch();
    const { container } = render(<RecipeForm recipeId="r1" initial={{ title: "Suppe", cuisine: "deutsch" }} />);
    fireEvent.change(screen.getByTestId("recipe-cuisine"), { target: { value: "indisch" } });
    fireEvent.submit(container.querySelector("form")!);
    await waitFor(() => expect(fn.mock.calls.some(([u]) => u !== "/api/tags")).toBe(true));
    expect(sentBody(fn).cuisine).toBe("indisch");

    const fn2 = stubFetch();
    const r2 = render(<RecipeForm recipeId="r2" initial={{ title: "Suppe", cuisine: "deutsch" }} />);
    fireEvent.change(r2.getAllByTestId("recipe-cuisine").at(-1)!, { target: { value: "" } });
    fireEvent.submit(r2.container.querySelector("form")!);
    await waitFor(() => expect(fn2.mock.calls.some(([u]) => u !== "/api/tags")).toBe(true));
    expect(sentBody(fn2).cuisine).toBeNull();
  });
});
