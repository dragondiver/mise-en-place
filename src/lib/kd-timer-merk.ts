/**
 * Welcher Knopf welchen Timer gestellt hat (mise-en-place#368). Reine Logik, kein React.
 *
 * Die Bridge vergibt jedem Timer eine ganze Zahl als `id` und nie wieder dieselbe. Die Seite merkt sich je Knopf
 * (Rezept, Reiter, Schritt, Dauer) die `id`, sobald der Timer in der Liste der Erweiterung steht, und erkennt ihn
 * daran, auch nach dem Verlassen und Wiederöffnen des Rezepts. Der Name taugt nicht dazu: er ist kurz ("Nudeln")
 * und kann in einem anderen Rezept genauso heißen.
 *
 * Gemerkte Ids werden nach Alter gelöscht, nicht weil sie in einer Liste fehlen: Die Liste ist auch mal leer, wenn
 * der Küchen-Dienst neu gestartet ist und die Bridge ihren Stand noch nicht geschickt hat. Eine veraltete id schadet
 * nicht, weil Ids nie wieder vergeben werden.
 */
import type { LaufenderTimer } from "./kd-timer";

/** Eintrag je Knopf: die id und wann sie gemerkt wurde (ms). */
export type MerkEintrag = { id: number; t: number };
export type TimerMerk = Record<string, MerkEintrag>;
/** Ein abgeschickter Auftrag, dessen Timer noch nicht in der Liste steht. Wird gespeichert, damit ein Seitenwechsel ihn nicht verliert. */
export type Ausstehend = {
  auftrag: string;
  key: string;
  name: string;
  /** Zeitpunkt des Auftrags (ms). */
  t: number;
  /** Ids, die vor dem Auftrag schon in der Liste standen: keine davon gehört zum neuen Timer. */
  vorher: number[];
};

export const KD_TIMER_MERK_SCHLUESSEL = "kd-timer-ids";
export const KD_TIMER_OFFEN_SCHLUESSEL = "kd-timer-offen";
/** So lange darf eine Liste nach dem Auftrag brauchen, bis der Timer darin auftaucht. */
export const AUSSTEHEND_MS = 20_000;
/** Längster Timer 24 h plus Rand: danach läuft garantiert nichts mehr unter dieser id. */
export const MERK_MAX_ALTER_MS = 26 * 3600 * 1000;

/** Schlüssel eines Knopfs. Die Dauer unterscheidet die Knöpfe eines Schritts (findeZeiten liefert jede Dauer nur einmal). */
export function timerSchluessel(rezept: string, reiter: number, schritt: number, sekunden: number): string {
  return JSON.stringify([rezept, reiter, schritt, sekunden]);
}

const normName = (t: string) => t.split(/\s+/).join(" ").trim().toLowerCase();
const istId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const istZeit = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function parseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Liest den gespeicherten Text. Alles, was nicht passt, fällt weg. Das ältere Format {schlüssel: id} (ohne Zeit)
 * bleibt gültig: die Zeit ist dann `jetzt`, der Eintrag altert ab dem ersten Lesen.
 */
export function parseMerk(raw: string | null, jetzt: number = Date.now()): TimerMerk {
  const data = parseJson(raw);
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const aus: TimerMerk = {};
  for (const [k, v] of Object.entries(data)) {
    if (istId(v)) aus[k] = { id: v, t: jetzt };
    else if (v && typeof v === "object" && istId((v as MerkEintrag).id) && istZeit((v as MerkEintrag).t)) {
      aus[k] = { id: (v as MerkEintrag).id, t: (v as MerkEintrag).t };
    }
  }
  return aus;
}

export function parseAusstehend(raw: string | null): Ausstehend[] {
  const data = parseJson(raw);
  if (!Array.isArray(data)) return [];
  const aus: Ausstehend[] = [];
  for (const x of data) {
    if (!x || typeof x !== "object") continue;
    const a = x as Record<string, unknown>;
    if (typeof a.auftrag !== "string" || typeof a.key !== "string" || typeof a.name !== "string" || !istZeit(a.t)) continue;
    if (!Array.isArray(a.vorher) || !a.vorher.every(istId)) continue;
    aus.push({ auftrag: a.auftrag, key: a.key, name: a.name, t: a.t, vorher: a.vorher });
  }
  return aus;
}

/** Aufträge, die noch in der Frist liegen. */
export function aktuelleAusstehende(liste: Ausstehend[], jetzt: number): Ausstehend[] {
  return liste.filter((a) => a.t + AUSSTEHEND_MS > jetzt && a.t <= jetzt + AUSSTEHEND_MS);
}

/** Millisekunden, bis der erste Auftrag der Liste verfällt; null, wenn die Liste leer ist. */
export function msBisAblauf(liste: Ausstehend[], jetzt: number): number | null {
  if (liste.length === 0) return null;
  return Math.max(0, Math.min(...liste.map((a) => a.t + AUSSTEHEND_MS)) - jetzt);
}

/**
 * Trägt für jeden ausstehenden Auftrag die `id` ein, sobald ein Timer mit dem Namen in der Liste steht (ohne
 * Rücksicht auf Groß-/Kleinschreibung) und seine id vor dem Auftrag noch nicht in der Liste war. Eine `id`, die
 * schon einem anderen Knopf gehört, wird nicht noch einmal vergeben. Gibt den neuen Stand und die noch offenen
 * Aufträge zurück.
 */
export function lerneIds(
  merk: TimerMerk,
  ausstehend: Ausstehend[],
  laufend: LaufenderTimer[],
  jetzt: number,
): { merk: TimerMerk; offen: Ausstehend[] } {
  const neu = { ...merk };
  const offen: Ausstehend[] = [];
  for (const a of ausstehend) {
    const vergeben = new Set(Object.values(neu).map((e) => e.id));
    const t = laufend.find(
      (x) => x.id !== null && normName(x.name) === normName(a.name) && !a.vorher.includes(x.id) && !vergeben.has(x.id),
    );
    if (t && t.id !== null) neu[a.key] = { id: t.id, t: jetzt };
    else offen.push(a);
  }
  return { merk: neu, offen };
}

/** Wirft Einträge weg, die älter sind als der längste mögliche Timer (nicht: die nicht in der Liste stehen). */
export function bereinigeMerk(merk: TimerMerk, jetzt: number): TimerMerk {
  const aus: TimerMerk = {};
  for (const [k, v] of Object.entries(merk)) if (jetzt - v.t <= MERK_MAX_ALTER_MS) aus[k] = v;
  return aus;
}

export function gleichMerk(a: TimerMerk, b: TimerMerk): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => b[k] && a[k].id === b[k].id && a[k].t === b[k].t);
}

export type KleinerSpeicher<T> = { lade(): T; speichere(wert: T): void };

/**
 * Speicher im localStorage mit Rückfall auf den Arbeitsspeicher: fehlt localStorage, wirft es oder ist der Inhalt
 * kaputt, läuft die Seite weiter und merkt sich den Stand, solange sie offen ist.
 */
export function erzeugeSpeicher<T>(
  schluessel: string,
  parse: (raw: string | null) => T,
  leer: T,
  holeStorage: () => Pick<Storage, "getItem" | "setItem"> | null = standardStorage,
): KleinerSpeicher<T> {
  let speicher: T | null = null;
  return {
    lade() {
      try {
        const raw = holeStorage()?.getItem(schluessel) ?? null;
        if (raw !== null) return (speicher = parse(raw));
      } catch {
        /* weiter mit dem Arbeitsspeicher */
      }
      return speicher ?? leer;
    },
    speichere(wert) {
      speicher = wert;
      try {
        holeStorage()?.setItem(schluessel, JSON.stringify(wert));
      } catch {
        /* voll oder gesperrt: bleibt im Arbeitsspeicher */
      }
    },
  };
}

export const erzeugeMerkSpeicher = (holeStorage?: Parameters<typeof erzeugeSpeicher>[3]): KleinerSpeicher<TimerMerk> =>
  erzeugeSpeicher<TimerMerk>(KD_TIMER_MERK_SCHLUESSEL, (r) => parseMerk(r), {}, holeStorage);
export const erzeugeOffenSpeicher = (holeStorage?: Parameters<typeof erzeugeSpeicher>[3]): KleinerSpeicher<Ausstehend[]> =>
  erzeugeSpeicher<Ausstehend[]>(KD_TIMER_OFFEN_SCHLUESSEL, parseAusstehend, [], holeStorage);

function standardStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
