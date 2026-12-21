import { StrictMode } from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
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

import { ShoppingListView } from "@/components/ShoppingListView";

const item = (id: string, name: string) => ({
  id,
  amount: "1",
  unit: "stueck",
  checked: false,
  isDynamic: false,
  ingredient: { id: `i-${id}`, name, category: "Sonstiges" },
});
const LIST = { id: "L1", name: "Liste", startDate: "2026-12-21", endDate: "2026-12-27" };

type Call = { url: string; method: string; keepalive?: boolean; body?: string };

// Kleiner Server: GET /api/shopping liefert immer die Einträge, die er noch "hat".
function setupFetch(opts: { scanItems?: Array<{ name: string; amount: number; unit: string }>; failPostFor?: () => string | null; gate?: () => Promise<void> } = {}) {
  const calls: Call[] = [];
  const serverItems = [item("a", "Apfel"), item("b", "Birne"), item("c", "Chili")];
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ url: input, method, keepalive: init?.keepalive, body: init?.body as string | undefined });
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (input.startsWith("/api/shopping/scan")) return json({ items: opts.scanItems ?? [] });
    if (input === "/api/family") return json({});
    if (input.startsWith("/api/shopping/L1/items") && method === "POST") {
      if (opts.gate) await opts.gate();
      const name = JSON.parse(init!.body as string).ingredientName as string;
      return opts.failPostFor?.() === name ? json({}, 500) : json({});
    }
    if (input.startsWith("/api/shopping/L1/items") && method === "DELETE") return json({});
    if (input.startsWith("/api/shopping?id=") && method === "PATCH") return json({});
    if (input.startsWith("/api/shopping")) return json([{ ...LIST, items: serverItems }]);
    return json({});
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls };
}

// Die 5-s-Frist ("Rückgängig") wird abgefangen und von Hand ausgelöst; alle anderen Timer laufen echt.
// Vitests Fake-Timer hängen mit React-act und Response.json() zusammen nicht zuverlässig.
function captureUndoTimers() {
  const pending = new Map<number, () => void>();
  let next = 900_000;
  const realSet = globalThis.setTimeout.bind(globalThis);
  const realClear = globalThis.clearTimeout.bind(globalThis);
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => {
    if (ms === 5000) {
      pending.set(++next, fn);
      return next;
    }
    return realSet(fn, ms, ...(rest as []));
  }) as unknown as typeof setTimeout);
  vi.spyOn(globalThis, "clearTimeout").mockImplementation(((id: number) => {
    if (pending.has(id)) pending.delete(id);
    else realClear(id);
  }) as unknown as typeof clearTimeout);
  return {
    open: () => pending.size,
    /** Lässt alle noch offenen Fristen ablaufen. */
    expire: async () => {
      const fns = [...pending.values()];
      pending.clear();
      await Promise.all(fns.map((f) => f()));
      await new Promise((r) => setTimeout(r, 20)); // React verarbeitet die Zustandsänderungen
    },
  };
}
const deletes = (calls: Call[]) => calls.filter((c) => c.method === "DELETE");

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function loaded(wrapper?: typeof StrictMode) {
  const view = render(<ShoppingListView />, wrapper ? { wrapper } : undefined);
  await screen.findByText("Apfel");
  return view;
}

// Namen der Zeilen in der Liste, ohne die durchgestrichenen unter "Rückgängig".
const names = () =>
  screen
    .queryAllByText(/^(Apfel|Birne|Chili)$/)
    .filter((e) => !e.className.includes("line-through"))
    .map((e) => e.textContent!.replace(/^[\d\s]+/, ""));

function deleteBirne() {
  const row = screen.getByText("Birne").closest("label")!.parentElement!;
  fireEvent.click(row.querySelector('button[aria-label="Löschen"]') as HTMLElement);
  expect(names()).toEqual(["Apfel", "Chili"]);
}

describe("Einkaufsliste: Löschen mit Rückgängig-Frist", () => {
  it("sendet offene Löschungen beim Verlassen der Seite sofort, mit keepalive und genau einmal", async () => {
    const { calls } = setupFetch();
    const timers = captureUndoTimers();
    const view = await loaded();
    deleteBirne();
    expect(deletes(calls)).toHaveLength(0);

    view.unmount();
    expect(deletes(calls)).toHaveLength(1);
    expect(deletes(calls)[0]).toMatchObject({ url: "/api/shopping/L1/items?itemId=b", keepalive: true });

    // Die Frist von vorhin darf nicht noch einmal löschen.
    await timers.expire();
    expect(deletes(calls)).toHaveLength(1);
  });

  it("sendet im Strict Mode genau einmal (Unmount/Mount im Dev)", async () => {
    const { calls } = setupFetch();
    const timers = captureUndoTimers();
    const view = await loaded(StrictMode);
    deleteBirne();
    view.unmount();
    await timers.expire();
    expect(deletes(calls)).toHaveLength(1);
    expect(deletes(calls)[0].keepalive).toBe(true);
  });

  it("sendet beim Schließen des Tabs (pagehide) und danach beim Unmount nicht noch einmal", async () => {
    const { calls } = setupFetch();
    const timers = captureUndoTimers();
    const view = await loaded();
    deleteBirne();

    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(deletes(calls)).toHaveLength(1);
    expect(deletes(calls)[0].keepalive).toBe(true);

    view.unmount();
    await timers.expire();
    expect(deletes(calls)).toHaveLength(1);
  });

  it("sendet nach Ablauf der Frist ohne keepalive und genau einmal", async () => {
    const { calls } = setupFetch();
    const timers = captureUndoTimers();
    await loaded();
    deleteBirne();
    await timers.expire();
    expect(deletes(calls)).toHaveLength(1);
    expect(deletes(calls)[0].keepalive).toBeFalsy();
  });

  it("lässt einen Eintrag mit offener Löschung beim Neuladen draußen, und Rückgängig setzt ihn einmal an die alte Stelle", async () => {
    const { calls } = setupFetch();
    const timers = captureUndoTimers();
    await loaded();
    deleteBirne();

    // Neuladen innerhalb der 5 s (der Server hat Birne noch).
    fireEvent.click(screen.getByRole("button", { name: de.shopping.refresh }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1));
    await waitFor(() => expect(calls.filter((c) => c.method === "GET" && c.url.startsWith("/api/shopping") && !c.url.includes("scan")).length).toBeGreaterThanOrEqual(2));
    await new Promise((r) => setTimeout(r, 20)); // React verarbeitet die Antwort
    expect(names()).toEqual(["Apfel", "Chili"]);

    fireEvent.click(screen.getByRole("button", { name: de.shopping.undo }));
    expect(names()).toEqual(["Apfel", "Birne", "Chili"]);
    // Rückgängig sendet nichts, auch nach Ablauf der Frist.
    await timers.expire();
    expect(deletes(calls)).toHaveLength(0);
  });
});

describe("Einkaufsliste: Foto-Scan", () => {
  async function openScan(opts: Parameters<typeof setupFetch>[0]) {
    const env = setupFetch(opts);
    const view = await loaded();
    fireEvent.click(screen.getByTestId("scan-button"));
    const input = view.container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "liste.jpg", { type: "image/jpeg" })] } });
    await screen.findByTestId("scan-modal");
    return env;
  }
  const posts = (calls: Call[]) => calls.filter((c) => c.method === "POST" && c.url === "/api/shopping/L1/items").map((c) => JSON.parse(c.body!).ingredientName as string);
  const rows = () => screen.getAllByPlaceholderText(de.shopping.scan.itemName).map((i) => (i as HTMLInputElement).value);

  const SCAN = [
    { name: "Mehl", amount: 1, unit: "kg" },
    { name: "Zucker", amount: 2, unit: "kg" },
    { name: "Salz", amount: 1, unit: "kg" },
  ];

  it("schickt nach einem Teilfehler nur noch die gescheiterten Zeilen", async () => {
    let failZucker = true;
    const { calls } = await openScan({ scanItems: SCAN, failPostFor: () => (failZucker ? "Zucker" : null) });

    fireEvent.click(screen.getByTestId("scan-add-all-button"));
    await screen.findByText(de.shopping.scan.addingError);
    expect(posts(calls)).toEqual(["Mehl", "Zucker", "Salz"]);
    // Der Dialog bleibt mit der gescheiterten Zeile offen, die Meldung bleibt.
    expect(rows()).toEqual(["Zucker"]);

    failZucker = false;
    fireEvent.click(screen.getByTestId("scan-add-all-button"));
    await waitFor(() => expect(screen.queryByTestId("scan-modal")).toBeNull());
    expect(posts(calls)).toEqual(["Mehl", "Zucker", "Salz", "Zucker"]);
  });

  it("schickt bei einem Doppelklick nichts doppelt", async () => {
    let release!: () => void;
    const gate = () => new Promise<void>((r) => { release = r; });
    const { calls } = await openScan({ scanItems: SCAN, gate });

    const button = screen.getByTestId("scan-add-all-button");
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(posts(calls)).toEqual(["Mehl"]));
    release();
    await waitFor(() => expect(posts(calls)).toEqual(["Mehl", "Zucker"]));
    release();
    await waitFor(() => expect(posts(calls)).toEqual(["Mehl", "Zucker", "Salz"]));
    release();
    await waitFor(() => expect(screen.queryByTestId("scan-modal")).toBeNull());
    expect(posts(calls)).toEqual(["Mehl", "Zucker", "Salz"]);
  });
});
