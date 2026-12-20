import { describe, it, expect } from "vitest";
import {
  bereinigeMerk,
  erzeugeMerkSpeicher,
  KD_TIMER_MERK_SCHLUESSEL,
  lerneIds,
  parseMerk,
  timerSchluessel,
} from "@/lib/kd-timer-merk";
import type { LaufenderTimer } from "@/lib/kd-timer";

const t = (id: number | null, name: string): LaufenderTimer => ({ id, name, text: "noch 5 min", klingelt: false });

describe("timerSchluessel", () => {
  it("Rezept, Reiter, Schritt und Dauer unterscheiden den Knopf", () => {
    const a = timerSchluessel("r1", 0, 2, 600);
    expect(timerSchluessel("r1", 0, 2, 600)).toBe(a);
    for (const anders of [timerSchluessel("r2", 0, 2, 600), timerSchluessel("r1", 1, 2, 600), timerSchluessel("r1", 0, 3, 600), timerSchluessel("r1", 0, 2, 601)]) {
      expect(anders).not.toBe(a);
    }
  });
});

describe("lerneIds", () => {
  it("trägt die id ein, sobald der Timer mit dem Namen in der Liste steht (Groß-/Kleinschreibung egal)", () => {
    const r = lerneIds({}, [{ key: "k1", name: "Nudeln" }], [t(4, "nudeln"), t(5, "Reis")]);
    expect(r.merk).toEqual({ k1: 4 });
    expect(r.offen).toEqual([]);
  });
  it("zwei schnelle Aufträge: jeder bekommt seine id", () => {
    const r = lerneIds({}, [{ key: "a", name: "Nudeln" }, { key: "b", name: "Nudeln 2" }], [t(8, "Nudeln 2"), t(7, "Nudeln")]);
    expect(r.merk).toEqual({ a: 7, b: 8 });
  });
  it("Auftrag, dessen Timer noch fehlt, bleibt offen", () => {
    const r = lerneIds({}, [{ key: "a", name: "Nudeln" }], [t(1, "Reis")]);
    expect(r.merk).toEqual({});
    expect(r.offen).toEqual([{ key: "a", name: "Nudeln" }]);
  });
  it("ein Timer gleichen Namens, der schon einem anderen Knopf gehört, wird nicht noch einmal vergeben", () => {
    const r = lerneIds({ alt: 3 }, [{ key: "neu", name: "Nudeln" }], [t(3, "Nudeln")]);
    expect(r.merk).toEqual({ alt: 3 });
    expect(r.offen).toHaveLength(1);
  });
  it("Timer ohne id taugt nicht", () => {
    expect(lerneIds({}, [{ key: "a", name: "Nudeln" }], [t(null, "Nudeln")]).merk).toEqual({});
  });
});

describe("bereinigeMerk", () => {
  it("wirft Einträge weg, deren Timer fehlt", () => {
    expect(bereinigeMerk({ a: 1, b: 2, c: 3 }, [1, 3])).toEqual({ a: 1, c: 3 });
    expect(bereinigeMerk({ a: 1 }, [])).toEqual({});
  });
});

describe("parseMerk", () => {
  it("nur Schlüssel mit ganzer Zahl bleiben", () => {
    expect(parseMerk('{"a":1,"b":"2","c":1.5,"d":-1,"e":null}')).toEqual({ a: 1 });
  });
  it("kaputter Inhalt ergibt leer", () => {
    for (const raw of [null, "", "{", "[1,2]", "7", '"x"', "null"]) expect(parseMerk(raw)).toEqual({});
  });
});

function fakeStorage(start?: string) {
  const d = new Map<string, string>(start === undefined ? [] : [[KD_TIMER_MERK_SCHLUESSEL, start]]);
  return { getItem: (k: string) => d.get(k) ?? null, setItem: (k: string, v: string) => void d.set(k, v), d };
}

describe("erzeugeMerkSpeicher", () => {
  it("schreibt und liest über den localStorage; ein neuer Speicher (Seite neu geöffnet) findet den Stand", () => {
    const st = fakeStorage();
    erzeugeMerkSpeicher(() => st).speichere({ k: 9 });
    expect(erzeugeMerkSpeicher(() => st).lade()).toEqual({ k: 9 });
  });
  it("kaputter Inhalt: kein Absturz, leerer Stand, danach läuft es", () => {
    const st = fakeStorage("{kaputt");
    const sp = erzeugeMerkSpeicher(() => st);
    expect(sp.lade()).toEqual({});
    sp.speichere({ k: 1 });
    expect(sp.lade()).toEqual({ k: 1 });
  });
  it("kein localStorage: Arbeitsspeicher", () => {
    const sp = erzeugeMerkSpeicher(() => null);
    expect(sp.lade()).toEqual({});
    sp.speichere({ k: 2 });
    expect(sp.lade()).toEqual({ k: 2 });
  });
  it("localStorage wirft (gesperrt, voll): Arbeitsspeicher", () => {
    const wirft = {
      getItem: () => {
        throw new Error("gesperrt");
      },
      setItem: () => {
        throw new Error("voll");
      },
    };
    const sp = erzeugeMerkSpeicher(() => wirft);
    expect(sp.lade()).toEqual({});
    sp.speichere({ k: 3 });
    expect(sp.lade()).toEqual({ k: 3 });
  });
  it("holeStorage selbst wirft: kein Absturz", () => {
    const sp = erzeugeMerkSpeicher(() => {
      throw new Error("kein Zugriff");
    });
    sp.speichere({ k: 4 });
    expect(sp.lade()).toEqual({ k: 4 });
  });
});
