import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, v?: Record<string, unknown>) => (v?.dauer ? `${v.dauer} starten` : key),
}));

import { StepTimers } from "@/app/[locale]/kd/recipes/[id]/step-timers";

const base = { schritt: 3, bereit: true, laufend: [], fehlerName: null, onStart: () => {} };

describe("StepTimers", () => {
  it("setzt den Rezeptnamen in den Timernamen", () => {
    const onStart = vi.fn();
    render(<StepTimers {...base} rezept="Gulasch" text="18 Minuten backen" onStart={onStart} />);
    fireEvent.click(screen.getByTestId("kd-timer-knopf"));
    expect(onStart).toHaveBeenCalledWith("Gulasch · Schritt 3", 1080);
  });
  it("Timer eines anderen Rezepts mit gleichem Schritt gilt nicht als laufend", () => {
    render(
      <StepTimers
        {...base}
        rezept="Gulasch"
        text="18 Minuten backen"
        laufend={[{ name: "Kuchen · Schritt 3", text: "noch 12 min", klingelt: false }]}
      />,
    );
    expect(screen.getByTestId("kd-timer-knopf").getAttribute("data-laeuft")).toBe("nein");
  });
  it("zeigt ohne die Erweiterung keinen Knopf", () => {
    render(<StepTimers {...base} bereit={false} text="18 Minuten backen" />);
    expect(screen.queryByTestId("kd-timer-knopf")).toBeNull();
  });

  it("zeigt keinen Knopf, wenn der Schritt keine Zeit hat", () => {
    render(<StepTimers {...base} text="Zwiebeln hacken, 2 EL Öl erhitzen" />);
    expect(screen.queryByTestId("kd-timer")).toBeNull();
  });

  it("ein Knopf pro Zeit, Klick stellt den Timer mit Namen und Sekunden", () => {
    const onStart = vi.fn();
    render(<StepTimers {...base} onStart={onStart} text="5 Minuten anbraten, dann 15-20 Min. schmoren." />);
    const knoepfe = screen.getAllByTestId("kd-timer-knopf");
    expect(knoepfe.map((k) => k.textContent)).toEqual(["5 min starten", "20 min starten"]);
    fireEvent.click(knoepfe[1]);
    expect(onStart).toHaveBeenCalledWith("Schritt 3 (2)", 1200);
    fireEvent.click(knoepfe[0]);
    expect(onStart).toHaveBeenLastCalledWith("Schritt 3", 300);
  });

  it("zeigt die Restzeit eines laufenden Timers und stellt ihn nicht noch einmal", () => {
    const onStart = vi.fn();
    render(
      <StepTimers
        {...base}
        onStart={onStart}
        text="18 Minuten backen"
        laufend={[{ name: "Schritt 3", text: "noch 12 min", klingelt: false }]}
      />
    );
    const knopf = screen.getByTestId("kd-timer-knopf");
    expect(knopf).toHaveTextContent("noch 12 min");
    expect(knopf).toHaveAttribute("data-laeuft", "ja");
    fireEvent.click(knopf);
    expect(onStart).not.toHaveBeenCalled();
  });

  it("ein Timer mit anderem Namen berührt den Knopf nicht; Reiter steht im Namen", () => {
    const onStart = vi.fn();
    render(
      <StepTimers
        {...base}
        reiter="Teig"
        onStart={onStart}
        text="18 Minuten backen"
        laufend={[{ name: "Schritt 3", text: "noch 12 min", klingelt: false }]}
      />
    );
    fireEvent.click(screen.getByTestId("kd-timer-knopf"));
    expect(onStart).toHaveBeenCalledWith("Teig · Schritt 3", 1080);
  });

  it("zeigt nach abgelehntem Auftrag einen Fehler am Knopf", () => {
    render(<StepTimers {...base} text="18 Minuten backen" fehlerName="Schritt 3" />);
    expect(screen.getByTestId("kd-timer-knopf")).toHaveAttribute("data-fehler", "ja");
  });
});
