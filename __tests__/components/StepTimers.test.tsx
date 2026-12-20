import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, v?: Record<string, unknown>) => (v?.dauer ? `${v.dauer} starten` : key),
}));

import { StepTimers } from "@/app/[locale]/kd/recipes/[id]/step-timers";
import { timerSchluessel } from "@/lib/kd-timer-merk";
import type { LaufenderTimer } from "@/lib/kd-timer";

const base = {
  schritt: 3,
  rezeptId: "r1",
  reiterIndex: 0,
  bereit: true,
  laufend: [] as LaufenderTimer[],
  merk: {},
  ausstehend: [] as string[],
  fehlerKey: null,
  onStart: () => {},
};
const lauf = (id: number | null, name: string): LaufenderTimer => ({ id, name, text: "noch 12 min", klingelt: false });
const key = (s: number, r = "r1", reiter = 0, schritt = 3) => timerSchluessel(r, reiter, schritt, s);

describe("StepTimers", () => {
  it("meldet Wunschname, Sekunden und Schlüssel: Zutat im Satz", () => {
    const onStart = vi.fn();
    render(<StepTimers {...base} rezept="Gulasch" zutaten={["Nudeln"]} text="Die Nudeln 18 Minuten kochen" onStart={onStart} />);
    fireEvent.click(screen.getByTestId("kd-timer-knopf"));
    expect(onStart).toHaveBeenCalledWith("Nudeln", 1080, key(1080));
  });
  it("ohne Zutat im Satz: kurzer Rezeptname", () => {
    const onStart = vi.fn();
    render(<StepTimers {...base} rezept="Caesar Salad" zutaten={["Brot"]} text="18 Minuten backen" onStart={onStart} />);
    fireEvent.click(screen.getByTestId("kd-timer-knopf"));
    expect(onStart).toHaveBeenCalledWith("Caesar Salad", 1080, key(1080));
  });
  it("zeigt ohne die Erweiterung keinen Knopf", () => {
    render(<StepTimers {...base} bereit={false} text="18 Minuten backen" />);
    expect(screen.queryByTestId("kd-timer-knopf")).toBeNull();
  });
  it("zeigt keinen Knopf, wenn der Schritt keine Zeit hat", () => {
    render(<StepTimers {...base} text="Zwiebeln hacken, 2 EL Öl erhitzen" />);
    expect(screen.queryByTestId("kd-timer")).toBeNull();
  });
  it("ein Knopf pro Zeit, jeder mit eigener Zutat und eigenem Schlüssel", () => {
    const onStart = vi.fn();
    render(
      <StepTimers {...base} zutaten={["Karotten", "Reis"]} onStart={onStart} text="Karotten 5 Minuten garen, dann den Reis 15-20 Min. quellen lassen." />,
    );
    const knoepfe = screen.getAllByTestId("kd-timer-knopf");
    expect(knoepfe.map((k) => k.textContent)).toEqual(["5 min starten", "20 min starten"]);
    fireEvent.click(knoepfe[1]);
    expect(onStart).toHaveBeenCalledWith("Reis", 1200, key(1200));
    fireEvent.click(knoepfe[0]);
    expect(onStart).toHaveBeenLastCalledWith("Karotten", 300, key(300));
  });

  it("erkennt den Timer an der id: Restzeit, kein zweiter Auftrag", () => {
    const onStart = vi.fn();
    render(<StepTimers {...base} onStart={onStart} text="18 Minuten backen" merk={{ [key(1080)]: { id: 7, t: 1 } }} laufend={[lauf(7, "Kuchen")]} />);
    const knopf = screen.getByTestId("kd-timer-knopf");
    expect(knopf).toHaveTextContent("noch 12 min");
    expect(knopf).toHaveAttribute("data-laeuft", "ja");
    fireEvent.click(knopf);
    expect(onStart).not.toHaveBeenCalled();
  });
  it("klingelnder Timer: fertig", () => {
    render(<StepTimers {...base} text="18 Minuten backen" merk={{ [key(1080)]: { id: 7, t: 1 } }} laufend={[{ ...lauf(7, "Kuchen"), klingelt: true }]} />);
    expect(screen.getByTestId("kd-timer-knopf")).toHaveAttribute("data-laeuft", "fertig");
  });
  it("ein Timer gleichen Namens, der nicht zum Knopf gehört, berührt ihn nicht", () => {
    const onStart = vi.fn();
    render(
      <StepTimers
        {...base}
        zutaten={["Nudeln"]}
        onStart={onStart}
        text="Nudeln 18 Minuten kochen"
        laufend={[lauf(9, "Nudeln")]}
        merk={{ [key(1080, "r2")]: { id: 9, t: 1 } }}
      />,
    );
    const knopf = screen.getByTestId("kd-timer-knopf");
    expect(knopf).toHaveAttribute("data-laeuft", "nein");
    fireEvent.click(knopf);
    expect(onStart).toHaveBeenCalledWith("Nudeln", 1080, key(1080));
  });
  it("derselbe Schritt in einem anderen Rezept oder Reiter zeigt den Timer nicht", () => {
    const merk = { [key(1080, "r1", 0, 3)]: { id: 7, t: 1 } };
    const { rerender } = render(<StepTimers {...base} text="18 Minuten backen" merk={merk} laufend={[lauf(7, "x")]} />);
    expect(screen.getByTestId("kd-timer-knopf")).toHaveAttribute("data-laeuft", "ja");
    rerender(<StepTimers {...base} rezeptId="r2" text="18 Minuten backen" merk={merk} laufend={[lauf(7, "x")]} />);
    expect(screen.getByTestId("kd-timer-knopf")).toHaveAttribute("data-laeuft", "nein");
    rerender(<StepTimers {...base} reiterIndex={1} text="18 Minuten backen" merk={merk} laufend={[lauf(7, "x")]} />);
    expect(screen.getByTestId("kd-timer-knopf")).toHaveAttribute("data-laeuft", "nein");
  });
  it("gemerkte id, deren Timer nicht mehr läuft: Startknopf", () => {
    render(<StepTimers {...base} text="18 Minuten backen" merk={{ [key(1080)]: { id: 7, t: 1 } }} laufend={[lauf(8, "x")]} />);
    expect(screen.getByTestId("kd-timer-knopf")).toHaveTextContent("18 min starten");
  });
  it("abgeschickter Auftrag ohne Timer in der Liste: Knopf gesperrt", () => {
    const onStart = vi.fn();
    render(<StepTimers {...base} onStart={onStart} text="18 Minuten backen" ausstehend={[key(1080)]} />);
    const knopf = screen.getByTestId("kd-timer-knopf");
    expect(knopf).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(knopf);
    expect(onStart).not.toHaveBeenCalled();
  });
  it("zeigt nach abgelehntem Auftrag einen Fehler am Knopf", () => {
    render(<StepTimers {...base} text="18 Minuten backen" fehlerKey={key(1080)} />);
    expect(screen.getByTestId("kd-timer-knopf")).toHaveAttribute("data-fehler", "ja");
  });
});
