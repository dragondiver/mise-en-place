"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

const LINES = 2;
const LINE_HEIGHT = 1.2;
const SHRINK = 0.88;

/**
 * Titel, höchstens zwei Zeilen. Passt er in der Schrift der Klasse nicht, wird er eine Stufe
 * kleiner (88 %); passt er auch dann nicht, endet er sauber mit "…". Nichts wird halb sichtbar:
 * Die Höhe ist genau zwei Zeilen der jeweiligen Schrift.
 */
export function FitTitle({ text, className, ...rest }: { text: string; className?: string } & React.HTMLAttributes<HTMLElement>) {
  const ref = useRef<HTMLSpanElement>(null);
  const [fontsTick, setFontsTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const again = () => {
      if (alive) setFontsTick((n) => n + 1);
    };
    document.fonts?.ready.then(again);
    document.fonts?.addEventListener?.("loadingdone", again);
    return () => {
      alive = false;
      document.fonts?.removeEventListener?.("loadingdone", again);
    };
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.fontSize = "";
    el.style.display = "block";
    el.style.overflow = "hidden";
    el.style.setProperty("-webkit-line-clamp", "unset");
    el.style.lineHeight = String(LINE_HEIGHT);
    const base = parseFloat(getComputedStyle(el).fontSize);
    const sizes = [base, Math.round(base * SHRINK)];
    let fitted = false;
    for (const size of sizes) {
      el.style.fontSize = `${size}px`;
      el.style.maxHeight = `${size * LINE_HEIGHT * LINES}px`;
      if (el.scrollHeight <= el.clientHeight + 1) {
        fitted = true;
        break;
      }
    }
    if (!fitted) {
      // Auch kleiner zu lang: zwei Zeilen, dann "…".
      el.style.display = "-webkit-box";
      el.style.setProperty("-webkit-box-orient", "vertical");
      el.style.setProperty("-webkit-line-clamp", String(LINES));
    }
  }, [text, className, fontsTick]);

  return (
    <span ref={ref} className={className} {...rest}>
      {text}
    </span>
  );
}
