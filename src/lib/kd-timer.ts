/**
 * Timer aus dem Schritttext (kuechen-display#49, mise-en-place#347). Reine Logik, kein React.
 *
 * Die Seite erkennt Zeiten im Schritttext per Regex (kein Modell) und bietet pro Zeit einen Knopf an.
 * Gestellt wird per window.postMessage an die eigene Seite; die Rückweg-Erweiterung des Küchen-Displays
 * prüft den Auftrag und gibt ihn an den Küchen-Dienst weiter. Das Protokoll steht in
 * kuechen-display/docs/kiosk-und-gesten.md, Abschnitt „Timer (#49)“.
 */

export const KD_TIMER_QUELLE = "kd-seite";
export const KD_RUECKWEG_QUELLE = "kd-rueckweg";
/** Grenzen des Küchen-Dienstes: 1 s bis 24 h, Name höchstens 40 Zeichen. */
export const KD_TIMER_MAX_S = 86400;
export const KD_TIMER_NAME_MAX = 40;

export type ErkannteZeit = {
  /** Dauer in Sekunden; bei einer Spanne der obere Wert. */
  sekunden: number;
  /** Fundstelle im Text, wie geschrieben ("15–20 Min."). */
  text: string;
};

const NUM = "(?:\\d*½|\\d+(?:[.,]\\d+)?)";
const UNIT = "(?:sekunden?|sek\\.?|minuten?|min\\.?|stunden?|std\\.?|h)";
// Ränder per Lookaround: "Minuten" ja, "Minute3" und "Minimal" nein; "h" nur allein ("1 h", nicht "1 hell").
const VOR = "(?<![\\p{L}\\d.,½])";
const NACH = "(?![\\p{L}\\d])";
const SPANNE = `(?:\\s*(?:[–—-]|bis)\\s*(${NUM}))?`;
// "1 Stunde 30 Minuten", "2 Min. 30 Sek.", "2 Minuten und 30 Sekunden": ein zweiter Teil gehört dazu, wenn
// er die nächstkleinere Einheit trägt (Stunde + Minuten, Minuten + Sekunden); sonst zählt er für sich.
const REST = `(?:\\s*(?:und\\s+)?(\\d+)\\s*(minuten?|min\\.?|sekunden?|sek\\.?)${NACH})?`;
const MUSTER = new RegExp(`${VOR}(${NUM})${SPANNE}\\s*(${UNIT})${NACH}${REST}`, "giu");
const HALBE = new RegExp(`${VOR}(?:eine\\s+)?halbe\\s+(stunde)${NACH}`, "giu");

function zahl(s: string): number {
  if (s.endsWith("½")) return (s.length > 1 ? Number(s.slice(0, -1)) : 0) + 0.5;
  return Number(s.replace(",", "."));
}

function proEinheit(einheit: string): number {
  const e = einheit.toLowerCase();
  if (e.startsWith("s")) return e.startsWith("sek") ? 1 : 3600; // "std." beginnt mit "s"
  if (e.startsWith("m")) return 60;
  return 3600; // stunde, h
}

/**
 * Alle Zeiten im Text in der Reihenfolge des Auftretens. Eine Spanne ("15–20 Minuten", "15 bis 20 Min.")
 * zählt mit dem oberen Wert. Dieselbe Dauer zweimal im Text ergibt nur einen Eintrag. Alles unter einer
 * Sekunde und über 24 Stunden fällt weg.
 */
export function findeZeiten(text: string): ErkannteZeit[] {
  const funde: (ErkannteZeit & { pos: number })[] = [];
  for (const m of text.matchAll(MUSTER)) {
    const [gesamt, von, bis, einheit, restZahl, restEinheit] = m;
    const wert = zahl(bis ?? von);
    let sekunden = wert * proEinheit(einheit);
    const pos = m.index ?? 0;
    if (restZahl && restEinheit) {
      const rest = Number(restZahl) * proEinheit(restEinheit);
      const passt = bis === undefined && proEinheit(einheit) === (restEinheit.toLowerCase().startsWith("m") ? 3600 : 60);
      if (passt) sekunden += rest;
      else funde.push({ sekunden: Math.round(rest), text: gesamt, pos: pos + gesamt.length - 1 });
    }
    funde.push({ sekunden: Math.round(sekunden), text: gesamt, pos });
  }
  for (const m of text.matchAll(HALBE)) {
    const pos = m.index ?? 0;
    // Nicht, wenn die Stelle schon als Zahl erkannt wurde.
    if (!funde.some((f) => pos < f.pos + f.text.length && f.pos < pos + m[0].length)) {
      funde.push({ sekunden: 1800, text: m[0], pos });
    }
  }
  funde.sort((a, b) => a.pos - b.pos);
  const gesehen = new Set<number>();
  const aus: ErkannteZeit[] = [];
  for (const f of funde) {
    if (f.sekunden < 1 || f.sekunden > KD_TIMER_MAX_S || gesehen.has(f.sekunden)) continue;
    gesehen.add(f.sekunden);
    aus.push({ sekunden: f.sekunden, text: f.text });
  }
  return aus;
}

/** "18 min", "1 h", "1 h 30 min", "45 s", "1 min 30 s": kurz, für den Knopf. */
export function dauerKurz(sekunden: number): string {
  const h = Math.floor(sekunden / 3600);
  const min = Math.floor((sekunden % 3600) / 60);
  const s = sekunden % 60;
  return [h ? `${h} h` : "", min ? `${min} min` : "", s ? `${s} s` : ""].filter(Boolean).join(" ");
}

/** Höchstens `n` UTF-16-Einheiten, ohne ein Surrogatpaar zu zerreißen. */
function schneide(t: string, n: number): string {
  let aus = "";
  for (const z of t) {
    if (aus.length + z.length > n) break;
    aus += z;
  }
  return aus;
}

/**
 * Name des Timers: "Schritt n". Davor stehen, soweit Platz ist, der Reitername und der Rezeptname
 * ("Gulasch · Sauce · Schritt 3"). Der Küchen-Dienst führt Timer nach Namen; ohne Rezeptnamen ersetzte
 * "Schritt 3" eines anderen Rezepts den laufenden Timer, ohne Reitername tat es der zweite Reiter.
 * Hat ein Schritt mehrere Zeiten, heißt die k-te ab der zweiten "Schritt n (k)". Höchstens 40 Zeichen:
 * gekürzt wird zuerst der Rezeptname (mit "…", fällt ganz weg, wenn kaum Platz bleibt), dann der Reitername.
 */
export function timerName(
  schritt: number,
  opts: { rezept?: string; reiter?: string; laufend?: number } = {},
): string {
  const ende = `Schritt ${schritt}${opts.laufend && opts.laufend > 1 ? ` (${opts.laufend})` : ""}`;
  const kuerze = (t: string, platz: number) =>
    t.length > platz ? `${schneide(t, platz - 1).trimEnd()}…` : t;
  // Leerraum zu einem Leerzeichen: Küchen-Dienst und Bridge tun es auch, sonst passt der Name nie zum laufenden Timer.
  const glatt = (t?: string) => (t ? t.split(/\s+/).join(" ").trim() : "");
  let name = ende.slice(0, KD_TIMER_NAME_MAX);
  const reiter = glatt(opts.reiter);
  if (reiter) {
    const platz = KD_TIMER_NAME_MAX - ende.length - 3;
    if (platz >= 1) name = `${kuerze(reiter, platz)} · ${ende}`;
  }
  const rezept = glatt(opts.rezept);
  if (rezept) {
    const platz = KD_TIMER_NAME_MAX - name.length - 3;
    if (platz >= 2) name = `${kuerze(rezept, platz)} · ${name}`;
  }
  return name;
}

export type TimerAuftrag = {
  quelle: typeof KD_TIMER_QUELLE;
  art: "timer_stellen";
  id: string;
  name: string;
  sekunden: number;
};

export function timerAuftrag(id: string, name: string, sekunden: number): TimerAuftrag {
  return { quelle: KD_TIMER_QUELLE, art: "timer_stellen", id, name: name.slice(0, KD_TIMER_NAME_MAX), sekunden };
}

/** Ein laufender Timer aus der Meldung `timer` der Erweiterung (Stand aus /lage). */
export type LaufenderTimer = { name: string; text: string; klingelt: boolean };

export type RueckwegNachricht =
  | { art: "bereit" }
  | { art: "timer"; timer: LaufenderTimer[] }
  | { art: "timer_antwort"; id: string; ok: boolean; fehler?: string };

/** Liest eine Nachricht der Erweiterung; alles, was nicht genau dem Vertrag entspricht, ist null. */
export function parseRueckweg(data: unknown): RueckwegNachricht | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.quelle !== KD_RUECKWEG_QUELLE) return null;
  if (d.art === "bereit" && d.timer === true) return { art: "bereit" };
  if (d.art === "timer" && Array.isArray(d.timer)) {
    const timer: LaufenderTimer[] = [];
    for (const t of d.timer) {
      if (!t || typeof t !== "object") continue;
      const x = t as Record<string, unknown>;
      if (typeof x.name !== "string") continue;
      timer.push({ name: x.name, text: typeof x.text === "string" ? x.text : "", klingelt: x.klingelt === true });
    }
    return { art: "timer", timer };
  }
  if (d.art === "timer_antwort" && typeof d.id === "string" && typeof d.ok === "boolean") {
    return { art: "timer_antwort", id: d.id, ok: d.ok, ...(typeof d.fehler === "string" ? { fehler: d.fehler } : {}) };
  }
  return null;
}
