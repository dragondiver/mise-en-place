"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useWakeLock } from "@/hooks/useWakeLock";
import {
  buildCookView,
  neededIngredients,
  sortIngredientsForStep,
  type CookRecipeInput,
} from "@/lib/cook-view";
import { storedStepsForTab } from "@/lib/step-ingredients";
import { buildResume, clearResume, loadResume, saveResume, startServings, startState } from "@/lib/kd-resume";
import { useFit } from "../../use-fit";
import styles from "../../kd.module.css";

// Wie viele Zutaten links Platz haben. Gescrollt wird nicht.
const INGREDIENT_ROWS = 8;
const SWIPE_MIN_PX = 60;
const TAP_MAX_PX = 12;

type ApiRecipe = CookRecipeInput & {
  id: string;
  title: string;
  servings: number;
  prepTime: number | null;
  cookTime: number | null;
  /** Gespeicherte Zuordnung Schritt -> Zutaten (#221); null, solange nicht berechnet. */
  stepIngredients?: unknown;
};

function textSize(text: string): "gross" | "mittel" | "klein" {
  if (text.length > 260) return "klein";
  if (text.length > 170) return "mittel";
  return "gross";
}

export default function KochAnsichtPage() {
  const { id } = useParams<{ id: string }>();
  // Pro Rezept ein eigener Zustand: bei Client-Navigation von Rezept A zu B bleibt nichts von A stehen.
  return <KochAnsicht key={id} id={id} />;
}

function KochAnsicht({ id }: { id: string }) {
  const locale = useLocale();
  const t = useTranslations("cook");
  const tKd = useTranslations("kd");
  const tCommon = useTranslations("common");
  const tUnits = useTranslations("units");

  const [recipe, setRecipe] = useState<ApiRecipe | null>(null);
  const [error, setError] = useState(false);
  const [tab, setTab] = useState(0);
  const [stand, setStand] = useState<number[]>([]);
  const [servings, setServings] = useState<number | null>(null);
  const { stageRef, transform, scale } = useFit();
  const pointer = useRef<{ x: number; y: number } | null>(null);

  useWakeLock(true);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/recipes/${id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((data: ApiRecipe) => {
        if (cancelled) return;
        // Portionen aus der Adresse, sonst vom gemerkten Stand desselben Rezepts, sonst vom Rezept;
        // der Stand (Reiter, Schritte) kommt vom gemerkten Stand, wenn er zu diesem Rezept gehört.
        const resume = loadResume();
        const param = new URLSearchParams(window.location.search).get("servings");
        const counts = buildCookView(data).tabs.map((x) => x.steps.length);
        const state = startState(resume, id, counts);
        setServings(startServings(param, resume, id, data.servings));
        setTab(state.tab);
        setStand(state.steps);
        setRecipe(data);
      })
      .catch((reason) => {
        // Gibt es das Rezept nicht mehr, ist auch der gemerkte Stand dazu hinfällig.
        if (reason === 404) clearResume(id);
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const view = useMemo(
    () => (recipe && servings != null ? buildCookView(recipe, locale, servings) : null),
    [recipe, servings, locale]
  );

  const current = view?.tabs[tab] ?? view?.tabs[0];
  const stepCount = current?.steps.length ?? 0;
  const stepIndex = Math.min(stand[tab] ?? 0, Math.max(0, stepCount - 1));

  // Stand merken: beim Öffnen und bei jedem Schritt- oder Reiterwechsel.
  const currentName = current?.name ?? "";
  useEffect(() => {
    // Nur schreiben, wenn das geladene Rezept zur Adresse gehört.
    if (!recipe || recipe.id !== id || servings == null || !view) return;
    saveResume(
      buildResume({ recipeId: id, title: recipe.title, servings, tab, steps: stand, part: currentName, total: stepCount })
    );
  }, [id, recipe, servings, view, tab, stand, currentName, stepCount]);

  function go(direction: 1 | -1) {
    if (!current) return;
    setStand((prev) => {
      const next = [...prev];
      const now = Math.min(next[tab] ?? 0, current.steps.length - 1);
      next[tab] = Math.max(0, Math.min(current.steps.length - 1, now + direction));
      return next;
    });
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function onPointerDown(e: React.PointerEvent) {
    pointer.current = { x: e.clientX, y: e.clientY };
  }
  function onPointerUp(e: React.PointerEvent) {
    const start = pointer.current;
    pointer.current = null;
    if (!start) return;
    const dx = (e.clientX - start.x) / scale;
    const dy = (e.clientY - start.y) / scale;
    if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > Math.abs(dy)) {
      go(dx < 0 ? 1 : -1);
      return;
    }
    if (Math.abs(dx) <= TAP_MAX_PX && Math.abs(dy) <= TAP_MAX_PX) {
      const rect = e.currentTarget.getBoundingClientRect();
      go(e.clientX - rect.left > rect.width / 2 ? 1 : -1);
    }
  }

  let body: React.ReactNode;
  if (error) {
    body = <p className={styles.status}>{tCommon("loadFailed")}</p>;
  } else if (!recipe || !view || !current || servings == null) {
    body = <p className={styles.status}>{tCommon("loading")}</p>;
  } else {
    const step = current.steps[stepIndex] ?? "";
    // Gespeicherte Zuordnung nur, wenn sie zum heutigen Stand dieses Reiters passt.
    const stored = storedStepsForTab(recipe.stepIngredients, tab, current);
    const needed = neededIngredients(step, current.ingredients, stored?.[stepIndex]);
    const sorted = sortIngredientsForStep(current.ingredients.length, needed);
    const shown = sorted.slice(0, INGREDIENT_ROWS);
    const hidden = sorted.length - shown.length;
    const meta = [
      t("servings", { count: servings }),
      recipe.prepTime || recipe.cookTime
        ? t("minutes", { count: (recipe.prepTime ?? 0) + (recipe.cookTime ?? 0) })
        : null,
    ]
      .filter(Boolean)
      .join(" · ");

    body = (
      <>
        <div className={styles.links}>
          <Link href={`/${locale}/kd/recipes`} className={`${styles.knopf} ${styles.zurueck}`}>
            {tKd("back")}
          </Link>
          <div className={styles.titel}>{recipe.title}</div>
          <div className={styles.daten}>{meta}</div>
          <div className={styles.marke}>
            {current.name ? t("ingredientsOf", { name: current.name }) : t("ingredients")}
          </div>
          <div data-testid="kd-zutaten">
            {shown.map(({ index, needed: isNeeded }) => {
              const ing = current.ingredients[index];
              const unit = ing.unit && tUnits.has(ing.unit as never) ? tUnits(ing.unit as never) : ing.unit;
              return (
                <div
                  key={index}
                  className={`${styles.zutat} ${isNeeded ? styles.jetzt : ""}`}
                  data-needed={isNeeded ? "true" : "false"}
                >
                  <b>{[ing.amount, unit].filter(Boolean).join(" ")}</b>
                  <span>{ing.name}</span>
                </div>
              );
            })}
          </div>
          {hidden > 0 && <div className={styles.rest}>{t("more", { count: hidden })}</div>}
        </div>

        <div className={styles.rechts}>
          {view.showTabs && (
            <div className={styles.reiter} role="tablist">
              {view.tabs.map((x, i) => (
                <button
                  key={i}
                  type="button"
                  role="tab"
                  aria-selected={i === tab}
                  className={i === tab ? styles.an : ""}
                  onClick={() => setTab(i)}
                >
                  {x.emoji ? `${x.emoji} ` : ""}
                  {x.name}
                  <small>
                    {Math.min(stand[i] ?? 0, x.steps.length - 1) + 1}/{x.steps.length}
                  </small>
                </button>
              ))}
            </div>
          )}
          <div
            className={styles.schritt}
            data-testid="kd-schritt"
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onPointerCancel={() => (pointer.current = null)}
          >
            {stepCount === 0 ? (
              <p className={`${styles.text} ${styles.leer}`}>{t("noSteps")}</p>
            ) : (
              <>
                <div className={styles.kopf}>
                  <div className={styles.nummer} data-testid="kd-nummer">
                    {stepIndex + 1}
                  </div>
                  <div className={styles.von}>{t("of", { total: stepCount })}</div>
                </div>
                <div className={styles.text} data-groesse={textSize(step)} data-testid="kd-text">
                  {step}
                </div>
                <div
                  className={styles.skala}
                  role="progressbar"
                  aria-valuemin={1}
                  aria-valuemax={stepCount}
                  aria-valuenow={stepIndex + 1}
                  aria-label={t("progress", { step: stepIndex + 1, total: stepCount })}
                >
                  {current.steps.flatMap((_, i) => [
                    <span key={`l${i}`} className={`${styles.lang} ${i === stepIndex ? styles.an : ""}`} />,
                    ...(i < stepCount - 1 ? [0, 1, 2].map((k) => <span key={`k${i}-${k}`} />) : []),
                  ])}
                </div>
              </>
            )}
          </div>
        </div>
      </>
    );
  }

  return (
    <div className={styles.stage} ref={stageRef} data-kd-root data-theme="hell">
      <div
        className={styles.kd}
        style={{ transform }}
      >
        {body}
      </div>
    </div>
  );
}
