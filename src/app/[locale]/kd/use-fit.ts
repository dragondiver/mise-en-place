import { useLayoutEffect, useRef, useState } from "react";

const DESIGN_WIDTH = 1280;
const DESIGN_HEIGHT = 800;

/** Passt die feste Fläche 1280 × 800 in das Fenster ein (wie die Koch-Ansicht). */
export function useFit() {
  const stageRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 1, x: 0, y: 0 });

  useLayoutEffect(() => {
    function measure() {
      const w = stageRef.current?.clientWidth ?? window.innerWidth;
      const h = stageRef.current?.clientHeight ?? window.innerHeight;
      const s = Math.min(w / DESIGN_WIDTH, h / DESIGN_HEIGHT);
      setFit({ scale: s, x: (w - DESIGN_WIDTH * s) / 2, y: (h - DESIGN_HEIGHT * s) / 2 });
    }
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  return { stageRef, scale: fit.scale, transform: `translate(${fit.x}px, ${fit.y}px) scale(${fit.scale})` };
}
