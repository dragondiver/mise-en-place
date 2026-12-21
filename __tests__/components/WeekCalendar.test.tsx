import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import de from "../../messages/de.json";

function lookup(ns: string, key: string): unknown {
  return `${ns}.${key}`.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), de);
}

vi.mock("next-intl", () => ({
  useLocale: () => "de",
  useTranslations: (ns: string) => (key: string) => String(lookup(ns, key) ?? `${ns}.${key}`),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock("next/image", () => ({ default: () => null }));

import { WeekCalendar } from "@/components/WeekCalendar";

const meal = (id: string, date: string, title: string) => ({
  id,
  date,
  mealType: "dinner",
  servings: 2,
  recipe: { id: `r-${id}`, title, imageUrl: null },
});

// Eine Antwort, die der Test selbst freigibt. Ohne Response-Objekte, damit Fake-Timer nichts blockieren.
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}
const ok = (body: unknown) => ({ ok: true, json: async () => body, text: async () => JSON.stringify(body) });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const flush = () => act(async () => {});

describe("WeekCalendar: Antworten einer anderen Woche", () => {
  it("zeigt nach schnellem Blättern nur die Mahlzeiten der angezeigten Woche, auch wenn die erste Antwort zuletzt kommt", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-12-21T12:00:00"));

    const first = deferred<ReturnType<typeof ok>>();
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("start=2026-12-21")) return first.promise;
      if (url.includes("start=2026-12-28")) return Promise.resolve(ok([meal("m2", "2026-12-29T12:00:00", "Rezept aus Woche zwei")]));
      return Promise.resolve(ok([]));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<WeekCalendar />);
    await flush();
    fireEvent.click(screen.getByRole("button", { name: de.calendar.nextWeek }));
    await flush();
    expect(screen.getAllByText("Rezept aus Woche zwei").length).toBeGreaterThan(0);

    // Jetzt kommt die späte Antwort der ersten Woche.
    first.resolve(ok([meal("m1", "2026-12-22T12:00:00", "Rezept aus Woche eins")]));
    await flush();
    expect(screen.queryAllByText("Rezept aus Woche eins")).toHaveLength(0);
    expect(screen.getAllByText("Rezept aus Woche zwei").length).toBeGreaterThan(0);
  });
});

describe("WeekCalendar: heute nach Mitternacht", () => {
  const heute = (container: HTMLElement) =>
    [...container.querySelectorAll(".md\\:hidden span.tabular-nums.text-amber-700")].map((e) => e.textContent);

  it("springt per Timer nach Mitternacht um und lässt die gewählte Woche stehen", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-12-21T23:59:00"));
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(ok([]))));

    const { container } = render(<WeekCalendar />);
    await flush();
    expect(heute(container)).toEqual(["21.12"]);
    const kopf = screen.getByRole("heading", { level: 2 }).textContent;

    await act(async () => {
      vi.setSystemTime(new Date("2026-12-22T00:00:01"));
      vi.advanceTimersByTime(90_000);
    });
    expect(heute(container)).toEqual(["22.12"]);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(kopf);
  });

  it("springt auch um, wenn die Seite nach Mitternacht wieder sichtbar wird (Timer standen still)", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-12-21T22:00:00"));
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(ok([]))));

    const { container } = render(<WeekCalendar />);
    await flush();
    expect(heute(container)).toEqual(["21.12"]);

    // Die Uhr läuft weiter, die Timer des Hintergrund-Tabs nicht.
    vi.setSystemTime(new Date("2026-12-22T08:00:00"));
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(heute(container)).toEqual(["22.12"]);
  });
});
