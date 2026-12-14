/**
 * Rückweg zum Küchen-Display (kuechen-display#142): Die Seite meldet ihren Stand an einem
 * Element mit `data-kd-stand` und nimmt Sprünge per window.postMessage an. Reine Logik,
 * kein React.
 */

export const KD_QUELLE = "kd-rueckweg";

export type KdSprung = { befehl: "schritt"; nummer: number } | { befehl: "um"; anzahl: number };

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
  return null;
}

/**
 * Zielschritt (0-basiert) im offenen Reiter; null, wenn das Ziel außerhalb liegt.
 * `aktuell` ist der Schritt, von dem aus "um" zählt. Auf der Übersicht ist es -1:
 * "um k" ergibt dort Schritt k.
 */
export function zielIndex(sprung: KdSprung, aktuell: number, schritte: number): number | null {
  const ziel = sprung.befehl === "schritt" ? sprung.nummer - 1 : aktuell + sprung.anzahl;
  return ziel >= 0 && ziel < schritte ? ziel : null;
}

/** Schritt aus ?schritt= (1-basiert) als Index im ersten Reiter; sonst null. */
export function parseSchrittParam(raw: string | null | undefined, schritte: number): number | null {
  if (raw == null || !/^\d{1,4}$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return n >= 1 && n <= schritte ? n - 1 : null;
}

export type KdStandAttribute = Record<`data-kd-${string}`, string | number>;

export function standUebersicht(schritte: number | null): KdStandAttribute {
  return { "data-kd-stand": "", "data-kd-ansicht": "uebersicht", ...(schritte != null ? { "data-kd-schritte": schritte } : {}) };
}

export function standSchritt(s: {
  schritt: number;
  schritte: number;
  seite: number;
  seiten: number;
  reiter: string;
}): KdStandAttribute {
  return {
    "data-kd-stand": "",
    "data-kd-ansicht": "schritt",
    "data-kd-schritt": s.schritt,
    "data-kd-schritte": s.schritte,
    "data-kd-seite": s.seite,
    "data-kd-seiten": s.seiten,
    "data-kd-reiter": s.reiter,
  };
}
