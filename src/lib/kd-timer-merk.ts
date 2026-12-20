/**
 * Welcher Knopf welchen Timer gestellt hat (mise-en-place#368). Reine Logik, kein React.
 *
 * Die Bridge vergibt jedem Timer eine ganze Zahl als `id` und nie wieder dieselbe. Die Seite merkt sich je Knopf
 * (Rezept, Reiter, Schritt, Dauer) die `id`, sobald der Timer in der Liste der Erweiterung steht, und erkennt ihn
 * daran, auch nach dem Verlassen und Wiederöffnen des Rezepts. Der Name taugt nicht dazu: er ist kurz ("Nudeln")
 * und kann in einem anderen Rezept genauso heißen.
 */
import type { LaufenderTimer } from "./kd-timer";

export type TimerMerk = Record<string, number>;
/** Ein abgeschickter Auftrag, dessen Timer noch nicht in der Liste steht. */
export type Ausstehend = { key: string; name: string };

export const KD_TIMER_MERK_SCHLUESSEL = "kd-timer-ids";

/** Schlüssel eines Knopfs. Die Dauer unterscheidet die Knöpfe eines Schritts (findeZeiten liefert jede Dauer nur einmal). */
export function timerSchluessel(rezept: string, reiter: number, schritt: number, sekunden: number): string {
  return JSON.stringify([rezept, reiter, schritt, sekunden]);
}

const normName = (t: string) => t.split(/\s+/).join(" ").trim().toLowerCase();

/** Liest den gespeicherten Text; alles, was nicht {schlüssel: ganze Zahl} ist, fällt weg. */
export function parseMerk(raw: string | null): TimerMerk {
  if (!raw) return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const aus: TimerMerk = {};
  for (const [k, v] of Object.entries(data)) {
    if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) aus[k] = v;
  }
  return aus;
}

/**
 * Trägt für jeden ausstehenden Auftrag die `id` ein, sobald ein Timer mit dem Namen in der Liste steht (ohne
 * Rücksicht auf Groß-/Kleinschreibung). Der Name war frei, also gibt es höchstens einen; eine `id`, die schon einem
 * anderen Knopf gehört, wird nicht noch einmal vergeben. Gibt den neuen Stand und die noch offenen Aufträge zurück.
 */
export function lerneIds(
  merk: TimerMerk,
  ausstehend: Ausstehend[],
  laufend: LaufenderTimer[],
): { merk: TimerMerk; offen: Ausstehend[] } {
  const neu = { ...merk };
  const offen: Ausstehend[] = [];
  for (const a of ausstehend) {
    const vergeben = new Set(Object.values(neu));
    const t = laufend.find((x) => x.id !== null && normName(x.name) === normName(a.name) && !vergeben.has(x.id));
    if (t && t.id !== null) neu[a.key] = t.id;
    else offen.push(a);
  }
  return { merk: neu, offen };
}

/** Wirft Einträge weg, deren Timer nicht mehr in der Liste steht (abgelaufen und gelöscht). */
export function bereinigeMerk(merk: TimerMerk, ids: Iterable<number>): TimerMerk {
  const da = new Set(ids);
  const aus: TimerMerk = {};
  for (const [k, v] of Object.entries(merk)) if (da.has(v)) aus[k] = v;
  return aus;
}

export function gleichMerk(a: TimerMerk, b: TimerMerk): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

export type MerkSpeicher = { lade(): TimerMerk; speichere(merk: TimerMerk): void };

/**
 * Speicher im localStorage mit Rückfall auf den Arbeitsspeicher: fehlt localStorage, wirft es oder ist der Inhalt
 * kaputt, läuft die Seite weiter und merkt sich die Ids, solange sie offen ist.
 */
export function erzeugeMerkSpeicher(holeStorage: () => Pick<Storage, "getItem" | "setItem"> | null = standardStorage): MerkSpeicher {
  let speicher: TimerMerk | null = null;
  return {
    lade() {
      try {
        const raw = holeStorage()?.getItem(KD_TIMER_MERK_SCHLUESSEL) ?? null;
        if (raw !== null) return (speicher = parseMerk(raw));
      } catch {
        /* weiter mit dem Arbeitsspeicher */
      }
      return speicher ?? {};
    },
    speichere(merk) {
      speicher = merk;
      try {
        holeStorage()?.setItem(KD_TIMER_MERK_SCHLUESSEL, JSON.stringify(merk));
      } catch {
        /* voll oder gesperrt: bleibt im Arbeitsspeicher */
      }
    },
  };
}

function standardStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
