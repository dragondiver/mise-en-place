import { describe, it, expect } from "vitest";
import { dauerKurz, findeZeiten, parseRueckweg, timerAuftrag, timerName } from "@/lib/kd-timer";

const sek = (t: string) => findeZeiten(t).map((z) => z.sekunden);

describe("findeZeiten", () => {
  it("Minuten in allen Schreibweisen", () => {
    expect(sek("Im Ofen 18 Minuten backen.")).toEqual([1080]);
    expect(sek("1 Minute köcheln")).toEqual([60]);
    expect(sek("Etwa 18 Min. ziehen lassen")).toEqual([1080]);
    expect(sek("18 min")).toEqual([1080]);
  });

  it("Stunden, Sekunden und Dezimalwerte", () => {
    expect(sek("1 Stunde ruhen")).toEqual([3600]);
    expect(sek("2 Std. schmoren")).toEqual([7200]);
    expect(sek("1½ Stunden")).toEqual([5400]);
    expect(sek("1,5 Stunden")).toEqual([5400]);
    expect(sek("½ Stunde")).toEqual([1800]);
    expect(sek("eine halbe Stunde")).toEqual([1800]);
    expect(sek("45 Sekunden anbraten")).toEqual([45]);
    expect(sek("1 h")).toEqual([3600]);
  });

  it("Stunden und Minuten zusammen", () => {
    expect(sek("1 Stunde 30 Minuten backen")).toEqual([5400]);
    expect(sek("1 Stunde und 15 Min. backen")).toEqual([4500]);
  });

  it("Spannen nehmen den oberen Wert", () => {
    expect(sek("15–20 Minuten")).toEqual([1200]);
    expect(sek("15-20 Min.")).toEqual([1200]);
    expect(sek("15 bis 20 Minuten")).toEqual([1200]);
    expect(sek("10 - 12 Minuten")).toEqual([720]);
    expect(sek("1–1½ Stunden")).toEqual([5400]);
  });

  it("mehrere Zeiten in Reihenfolge, gleiche Dauer nur einmal", () => {
    expect(sek("5 Minuten anbraten, dann 20 Minuten schmoren.")).toEqual([300, 1200]);
    expect(sek("10 Minuten ruhen, nach 10 Minuten servieren")).toEqual([600]);
    expect(findeZeiten("15–20 Minuten")[0].text).toBe("15–20 Minuten");
  });

  it("erkennt keine Zahlen ohne Zeiteinheit und keine Wortteile", () => {
    expect(sek("200 g Mehl, 180 °C, 2 EL Öl")).toEqual([]);
    expect(sek("Minimal 3 Minzblätter, 2 hellbraune Zwiebeln, 4 Stücke")).toEqual([]);
    expect(sek("3 Minutenlang rühren")).toEqual([]);
    expect(sek("")).toEqual([]);
  });

  it("verwirft 0 und mehr als 24 Stunden", () => {
    expect(sek("0 Minuten")).toEqual([]);
    expect(sek("25 Stunden")).toEqual([]);
    expect(sek("24 Stunden")).toEqual([86400]);
  });
});

describe("dauerKurz", () => {
  it("formatiert kurz", () => {
    expect(dauerKurz(1080)).toBe("18 min");
    expect(dauerKurz(3600)).toBe("1 h");
    expect(dauerKurz(5400)).toBe("1 h 30 min");
    expect(dauerKurz(45)).toBe("45 s");
    expect(dauerKurz(90)).toBe("1 min 30 s");
  });
});

describe("findeZeiten: Minuten und Sekunden", () => {
  it("2 Min. 30 Sek. ist eine Zeit von 150 s", () => {
    for (const t of ["2 Min. 30 Sek.", "2 Minuten 30 Sekunden", "2 Minuten und 30 Sekunden"]) {
      expect(findeZeiten(`Rühren, ${t} köcheln.`)).toEqual([{ sekunden: 150, text: t }]);
    }
  });
  it("Stunde + Minuten bleibt, Stunde + Sekunden werden zwei Zeiten", () => {
    expect(findeZeiten("1 Stunde 30 Minuten")).toEqual([{ sekunden: 5400, text: "1 Stunde 30 Minuten" }]);
    expect(findeZeiten("1 Stunde 30 Sekunden").map((z) => z.sekunden)).toEqual([3600, 30]);
  });
});

describe("timerName", () => {
  it("fasst mehrfachen Leerraum zusammen", () => {
    expect(timerName(3, { rezept: "  Rind  gulasch\t", reiter: "Sauce \n 1" })).toBe("Rind gulasch · Sauce 1 · Schritt 3");
  });
  it("schneidet kein Surrogatpaar entzwei und bleibt in 40 UTF-16-Einheiten", () => {
    const n = timerName(3, { rezept: "🍲".repeat(30) });
    expect(n.length).toBeLessThanOrEqual(40);
    expect(n).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    expect(n.endsWith("… · Schritt 3")).toBe(true);
  });
  it("Rezeptname vorne, gekürzt zuerst, höchstens 40 Zeichen", () => {
    expect(timerName(3, { rezept: "Gulasch" })).toBe("Gulasch · Schritt 3");
    expect(timerName(3, { rezept: "Gulasch", reiter: "Sauce" })).toBe("Gulasch · Sauce · Schritt 3");
    const lang = timerName(3, { rezept: "Ungarisches Rindergulasch mit Paprika und Kartoffeln", reiter: "Sauce" });
    expect(lang.length).toBeLessThanOrEqual(40);
    expect(lang).toMatch(/^Ungarisches R.*… · Sauce · Schritt 3$/);
    const eng = timerName(12, { rezept: "Gulasch", reiter: "Ein sehr langer Reitername, der nie passt", laufend: 2 });
    expect(eng.length).toBeLessThanOrEqual(40);
    expect(eng.endsWith("· Schritt 12 (2)")).toBe(true);
  });
  it("Schritt n, ab der zweiten Zeit mit Zähler", () => {
    expect(timerName(3)).toBe("Schritt 3");
    expect(timerName(3, { laufend: 1 })).toBe("Schritt 3");
    expect(timerName(3, { laufend: 2 })).toBe("Schritt 3 (2)");
  });
  it("mit Reiter davor und höchstens 40 Zeichen", () => {
    expect(timerName(3, { reiter: "Teig" })).toBe("Teig · Schritt 3");
    const lang = timerName(12, { reiter: "Ein sehr langer Reitername, der nie passt", laufend: 2 });
    expect(lang.length).toBeLessThanOrEqual(40);
    expect(lang.endsWith("· Schritt 12 (2)")).toBe(true);
  });
});

describe("timerAuftrag", () => {
  it("passt zum Vertrag der Erweiterung", () => {
    expect(timerAuftrag("a1", "Schritt 3", 1080)).toEqual({
      quelle: "kd-seite",
      art: "timer_stellen",
      id: "a1",
      name: "Schritt 3",
      sekunden: 1080,
    });
  });
});

describe("parseRueckweg", () => {
  it("bereit nur mit timer:true", () => {
    expect(parseRueckweg({ quelle: "kd-rueckweg", art: "bereit", timer: true })).toEqual({ art: "bereit" });
    expect(parseRueckweg({ quelle: "kd-rueckweg", art: "bereit" })).toBeNull();
  });
  it("timer-Stand, unbrauchbare Einträge fallen weg", () => {
    const m = parseRueckweg({
      quelle: "kd-rueckweg",
      art: "timer",
      timer: [{ id: "1", name: "Schritt 3", rest_s: 700, dauer_s: 1080, klingelt: false, text: "noch 12 min" }, 5, { id: "2" }],
    });
    expect(m).toEqual({ art: "timer", timer: [{ name: "Schritt 3", text: "noch 12 min", klingelt: false }] });
  });
  it("timer_antwort", () => {
    expect(parseRueckweg({ quelle: "kd-rueckweg", art: "timer_antwort", id: "a1", ok: false, fehler: "zu viele" })).toEqual({
      art: "timer_antwort",
      id: "a1",
      ok: false,
      fehler: "zu viele",
    });
  });
  it("fremde Quelle und Müll sind null", () => {
    expect(parseRueckweg({ quelle: "x", art: "bereit", timer: true })).toBeNull();
    expect(parseRueckweg(null)).toBeNull();
    expect(parseRueckweg("bereit")).toBeNull();
  });
});
