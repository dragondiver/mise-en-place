"use client";

import { useTranslations } from "next-intl";
import { dauerKurz, findeZeiten, timerName, type LaufenderTimer } from "@/lib/kd-timer";
import styles from "../../kd.module.css";

/** Mehr als drei Knöpfe passen nicht in den Kopf des Schritts. */
const MAX_KNOEPFE = 3;

type Props = {
  /** Ganzer Schritttext, nicht nur die angezeigte Seite. */
  text: string;
  /** Nummer des Schritts, wie angezeigt (ab 1). */
  schritt: number;
  /** Rezeptname; gehört in den Timernamen, weil Timer nach Namen laufen und Rezepte sonst kollidieren. */
  rezept?: string;
  /** Reitername, nur wenn die Ansicht Reiter zeigt. */
  reiter?: string;
  /** Erst nach der Meldung "bereit" der Rückweg-Erweiterung; ohne sie kein Knopf. */
  bereit: boolean;
  laufend: LaufenderTimer[];
  /** Name des Timers, dessen Auftrag zuletzt abgelehnt wurde. */
  fehlerName: string | null;
  onStart: (name: string, sekunden: number) => void;
};

export function StepTimers({ text, schritt, rezept, reiter, bereit, laufend, fehlerName, onStart }: Props) {
  const t = useTranslations("kd");
  if (!bereit) return null;
  const zeiten = findeZeiten(text).slice(0, MAX_KNOEPFE);
  if (zeiten.length === 0) return null;
  return (
    <div className={styles.timer} data-testid="kd-timer">
      {zeiten.map((z, i) => {
        const name = timerName(schritt, { rezept, reiter, laufend: i + 1 });
        const lauf = laufend.find((x) => x.name === name);
        const fehler = fehlerName === name && !lauf;
        return (
          <button
            key={z.sekunden}
            type="button"
            className={styles.timerKnopf}
            data-laeuft={lauf ? (lauf.klingelt ? "fertig" : "ja") : "nein"}
            data-fehler={fehler ? "ja" : "nein"}
            data-testid="kd-timer-knopf"
            aria-disabled={lauf ? true : undefined}
            // Zeiger-Ereignisse bleiben am Knopf, sonst zählt der Tipp als Weiterblättern.
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={() => {
              if (!lauf) onStart(name, z.sekunden);
            }}
          >
            {lauf ? lauf.text || t("timerLaeuft") : fehler ? t("timerFehler") : t("timerStart", { dauer: dauerKurz(z.sekunden) })}
          </button>
        );
      })}
    </div>
  );
}
