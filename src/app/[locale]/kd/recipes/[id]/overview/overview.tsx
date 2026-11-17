"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { CookRecipeInput } from "@/lib/cook-view";
import { layoutOverview, buildOverviewParts, stepSummary } from "@/lib/kd-overview";
import { clampServings, KD_SERVINGS_MAX, KD_SERVINGS_MIN } from "@/lib/kd-servings";
import { useFit } from "../../../use-fit";
import styles from "../../../kd.module.css";

type ApiRecipe = CookRecipeInput & {
  title: string;
  servings: number;
  prepTime: number | null;
  cookTime: number | null;
  imageUrl: string | null;
};

export function Overview({ id, plan }: { id: string; plan: number | null }) {
  const locale = useLocale();
  const t = useTranslations("kd");
  const tCook = useTranslations("cook");
  const tCommon = useTranslations("common");
  const tUnits = useTranslations("units");
  const { stageRef, transform } = useFit();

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

  const servings = chosen ?? clampServings(plan ?? recipe?.servings) ?? KD_SERVINGS_MIN;
  const layout = useMemo(
    () => (recipe ? layoutOverview(buildOverviewParts(recipe, servings, locale)) : null),
    [recipe, servings, locale]
  );
  const summary = useMemo(() => (recipe ? stepSummary(recipe, locale) : null), [recipe, locale]);

  let body: React.ReactNode;
  if (error) {
    body = <p className={styles.status}>{tCommon("loadFailed")}</p>;
  } else if (!recipe || !layout || !summary) {
    body = <p className={styles.status}>{tCommon("loading")}</p>;
  } else {
    const minutes = (recipe.prepTime ?? 0) + (recipe.cookTime ?? 0);
    const unitLabel = (unit: string) => (unit && tUnits.has(unit as never) ? tUnits(unit as never) : unit);
    body = (
      <>
        <div className={styles.links}>
          <Link href={`/${locale}/kd/recipes`} className={`${styles.knopf} ${styles.zurueck}`}>
            {t("back")}
          </Link>
          <div className={styles.bild} style={recipe.imageUrl ? { backgroundImage: `url(${JSON.stringify(recipe.imageUrl)})` } : undefined} />
          <div className={styles.titel}>{recipe.title}</div>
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
              disabled={servings >= KD_SERVINGS_MAX}
              onClick={() => setChosen(Math.min(KD_SERVINGS_MAX, servings + 1))}
            >
              +
            </button>
          </div>
          <div className={styles.herkunft}>
            {plan != null
              ? t("originPlan", { plan, recipe: recipe.servings })
              : t("originRecipe", { recipe: recipe.servings })}
          </div>
        </div>

        <div className={styles.rechts}>
          <div className={styles.kopfzeile}>{t("ingredientsReady")}</div>
          <div className={styles.bereit} data-testid="kd-bereit">
            {layout.columns.map((rows, c) => (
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
                {c === 1 && layout.hidden > 0 && (
                  <div className={`${styles.rest} ${styles.zeile}`} data-testid="kd-rest">
                    {tCook("more", { count: layout.hidden })}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className={styles.losleiste}>
            <span data-testid="kd-umfang">
              {summary.parts > 1
                ? t("stepsInParts", { count: summary.steps, parts: summary.parts })
                : t("steps", { count: summary.steps })}
            </span>
            <Link href={`/${locale}/kd/recipes/${id}?servings=${servings}`} className={`${styles.knopf} ${styles.los}`}>
              <i />
              {t("go")}
            </Link>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className={styles.stage} ref={stageRef} data-kd-root data-theme="hell">
      <div className={styles.kd} style={{ transform }}>
        {body}
      </div>
    </div>
  );
}
