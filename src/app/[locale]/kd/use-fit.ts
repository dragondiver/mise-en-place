import { useLayoutEffect, useRef, useState } from "react";

const DESIGN_WIDTH = 1280;
const DESIGN_HEIGHT = 800;
/** Ab diesem Anteil der Sollhöhe (bei voller Breite) gilt das Fenster als "deutlich niedriger". */
const SHORT_RATIO = 0.85;

/**
 * Passt die feste Fläche 1280 × 800 in das Fenster ein (wie die Koch-Ansicht).
 *
 * Mit `keepWidthWhenShort` (Auswahl mit Suchfeld) wird das Fenster nicht nach der Höhe
 * verkleinert, wenn es deutlich niedriger ist als 800/1280 seiner Breite, etwa weil am Pi die
 * Bildschirmtastatur aufklappt (1280 × 484): Die Fläche bleibt in voller Breite (Skalierung 1),
 * sitzt oben, und ihre Höhe folgt dem sichtbaren Fenster. `height` ist dann die Höhe der
 * Fläche in Design-Pixeln, sonst undefined.
 */
export function useFit({ keepWidthWhenShort = false }: { keepWidthWhenShort?: boolean } = {}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ scale: number; x: number; y: number; height?: number }>({ scale: 1, x: 0, y: 0 });

  useLayoutEffect(() => {
    function measure() {
      const w = stageRef.current?.clientWidth ?? window.innerWidth;
      const h = stageRef.current?.clientHeight ?? window.innerHeight;
      const byWidth = w / DESIGN_WIDTH;
      if (keepWidthWhenShort && h < DESIGN_HEIGHT * byWidth * SHORT_RATIO) {
        setFit({ scale: byWidth, x: 0, y: 0, height: h / byWidth });
        return;
      }
      const s = Math.min(byWidth, h / DESIGN_HEIGHT);
      setFit({ scale: s, x: (w - DESIGN_WIDTH * s) / 2, y: (h - DESIGN_HEIGHT * s) / 2 });
    }
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [keepWidthWhenShort]);

  return {
    stageRef,
    scale: fit.scale,
    /** Höhe der Fläche in Design-Pixeln, wenn sie dem niedrigen Fenster folgt; sonst undefined (800). */
    height: fit.height,
    transform: `translate(${fit.x}px, ${fit.y}px) scale(${fit.scale})`,
  };
}
