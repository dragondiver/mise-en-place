"use client";

import { useTranslations } from "next-intl";
import { dauerKurz, findeZeitenPos, timerKurzname, type LaufenderTimer } from "@/lib/kd-timer";
import { timerSchluessel, type TimerMerk } from "@/lib/kd-timer-merk";
import styles from "../../kd.module.css";

/** Mehr als drei Knöpfe passen nicht in den Kopf des Schritts. */
const MAX_KNOEPFE = 3;

type Props = {
  /** Ganzer Schritttext, nicht nur die angezeigte Seite. */
  text: string;
  /** Nummer des Schritts, wie angezeigt (ab 1). */
  schritt: number;
  /** Rezept-Id und Reiter (ab 0): zusammen mit Schritt und Dauer der Schlüssel des Knopfs. */
  rezeptId: string;
  reiterIndex: number;
  /** Rezeptname; Rückfall für den Timernamen, wenn im Satz keine Zutat steht. */
  rezept?: string;
  /** Zutatennamen des offenen Reiters und die gespeicherte Zuordnung dieses Schritts. */
  zutaten?: string[];
  zugeordnet?: number[] | null;
  /** Erst nach der Meldung "bereit" der Rückweg-Erweiterung; ohne sie kein Knopf. */
  bereit: boolean;
  laufend: LaufenderTimer[];
  /** Knopf-Schlüssel -> Timer-Id (mit Zeitpunkt), gemerkt von der Seite. */
  merk: TimerMerk;
  /** Schlüssel der Knöpfe, deren Auftrag abgeschickt ist, der Timer aber noch nicht in der Liste steht. */
  ausstehend: string[];
  /** Schlüssel des Knopfs, dessen Auftrag zuletzt abgelehnt wurde. */
  fehlerKey: string | null;
  /** Gibt den Wunschnamen weiter; die Seite macht daraus einen freien Namen. */
  onStart: (wunschname: string, sekunden: number, key: string) => void;
};

export function StepTimers({
  text,
  schritt,
  rezeptId,
  reiterIndex,
  rezept,
  zutaten = [],
  zugeordnet,
  bereit,
  laufend,
  merk,
  ausstehend,
  fehlerKey,
  onStart,
}: Props) {
  const t = useTranslations("kd");
  if (!bereit) return null;
  const zeiten = findeZeitenPos(text).slice(0, MAX_KNOEPFE);
  if (zeiten.length === 0) return null;
  return (
    <div className={styles.timer} data-testid="kd-timer">
      {zeiten.map((z) => {
        const key = timerSchluessel(rezeptId, reiterIndex, schritt, z.sekunden);
        const id = merk[key]?.id;
        const lauf = id === undefined ? undefined : laufend.find((x) => x.id === id);
        const wartet = !lauf && ausstehend.includes(key);
        const fehler = fehlerKey === key && !lauf && !wartet;
        return (
          <button
            key={z.sekunden}
            type="button"
            className={styles.timerKnopf}
            data-laeuft={lauf ? (lauf.klingelt ? "fertig" : "ja") : wartet ? "ja" : "nein"}
            data-fehler={fehler ? "ja" : "nein"}
            data-testid="kd-timer-knopf"
            aria-disabled={lauf || wartet ? true : undefined}
            // Zeiger-Ereignisse bleiben am Knopf, sonst zählt der Tipp als Weiterblättern.
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={() => {
              if (lauf || wartet) return;
              onStart(timerKurzname({ text, zeit: z, zutaten, zugeordnet, rezept }).name, z.sekunden, key);
            }}
          >
            {lauf
              ? lauf.text || t("timerLaeuft")
              : wartet
                ? t("timerLaeuft")
                : fehler
                  ? t("timerFehler")
                  : t("timerStart", { dauer: dauerKurz(z.sekunden) })}
          </button>
        );
      })}
    </div>
  );
}
