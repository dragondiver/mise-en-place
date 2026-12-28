"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { CookRecipeInput } from "@/lib/cook-view";
import { layoutOverview, buildOverviewParts, stepSummary } from "@/lib/kd-overview";
import { buildCookView } from "@/lib/cook-view";
import { kdNutritionItems, type KdNutritionInput } from "@/lib/kd-nutrition";
import { parseSprung, standUebersicht, zielIndex, zielReiter } from "@/lib/kd-sprung";
import { clearResume } from "@/lib/kd-resume";
import { initialServings, KD_SERVINGS_MIN, maxServings } from "@/lib/kd-servings";
import { alignAmounts, UEBERSICHT_AMOUNT_MIN } from "../../../align-amounts";
import { FitTitle } from "../../../fit-title";
import { useFit } from "../../../use-fit";
import { useScrollList } from "../../../use-scroll-list";
import styles from "../../../kd.module.css";

type ApiRecipe = CookRecipeInput & KdNutritionInput & {
  title: string;
  servings: number;
  prepTime: number | null;
  cookTime: number | null;
  imageUrl: string | null;
};

export function Overview({ id, plan, servings: servingsParam }: { id: string; plan: number | null; servings: number | null }) {
  const locale = useLocale();
  const t = useTranslations("kd");
  const tCook = useTranslations("cook");
  const tRecipe = useTranslations("recipe");
  const tCommon = useTranslations("common");
  const tUnits = useTranslations("units");
  const { stageRef, transform } = useFit();
  const router = useRouter();
  const { ref: listRef, bar } = useScrollList<HTMLDivElement>(undefined, (el) => alignAmounts(Array.from(el.children), UEBERSICHT_AMOUNT_MIN));

  const [recipe, setRecipe] = useState<ApiRecipe | null>(null);
  const [error, setError] = useState(false);
  const [chosen, setChosen] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/recipes/${id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("load"))))
      .then((data: ApiRecipe) => {
        if (!cancelled) setRecipe(data);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const startValue = initialServings(servingsParam ?? plan ?? recipe?.servings) ?? KD_SERVINGS_MIN;
  const servings = chosen ?? startValue;
  // Der Plus-Knopf reicht bis 12 oder, bei einem größeren Startwert, bis dorthin.
  const servingsMax = maxServings(startValue);
  const columns = useMemo(
    () => (recipe ? layoutOverview(buildOverviewParts(recipe, servings, locale, tRecipe("otherIngredients"))) : null),
    [recipe, servings, locale, tRecipe]
  );
  // Schritte des ersten Reiters: dorthin führen "Schritt n" und "n weiter" von der Übersicht aus.
  const cookView = useMemo(() => (recipe ? buildCookView(recipe, locale) : null), [recipe, locale]);
  const firstSteps = cookView ? (cookView.tabs[0]?.steps.length ?? 0) : null;
  // Reiter (Name, Schritte) für Stand und Sprung; leer, wenn die Koch-Ansicht keine Reiter zeigt.
  const reiter = useMemo(
    () => (cookView?.showTabs ? cookView.tabs.map((x) => ({ name: x.name, schritte: x.steps.length })) : []),
    [cookView]
  );
  const summary = useMemo(() => (recipe ? stepSummary(recipe, locale) : null), [recipe, locale]);

  // "Los" (und ArrowRight, damit Elektras "weiter" hier ebenfalls greift) öffnet die Koch-Ansicht;
  // der Plan reist mit, damit "zurück" aus Schritt 1 wieder die Zeile "Wochenplan N · Rezept M" zeigt.
  const losHref = `/${locale}/kd/recipes/${id}?servings=${servings}${plan != null ? `&plan=${plan}` : ""}`;
  const losRef = useRef({ href: losHref, ready: false, steps: 0, reiter: [] as number[] });
  useEffect(() => {
    losRef.current = { href: losHref, ready: recipe !== null, steps: firstSteps ?? 0, reiter: reiter.map((r) => r.schritte) };
  });
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "ArrowRight" && losRef.current.ready) {
        e.preventDefault();
        // "Los" beginnt bei Schritt 1 (#223): ein gemerkter Stand dieses Rezepts wird verworfen.
        clearResume(id);
        router.push(losRef.current.href);
      }
    }
    // Sprung von Elektra (kuechen-display#142): öffnet die Koch-Ansicht bei Schritt n bzw. k des
    // ersten Reiters. ?schritt= überstimmt dort den gemerkten Stand, ohne ihn vorher zu überschreiben.
    function onMessage(e: MessageEvent) {
      if (e.source !== window || !losRef.current.ready) return;
      const sprung = parseSprung(e.data);
      if (!sprung) return;
      if (sprung.befehl === "reiter") {
        const z = zielReiter(sprung, losRef.current.reiter);
        if (z) router.push(`${losRef.current.href}&reiter=${z.reiter + 1}${z.schritt != null ? `&schritt=${z.schritt + 1}` : ""}`);
        return;
      }
      const ziel = zielIndex(sprung, -1, losRef.current.steps);
      if (ziel != null) router.push(`${losRef.current.href}&schritt=${ziel + 1}`);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("message", onMessage);
    };
  }, [router, id]);

  let body: React.ReactNode;
  if (error) {
    body = <p className={styles.status}>{tCommon("loadFailed")}</p>;
  } else if (!recipe || !columns || !summary) {
    body = <p className={styles.status}>{tCommon("loading")}</p>;
  } else {
    const minutes = (recipe.prepTime ?? 0) + (recipe.cookTime ?? 0);
    const nutrition = kdNutritionItems(recipe);
    const unitLabel = (unit: string) => (unit && tUnits.has(unit as never) ? tUnits(unit as never) : unit);
    body = (
      <>
        <div className={`${styles.links} ${styles.ueber}${nutrition.length > 0 ? ` ${styles.mitNaehrwerten}` : ""}`}>
          <Link href={`/${locale}/kd/recipes`} className={`${styles.knopf} ${styles.zurueck}`}>
            {t("back")}
          </Link>
          {recipe.imageUrl && <div className={styles.bild} data-testid="kd-bild" style={{ backgroundImage: `url(${JSON.stringify(recipe.imageUrl)})` }} />}
          <FitTitle text={recipe.title} className={styles.titel} data-testid="kd-titel" />
          <div className={styles.daten}>{minutes > 0 ? tCook("minutes", { count: minutes }) : " "}</div>
          <div className={styles.portionen}>
            <button
              type="button"
              className={styles.knopf}
              aria-label={t("fewer")}
              disabled={servings <= KD_SERVINGS_MIN}
              onClick={() => setChosen(Math.max(KD_SERVINGS_MIN, servings - 1))}
            >
              −
            </button>
            <div>
              <strong data-testid="kd-portionen">{servings}</strong>
              <span>{t("servingsLabel")}</span>
            </div>
            <button
              type="button"
              className={styles.knopf}
              aria-label={t("more")}
              disabled={servings >= servingsMax}
              onClick={() => setChosen(Math.min(servingsMax, servings + 1))}
            >
              +
            </button>
          </div>
          {nutrition.length > 0 && (
            <p className={styles.naehrwerte} data-testid="kd-naehrwerte">
              <span className={styles.naehrKopf}>{t("nutritionPerServing")}</span>
              {nutrition.map((n) => (
                <span key={n.key} className={styles.naehrWert}>
                  {n.kcal ? (
                    <>
                      <b>{n.value}</b> {tRecipe(n.key)}
                    </>
                  ) : (
                    <>
                      {tRecipe(n.key)} <b>{n.value}</b>
                    </>
                  )}
                </span>
              ))}
            </p>
          )}
          <div className={styles.herkunft}>
            {plan != null
              ? t("originPlan", { plan, recipe: recipe.servings })
              : t("originRecipe", { recipe: recipe.servings })}
          </div>
        </div>

        <div className={styles.rechts}>
          <div className={styles.kopfzeile}>{t("ingredientsReady")}</div>
          <div className={styles.bereitWrap}>
            <div className={styles.bereit} ref={listRef} data-testid="kd-bereit">
              {columns.map((rows, c) => (
                <div key={c} className={styles.spalte}>
                  {rows.map((row, i) =>
                    row.kind === "heading" ? (
                      <div key={i} className={styles.marke}>
                        {row.emoji ? `${row.emoji} ` : ""}
                        {row.name}
                      </div>
                    ) : (
                      <div key={i} className={styles.zeile} data-testid="kd-zeile">
                        <b>{[row.ingredient.amount, unitLabel(row.ingredient.unit)].filter(Boolean).join(" ")}</b>
                        <span>{row.ingredient.name}</span>
                      </div>
                    )
                  )}
                </div>
              ))}
            </div>
            {bar && (
              <div className={styles.lauf} data-testid="kd-lauf">
                <i style={{ top: bar.top, height: bar.height }} />
              </div>
            )}
          </div>
          <div className={styles.losleiste}>
            <span data-testid="kd-umfang">
              {summary.parts > 1
                ? t("stepsInParts", { count: summary.steps, parts: summary.parts })
                : t("steps", { count: summary.steps })}
            </span>
            <Link href={losHref} onClick={() => clearResume(id)} className={`${styles.knopf} ${styles.los}`}>
              <i />
              {t("go")}
            </Link>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className={styles.stage} ref={stageRef} data-kd-root data-theme="hell" {...standUebersicht(firstSteps, reiter)}>
      <div className={styles.kd} style={{ transform }}>
        {body}
      </div>
    </div>
  );
}
