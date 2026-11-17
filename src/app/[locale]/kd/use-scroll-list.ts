import { useCallback, useEffect, useRef, useState } from "react";

const DRAG_MIN_PX = 10;

export type ScrollBar = { top: number; height: number };

/**
 * Eine senkrecht rollende Liste fürs Küchen-Display (Fläche 1280 × 800, per transform eingepasst).
 *
 * - Auf dem Pi kommt das Wischen als Pointer-/Maus-Ziehen an, und Chromium rollt die Liste dann
 *   nicht selbst (gemessen am Display, 15.11.2026). Deshalb rollt dieser Hook sie nach dem Finger.
 *   Vorbild: kuechen-display `pi/kiosk/index.html`. Der Fingerweg wird durch die Skalierung der
 *   Fläche geteilt. Echte Touch-Ereignisse und das Mausrad bleiben beim Browser (pointerType
 *   "touch" lässt der Hook in Ruhe; kommt pointercancel, hält er sich raus).
 * - Ein Zug über 10 px ist kein Tipp: Der Klick danach wird verschluckt, damit eine Zeile nicht
 *   öffnet, wenn man nur gerollt hat.
 * - Liefert außerdem den Laufbalken (Lage und Höhe in Pixeln der Liste) und ruft `onMeasure` nach
 *   jedem Messen auf.
 */
export function useScrollList<T extends HTMLElement>(onMeasure?: (el: T) => void, onContent?: (el: T) => void) {
  const elRef = useRef<T | null>(null);
  const [bar, setBar] = useState<ScrollBar | null>(null);
  const measureRef = useRef(onMeasure);
  const contentRef = useRef(onContent);
  useEffect(() => {
    measureRef.current = onMeasure;
    contentRef.current = onContent;
  });

  const measure = useCallback(() => {
    const el = elRef.current;
    if (!el) return;
    if (el.scrollHeight <= el.clientHeight + 1) {
      setBar((prev) => (prev === null ? prev : null));
    } else {
      const top = (el.clientHeight * el.scrollTop) / el.scrollHeight;
      const height = (el.clientHeight * el.clientHeight) / el.scrollHeight;
      setBar((prev) => (prev && prev.top === top && prev.height === height ? prev : { top, height }));
    }
    measureRef.current?.(el);
  }, []);

  const ref = useCallback(
    (el: T | null) => {
      elRef.current = el;
      if (!el) return;

      let drag: { y: number; x: number; top: number; scale: number; rolling: boolean } | null = null;
      let moved = false;

      function end() {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        if (drag?.rolling) el!.style.scrollSnapType = "";
        drag = null;
      }
      function onMove(e: PointerEvent) {
        if (!drag) return;
        const dy = (e.clientY - drag.y) / drag.scale;
        const dx = (e.clientX - drag.x) / drag.scale;
        if (!drag.rolling && Math.abs(dy) > DRAG_MIN_PX && Math.abs(dy) > Math.abs(dx)) {
          drag.rolling = true;
          moved = true;
          el!.style.scrollSnapType = "none"; // während des Ziehens nicht einrasten
        }
        if (drag.rolling) el!.scrollTop = drag.top - dy;
      }
      function onUp() {
        end();
        // Der Klick nach einem Zug kommt direkt nach pointerup. Danach (auch wenn der Zug außerhalb der Liste
        // endete und gar kein Klick auf die Liste kam) gilt wieder jeder Tipp.
        setTimeout(() => {
          moved = false;
        }, 0);
      }
      function onCancel() {
        // Der Browser rollt selbst (echtes Touch-Rollen): raushalten.
        moved = false;
        end();
      }
      function onDown(e: PointerEvent) {
        moved = false; // vor jedem Return: ein neuer Tipp ist nie der Rest eines alten Zugs
        if (e.pointerType === "touch" || e.button !== 0) return;
        const rect = el!.getBoundingClientRect();
        const scale = el!.offsetWidth > 0 ? rect.width / el!.offsetWidth : 1;
        drag = { y: e.clientY, x: e.clientX, top: el!.scrollTop, scale: scale || 1, rolling: false };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onCancel);
      }
      // Nach einem Zug soll der Klick auf die Zeile nicht durchkommen.
      function onClickCapture(e: MouseEvent) {
        if (moved) {
          e.stopPropagation();
          e.preventDefault();
          moved = false;
        }
      }
      // Links und Bilder lassen sich sonst mit der Maus "herausziehen" und brechen das Ziehen ab.
      function onDragStart(e: Event) {
        e.preventDefault();
      }

      el.addEventListener("pointerdown", onDown);
      el.addEventListener("click", onClickCapture, true);
      el.addEventListener("dragstart", onDragStart);
      el.addEventListener("scroll", measure, { passive: true });
      // Inhalt oder Größe geändert (nicht beim Rollen): messen und `onContent` rufen.
      // Erst ausrichten (ändert Umbruch und Zeilenhöhen), dann messen: Laufbalken, "+ N weitere" und die
      // Verläufe rechnen sonst mit den alten Maßen.
      const content = () => {
        contentRef.current?.(el);
        measure();
      };
      const ro = new ResizeObserver(content);
      ro.observe(el);
      const mo = new MutationObserver(content);
      mo.observe(el, { childList: true, subtree: true, characterData: true });
      content();
      // Die Breite der Mengen hängt von der Schrift ab: nach dem Laden (und bei jedem späteren Laden) neu.
      document.fonts?.ready.then(content);
      document.fonts?.addEventListener?.("loadingdone", content);

      return () => {
        document.fonts?.removeEventListener?.("loadingdone", content);
        end();
        el.removeEventListener("pointerdown", onDown);
        el.removeEventListener("click", onClickCapture, true);
        el.removeEventListener("dragstart", onDragStart);
        el.removeEventListener("scroll", measure);
        ro.disconnect();
        mo.disconnect();
        if (elRef.current === el) elRef.current = null;
      };
    },
    [measure]
  );

  /** Zurück nach oben (neue Liste, neuer Schritt). */
  const resetScroll = useCallback(() => {
    if (elRef.current) elRef.current.scrollTop = 0;
  }, []);
  /** Eine Listenhöhe vor (1) oder zurück (-1), wie Elektra es mit Pfeil runter und hoch auslöst. */
  const scrollPage = useCallback((direction: 1 | -1) => {
    const el = elRef.current;
    if (!el) return false;
    el.scrollBy({ top: direction * el.clientHeight, behavior: "instant" });
    return true;
  }, []);

  return { ref, bar, measure, resetScroll, scrollPage };
}
