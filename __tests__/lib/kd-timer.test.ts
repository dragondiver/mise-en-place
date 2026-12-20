import { describe, it, expect } from "vitest";
import {
  dauerKurz,
  findeZeiten,
  findeZeitenPos,
  freierTimerName,
  parseRueckweg,
  rezeptKurz,
  timerAuftrag,
  timerKurzname,
  timerNamenFuerRezept,
  zutatKurz,
} from "@/lib/kd-timer";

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

const name = (text: string, zutaten: string[], rezept = "Testrezept", zugeordnet?: number[] | null, nr = 0) => {
  const z = findeZeitenPos(text)[nr];
  return timerKurzname({ text, zeit: z, zutaten, rezept, zugeordnet });
};

describe("timerKurzname: Zutat im Satz mit der Zeit", () => {
  it("die Zutat im selben Satz", () => {
    expect(name("Wasser salzen. Die Nudeln 9 Minuten kochen.", ["Nudeln", "Salz"])).toEqual({ name: "Nudeln", quelle: "zutat" });
  });
  it("andere Sätze zählen nicht", () => {
    expect(name("Die Nudeln abgießen. Im Ofen 15 Minuten backen.", ["Nudeln"], "Auflauf")).toEqual({ name: "Auflauf", quelle: "rezept" });
  });
  it("Punkt der Abkürzung Min. beendet den Satz nicht", () => {
    expect(name("Nudeln 8 Min. kochen, dann abgießen.", ["Nudeln"]).name).toBe("Nudeln");
    expect(name("Nach 10 Min. Nudeln abgießen.", ["Nudeln"]).name).toBe("Nudeln");
  });
  it("mehrere Zutaten: die nächste zur Zeit, im Teilsatz zuerst", () => {
    const text = "Zwiebeln dünsten, die Nudeln 8 Minuten kochen.";
    expect(name(text, ["Zwiebel", "Nudeln"]).name).toBe("Nudeln");
    expect(name("Nudeln in Salzwasser 8 Minuten kochen, Zwiebeln dünsten.", ["Nudeln", "Zwiebel"]).name).toBe("Nudeln");
  });
  it("mehrere Zeiten im Schritt: je Zeit die eigene Zutat", () => {
    const text = "Die Karotten 5 Minuten garen, dann den Reis 20 Minuten quellen lassen.";
    expect(name(text, ["Karotten", "Reis"], "x", null, 0).name).toBe("Karotten");
    expect(name(text, ["Karotten", "Reis"], "x", null, 1).name).toBe("Reis");
  });
  it("ohne Teilsatz-Treffer gilt der ganze Satz, bei Gleichstand die Zutat davor", () => {
    expect(name("Rinderfilet braten, 4 Minuten, dann servieren.", ["Pilze", "Rinderfilet"]).name).toBe("Rinderfilet");
    expect(name("Kartoffeln und Möhren, 20 Minuten zugedeckt garen.", ["Kartoffeln", "Möhren"]).name).toBe("Möhren");
  });
  it("Zeit mit 'und' (1 Stunde und 30 Minuten) wird nicht zerteilt", () => {
    expect(name("Den Braten 1 Stunde und 30 Minuten schmoren.", ["Braten"]).name).toBe("Braten");
  });
  it("Umlaute und Großschreibung", () => {
    expect(name("ÄPFEL 10 Minuten dünsten.", ["Äpfel"]).name).toBe("Äpfel");
    expect(name("die äpfel 10 Minuten dünsten", ["Äpfel"]).name).toBe("Äpfel");
    expect(name("Mit Hähnchenbrust 12 Min. braten", ["hähnchenbrust"]).name).toBe("Hähnchenbrust");
  });
  it("Wortgrenze vorne: Ei nicht in Reis; Plural passt", () => {
    expect(name("Reis 10 Minuten kochen", ["Ei"], "Reispfanne").name).toBe("Reispfanne");
    expect(name("Zwiebeln 5 Minuten andünsten", ["Zwiebel"]).name).toBe("Zwiebel");
  });
  it("gespeicherte Zuordnung bevorzugt ihre Zutaten", () => {
    const text = "Nudeln und Pilze 10 Minuten garen.";
    expect(name(text, ["Nudeln", "Pilze"], "x", [1]).name).toBe("Pilze");
    // Nennt die Zuordnung nichts Passendes, gilt der Namensvergleich.
    expect(name(text, ["Nudeln", "Pilze", "Sahne"], "x", [2]).name).toBe("Pilze");
  });
  it("Kurzform: ohne Menge, Klammer und Zusatz", () => {
    expect(zutatKurz("Tagliatelle (frisch)")).toBe("Tagliatelle");
    expect(zutatKurz("Hähnchenbrust, ohne Haut")).toBe("Hähnchenbrust");
    expect(zutatKurz("200 g Nudeln")).toBe("Nudeln");
    expect(zutatKurz("3 Eier")).toBe("Eier");
    expect(name("Die Tagliatelle 3 Minuten kochen.", ["Tagliatelle (frisch, 250 g)"]).name).toBe("Tagliatelle");
  });
  it("Tagliatelle mit Tabs: Zutaten des Reiters, Rückfall auf den Rezeptnamen", () => {
    expect(name("Die Tagliatelle in reichlich Salzwasser 3 Minuten kochen.", ["Tagliatelle", "Trüffelbutter"], "Tagliatelle mit Trüffelbutter").name).toBe("Tagliatelle");
    expect(name("Butter schmelzen und 2 Minuten ziehen lassen.", ["Tagliatelle"], "Tagliatelle mit Trüffelbutter")).toEqual({ name: "Tagliatelle", quelle: "rezept" });
  });
  it("Caesar Salad: Rezeptname, wenn keine Zutat im Satz steht", () => {
    expect(name("Croûtons 10 Minuten bei 180 Grad rösten.", ["Brot"], "Caesar Salad")).toEqual({ name: "Caesar Salad", quelle: "rezept" });
  });
  it("ganzes Hähnchen: das letzte Wort reicht", () => {
    expect(name("Das Hähnchen 75 Minuten im Ofen braten.", ["Ganzes Hähnchen (ca. 1,5 kg)"], "Ganzes Hähnchen aus dem Ofen").name).toBe("Hähnchen");
    expect(name("Das ganze Hähnchen 75 Minuten braten.", ["Ganzes Hähnchen"]).name).toBe("Hähnchen");
  });
  it("lange Namen: Rezeptname an der Wortgrenze, ohne Auslassungspunkte, ohne hängendes Füllwort", () => {
    expect(rezeptKurz("Tagliatelle mit Trüffelbutter")).toBe("Tagliatelle");
    expect(rezeptKurz("Ungarisches Rindergulasch mit Paprika und Kartoffeln")).toBe("Ungarisches");
    expect(rezeptKurz("Ganzes Hähnchen aus dem Ofen")).toBe("Ganzes Hähnchen");
    expect(rezeptKurz("Gulasch, ungarisch (4 Portionen)")).toBe("Gulasch");
    expect(rezeptKurz("Caesar Salad")).toBe("Caesar Salad");
    const sehrLang = rezeptKurz("Donaudampfschifffahrtsgesellschaftskapitänsmütze");
    expect(sehrLang.length).toBeLessThanOrEqual(24);
    expect(rezeptKurz("🍲".repeat(30))).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    expect(name("Sauce 10 Minuten", ["Hirschrückenfiletmedaillons in Wacholdersauce"], "Hirschrückenfilet").name.length).toBeLessThanOrEqual(24);
  });
  it("ohne alles: 'Timer'; Leerraum wird geglättet", () => {
    expect(name("10 Minuten warten", [], "").name).toBe("Timer");
    expect(name("Die   Nudeln \t 5 Minuten", ["  Nudeln  "]).name).toBe("Nudeln");
  });
});

describe("freierTimerName", () => {
  it("freier Name bleibt, belegter bekommt eine Zahl", () => {
    expect(freierTimerName("Nudeln", [])).toBe("Nudeln");
    expect(freierTimerName("Nudeln", ["Reis"])).toBe("Nudeln");
    expect(freierTimerName("Nudeln", ["Nudeln"])).toBe("Nudeln 2");
    expect(freierTimerName("Nudeln", ["Nudeln", "Nudeln 2"])).toBe("Nudeln 3");
  });
  it("Groß-/Kleinschreibung und Leerraum zählen nicht", () => {
    expect(freierTimerName("Nudeln", ["nudeln"])).toBe("Nudeln 2");
    expect(freierTimerName("Nudeln", ["NUDELN 2", " nudeln "])).toBe("Nudeln 3");
    expect(freierTimerName("Caesar Salad", ["Caesar   salad"])).toBe("Caesar Salad 2");
  });
  it("zwei Tipps in einer Sekunde: der zweite sieht den ersten als ausstehend", () => {
    const ausstehend: string[] = [];
    const erst = freierTimerName("Nudeln", ausstehend);
    ausstehend.push(erst);
    const zweit = freierTimerName("Nudeln", ausstehend);
    expect([erst, zweit]).toEqual(["Nudeln", "Nudeln 2"]);
  });
  it("höchstens 40 Zeichen, auch mit Zahl", () => {
    const lang = "A".repeat(60);
    const n1 = freierTimerName(lang, []);
    expect(n1.length).toBeLessThanOrEqual(40);
    const n2 = freierTimerName(lang, [n1]);
    expect(n2.length).toBeLessThanOrEqual(40);
    expect(n2.endsWith(" 2")).toBe(true);
    expect(n2).not.toBe(n1);
  });
});

describe("timerNamenFuerRezept", () => {
  it("liefert je Knopf eine Zeile, Reiter und Schritt ab 1", () => {
    const zeilen = timerNamenFuerRezept("Tagliatelle mit Trüffelbutter", [
      { steps: ["Nudeln 9 Minuten kochen.", "Servieren."], ingredients: [{ name: "Nudeln" }] },
      { steps: ["Butter 2 Min. erhitzen, 30 Sekunden ruhen."], ingredients: [{ name: "Nudeln" }] },
    ]);
    expect(zeilen).toEqual([
      { reiter: 1, schritt: 1, zeit: "9 Minuten", sekunden: 540, name: "Nudeln", quelle: "zutat" },
      { reiter: 2, schritt: 1, zeit: "2 Min.", sekunden: 120, name: "Tagliatelle", quelle: "rezept" },
      { reiter: 2, schritt: 1, zeit: "30 Sekunden", sekunden: 30, name: "Tagliatelle", quelle: "rezept" },
    ]);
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
      timer: [{ id: 7, name: "Schritt 3", rest_s: 700, dauer_s: 1080, klingelt: false, text: "noch 12 min" }, 5, { id: 2 }],
    });
    expect(m).toEqual({ art: "timer", timer: [{ id: 7, name: "Schritt 3", text: "noch 12 min", klingelt: false }] });
  });
  it("die id ist eine ganze Zahl; alles andere ergibt null, der Timer bleibt", () => {
    const m = parseRueckweg({
      quelle: "kd-rueckweg",
      art: "timer",
      timer: [{ id: "7", name: "a" }, { id: 1.5, name: "b" }, { id: -1, name: "c" }, { name: "d" }, { id: 0, name: "e" }],
    });
    expect(m).toEqual({
      art: "timer",
      timer: [
        { id: null, name: "a", text: "", klingelt: false },
        { id: null, name: "b", text: "", klingelt: false },
        { id: null, name: "c", text: "", klingelt: false },
        { id: null, name: "d", text: "", klingelt: false },
        { id: 0, name: "e", text: "", klingelt: false },
      ],
    });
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
