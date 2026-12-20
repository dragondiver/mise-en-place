import { describe, it, expect } from "vitest";
import {
  AUSSTEHEND_MS,
  aktuelleAusstehende,
  bereinigeMerk,
  erzeugeMerkSpeicher,
  erzeugeOffenSpeicher,
  KD_TIMER_MERK_SCHLUESSEL,
  KD_TIMER_OFFEN_SCHLUESSEL,
  lerneIds,
  msBisAblauf,
  MERK_MAX_ALTER_MS,
  parseAusstehend,
  parseMerk,
  timerSchluessel,
  type Ausstehend,
} from "@/lib/kd-timer-merk";
import type { LaufenderTimer } from "@/lib/kd-timer";

const t = (id: number | null, name: string): LaufenderTimer => ({ id, name, text: "noch 5 min", klingelt: false });
const auftrag = (key: string, name: string, extra: Partial<Ausstehend> = {}): Ausstehend => ({ auftrag: `a-${key}`, key, name, t: 1000, vorher: [], ...extra });
const JETZT = 5000;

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
    const r = lerneIds({}, [auftrag("k1", "Nudeln")], [t(4, "nudeln"), t(5, "Reis")], JETZT);
    expect(r.merk).toEqual({ k1: { id: 4, t: JETZT } });
    expect(r.offen).toEqual([]);
  });
  it("zwei schnelle Aufträge: jeder bekommt seine id", () => {
    const r = lerneIds({}, [auftrag("a", "Nudeln"), auftrag("b", "Nudeln 2")], [t(8, "Nudeln 2"), t(7, "Nudeln")], JETZT);
    expect(r.merk.a.id).toBe(7);
    expect(r.merk.b.id).toBe(8);
  });
  it("Auftrag, dessen Timer noch fehlt, bleibt offen", () => {
    const r = lerneIds({}, [auftrag("a", "Nudeln")], [t(1, "Reis")], JETZT);
    expect(r.merk).toEqual({});
    expect(r.offen).toHaveLength(1);
  });
  it("eine id, die schon vor dem Auftrag in der Liste stand, gehört nicht zum neuen Timer", () => {
    const r = lerneIds({}, [auftrag("a", "Nudeln", { vorher: [3] })], [t(3, "Nudeln")], JETZT);
    expect(r.merk).toEqual({});
    expect(r.offen).toHaveLength(1);
    expect(lerneIds({}, [auftrag("a", "Nudeln", { vorher: [3] })], [t(3, "Nudeln"), t(9, "Nudeln")], JETZT).merk.a.id).toBe(9);
  });
  it("eine id, die schon einem anderen Knopf gehört, wird nicht noch einmal vergeben", () => {
    const r = lerneIds({ alt: { id: 3, t: 1 } }, [auftrag("neu", "Nudeln")], [t(3, "Nudeln")], JETZT);
    expect(Object.keys(r.merk)).toEqual(["alt"]);
    expect(r.offen).toHaveLength(1);
  });
  it("Timer ohne id taugt nicht", () => {
    expect(lerneIds({}, [auftrag("a", "Nudeln")], [t(null, "Nudeln")], JETZT).merk).toEqual({});
  });
});

describe("bereinigeMerk: nach Alter, nicht nach Fehlen in der Liste", () => {
  it("behält frische Einträge, auch wenn kein Timer läuft; wirft Einträge über 26 h weg", () => {
    const m = { jung: { id: 1, t: JETZT - 1000 }, grenze: { id: 2, t: JETZT - MERK_MAX_ALTER_MS }, alt: { id: 3, t: JETZT - MERK_MAX_ALTER_MS - 1 } };
    expect(Object.keys(bereinigeMerk(m, JETZT)).sort()).toEqual(["grenze", "jung"]);
  });
  it("der Rand liegt über den 24 Stunden des längsten Timers", () => {
    expect(MERK_MAX_ALTER_MS).toBeGreaterThan(24 * 3600 * 1000);
  });
});

describe("parseMerk", () => {
  it("neues Format; unbrauchbare Einträge fallen weg", () => {
    expect(parseMerk('{"a":{"id":1,"t":5},"b":{"id":"2","t":5},"c":{"id":1.5,"t":5},"d":{"id":1},"e":null}', 99)).toEqual({ a: { id: 1, t: 5 } });
  });
  it("altes Format {schlüssel: id} bleibt gültig und altert ab jetzt", () => {
    expect(parseMerk('{"a":1,"b":"2","c":1.5,"d":-1}', 99)).toEqual({ a: { id: 1, t: 99 } });
  });
  it("kaputter Inhalt ergibt leer", () => {
    for (const raw of [null, "", "{", "[1,2]", "7", '"x"', "null"]) expect(parseMerk(raw)).toEqual({});
  });
});

describe("Ausstehende Aufträge", () => {
  it("parseAusstehend verwirft Müll", () => {
    const gut = auftrag("k", "Nudeln", { vorher: [1, 2] });
    expect(parseAusstehend(JSON.stringify([gut, { ...gut, vorher: ["x"] }, { key: "k" }, 5, null]))).toEqual([gut]);
    for (const raw of [null, "", "{", "{}", "7"]) expect(parseAusstehend(raw)).toEqual([]);
  });
  it("msBisAblauf: Zeit bis der erste Auftrag verfällt", () => {
    expect(msBisAblauf([], 0)).toBeNull();
    expect(msBisAblauf([auftrag("a", "A", { t: 1000 }), auftrag("b", "B", { t: 5000 })], 2000)).toBe(AUSSTEHEND_MS - 1000);
    expect(msBisAblauf([auftrag("a", "A", { t: 1000 })], 1000 + AUSSTEHEND_MS + 5)).toBe(0);
  });
  it("nur innerhalb der Frist von 20 s", () => {
    const l = [auftrag("a", "A", { t: 1000 }), auftrag("b", "B", { t: 1000 + AUSSTEHEND_MS })];
    expect(aktuelleAusstehende(l, 1000 + AUSSTEHEND_MS - 1).map((x) => x.key)).toEqual(["a", "b"]);
    expect(aktuelleAusstehende(l, 1000 + AUSSTEHEND_MS).map((x) => x.key)).toEqual(["b"]);
  });
});

function fakeStorage(start: Record<string, string> = {}) {
  const d = new Map<string, string>(Object.entries(start));
  return { getItem: (k: string) => d.get(k) ?? null, setItem: (k: string, v: string) => void d.set(k, v), d };
}

describe("Speicher mit Rückfall", () => {
  it("schreibt und liest über den localStorage; ein neuer Speicher (Seite neu geöffnet) findet den Stand", () => {
    const st = fakeStorage();
    erzeugeMerkSpeicher(() => st).speichere({ k: { id: 9, t: 5 } });
    expect(erzeugeMerkSpeicher(() => st).lade()).toEqual({ k: { id: 9, t: 5 } });
    erzeugeOffenSpeicher(() => st).speichere([auftrag("k", "Nudeln")]);
    expect(erzeugeOffenSpeicher(() => st).lade()).toEqual([auftrag("k", "Nudeln")]);
    expect(st.d.has(KD_TIMER_MERK_SCHLUESSEL) && st.d.has(KD_TIMER_OFFEN_SCHLUESSEL)).toBe(true);
  });
  it("kaputter Inhalt: kein Absturz, leerer Stand, danach läuft es", () => {
    const st = fakeStorage({ [KD_TIMER_MERK_SCHLUESSEL]: "{kaputt" });
    const sp = erzeugeMerkSpeicher(() => st);
    expect(sp.lade()).toEqual({});
    sp.speichere({ k: { id: 1, t: 1 } });
    expect(sp.lade()).toEqual({ k: { id: 1, t: 1 } });
  });
  it("kein localStorage: Arbeitsspeicher", () => {
    const sp = erzeugeMerkSpeicher(() => null);
    expect(sp.lade()).toEqual({});
    sp.speichere({ k: { id: 2, t: 1 } });
    expect(sp.lade()).toEqual({ k: { id: 2, t: 1 } });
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
    const sp = erzeugeOffenSpeicher(() => wirft);
    expect(sp.lade()).toEqual([]);
    sp.speichere([auftrag("k", "Nudeln")]);
    expect(sp.lade()).toEqual([auftrag("k", "Nudeln")]);
  });
  it("holeStorage selbst wirft: kein Absturz", () => {
    const sp = erzeugeMerkSpeicher(() => {
      throw new Error("kein Zugriff");
    });
    sp.speichere({ k: { id: 4, t: 1 } });
    expect(sp.lade()).toEqual({ k: { id: 4, t: 1 } });
  });
});
