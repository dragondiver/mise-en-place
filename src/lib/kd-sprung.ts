/**
 * Rückweg zum Küchen-Display (kuechen-display#142): Die Seite meldet ihren Stand an einem
 * Element mit `data-kd-stand` und nimmt Sprünge per window.postMessage an. Reine Logik,
 * kein React.
 */

export const KD_QUELLE = "kd-rueckweg";

export type KdSprung =
  | { befehl: "schritt"; nummer: number }
  | { befehl: "um"; anzahl: number }
  /** Reiter n (ab 1), optional mit Schritt m (ab 1) darin. */
  | { befehl: "reiter"; reiter: number; nummer?: number };

const positiv = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 1;

/** Liest eine Nachricht; alles, was nicht genau dem Vertrag entspricht, ist null. */
export function parseSprung(data: unknown): KdSprung | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.quelle !== KD_QUELLE) return null;
  if (d.befehl === "schritt" && typeof d.nummer === "number" && Number.isInteger(d.nummer) && d.nummer >= 1) {
    return { befehl: "schritt", nummer: d.nummer };
  }
  if (d.befehl === "um" && typeof d.anzahl === "number" && Number.isInteger(d.anzahl) && d.anzahl !== 0) {
    return { befehl: "um", anzahl: d.anzahl };
  }
  if (d.befehl === "reiter" && positiv(d.reiter) && (d.nummer === undefined || positiv(d.nummer))) {
    return d.nummer === undefined
      ? { befehl: "reiter", reiter: d.reiter }
      : { befehl: "reiter", reiter: d.reiter, nummer: d.nummer };
  }
  return null;
}

/**
 * Ziel des Befehls "reiter": Reiterindex und, falls `nummer` gesetzt ist, Schrittindex darin
 * (0-basiert); null, wenn Reiter oder Schritt außerhalb liegen. `schritte` sind die
 * Schrittzahlen aller Reiter in Reihenfolge.
 */
export function zielReiter(sprung: KdSprung, schritte: number[]): { reiter: number; schritt: number | null } | null {
  if (sprung.befehl !== "reiter") return null;
  const reiter = sprung.reiter - 1;
  if (reiter >= schritte.length) return null;
  if (sprung.nummer === undefined) return { reiter, schritt: null };
  return sprung.nummer <= schritte[reiter] ? { reiter, schritt: sprung.nummer - 1 } : null;
}

/**
 * Zielschritt (0-basiert) im offenen Reiter; null, wenn das Ziel außerhalb liegt.
 * `aktuell` ist der Schritt, von dem aus "um" zählt. Auf der Übersicht ist es -1:
 * "um k" ergibt dort Schritt k.
 */
export function zielIndex(sprung: KdSprung, aktuell: number, schritte: number): number | null {
  if (sprung.befehl === "reiter") return null;
  const ziel = sprung.befehl === "schritt" ? sprung.nummer - 1 : aktuell + sprung.anzahl;
  return ziel >= 0 && ziel < schritte ? ziel : null;
}

/** Schritt aus ?schritt= (1-basiert) als Index im ersten Reiter; sonst null. */
export function parseSchrittParam(raw: string | null | undefined, schritte: number): number | null {
  if (raw == null || !/^\d{1,4}$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return n >= 1 && n <= schritte ? n - 1 : null;
}

/** Reiter aus ?reiter= (1-basiert) als Index; sonst null. */
export function parseReiterParam(raw: string | null | undefined, reiter: number): number | null {
  return parseSchrittParam(raw, reiter);
}

export type KdReiterEintrag = { name: string; schritte: number };

export type KdStandAttribute = Record<`data-kd-${string}`, string | number>;

/** `data-kd-reiterliste` (JSON aller Reiter); nur, wenn die Ansicht Reiter zeigt. */
function reiterliste(reiter: KdReiterEintrag[] | null | undefined): KdStandAttribute {
  return reiter && reiter.length > 0
    ? { "data-kd-reiterliste": JSON.stringify(reiter.map((r) => ({ name: r.name, schritte: r.schritte }))) }
    : {};
}

/** `reiter` nur setzen, wenn die Übersicht Reiter zeigt; dann steht der erste Reiter in `data-kd-reiter`. */
export function standUebersicht(schritte: number | null, reiter?: KdReiterEintrag[] | null): KdStandAttribute {
  return {
    "data-kd-stand": "",
    "data-kd-ansicht": "uebersicht",
    ...(schritte != null ? { "data-kd-schritte": schritte } : {}),
    ...(reiter && reiter.length > 0 ? { "data-kd-reiter": reiter[0].name } : {}),
    ...reiterliste(reiter),
  };
}

export function standSchritt(s: {
  schritt: number;
  schritte: number;
  seite: number;
  seiten: number;
  reiter: string;
  reiterliste?: KdReiterEintrag[] | null;
}): KdStandAttribute {
  return {
    "data-kd-stand": "",
    "data-kd-ansicht": "schritt",
    "data-kd-schritt": s.schritt,
    "data-kd-schritte": s.schritte,
    "data-kd-seite": s.seite,
    "data-kd-seiten": s.seiten,
    "data-kd-reiter": s.reiter,
    ...reiterliste(s.reiterliste),
  };
}
