"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { buildOverviewParts, layoutOverview, stepSummary } from "@/lib/kd-overview";
import { fetchProposal, Proposal, proposalToOverviewInput, saveProposal, type ProposalState } from "@/lib/kd-claude";
import { initialServings, KD_SERVINGS_MIN, maxServings } from "@/lib/kd-servings";
import { alignAmounts, UEBERSICHT_AMOUNT_MIN } from "../../align-amounts";
import { FitTitle } from "../../fit-title";
import { useFit } from "../../use-fit";
import { useScrollList } from "../../use-scroll-list";
import styles from "../../kd.module.css";

/**
 * Übersicht für ein Rezept, das Claude gerade erst schreibt (#239). Eigene Seite
 * statt `/kd/recipes/[id]/overview`, weil es noch keine ID gibt: Der Vorschlag
 * liegt nur hier im Speicher und kommt erst bei "Behalten" oder "Los" ins
 * Kochbuch. Wer über "Rezepte" zurückgeht oder die Seite verlässt, hat nichts
 * gespeichert.
 */
export function ClaudeProposal({ sentence }: { sentence: string }) {
  const [attempt, setAttempt] = useState(0);
  return <Inner key={attempt} sentence={sentence} onRetry={() => setAttempt((n) => n + 1)} />;
}

function Inner({ sentence, onRetry }: { sentence: string; onRetry: () => void }) {
  const locale = useLocale();
  const language = locale === "en" ? "en" : "de";
  const t = useTranslations("kd");
  const tCook = useTranslations("cook");
  const tUnits = useTranslations("units");
  const tRecipe = useTranslations("recipe");
  const { stageRef, transform } = useFit();
  const router = useRouter();
  const { ref: listRef, bar } = useScrollList<HTMLDivElement>(undefined, (el) => alignAmounts(Array.from(el.children), UEBERSICHT_AMOUNT_MIN));

  const [proposal] = useState(
    () =>
      new Proposal({
        generate: () => fetchProposal(sentence),
        save: (recipe) => saveProposal(recipe, language),
      })
  );
  const state = useSyncExternalStore<ProposalState>(
    (fn) => proposal.subscribe(fn),
    () => proposal.state,
    () => proposal.state
  );
  useEffect(() => {
    if (sentence) proposal.start();
  }, [proposal, sentence]);

  const [chosen, setChosen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const recipe = state.phase === "ready" || state.phase === "saved" ? state.recipe : null;
  const startValue = initialServings(recipe?.servings) ?? KD_SERVINGS_MIN;
  const servings = chosen ?? startValue;
  const servingsMax = maxServings(startValue);
  const overviewInput = useMemo(() => (recipe ? proposalToOverviewInput(recipe) : null), [recipe]);
  const columns = useMemo(
    () => (overviewInput ? layoutOverview(buildOverviewParts(overviewInput, servings, locale, tRecipe("otherIngredients"))) : null),
    [overviewInput, servings, locale, tRecipe]
  );
  const summary = useMemo(() => (overviewInput ? stepSummary(overviewInput, locale) : null), [overviewInput, locale]);

  async function keep() {
    if (busy) return;
    setBusy(true);
    try {
      return await proposal.keep();
    } finally {
      setBusy(false);
    }
  }
  async function go() {
    const id = await keep();
    // replace: Zurück aus der Koch-Ansicht soll nicht wieder eine neue Anfrage an Claude auslösen.
    if (id) router.replace(`/${locale}/kd/recipes/${encodeURIComponent(id)}?servings=${servings}`);
  }

  const unitLabel = (unit: string) => (unit && tUnits.has(unit as never) ? tUnits(unit as never) : unit);
  const minutes = recipe ? recipe.prepTime + recipe.cookTime : 0;
  const waiting = state.phase === "waiting";
  const saved = state.phase === "saved";

  let mark = t("claudeNew");
  if (state.phase === "ready") mark = t("claudeProposal");
  if (saved) mark = t("claudeInBook");

  let right: React.ReactNode;
  if (!sentence) {
    right = <div className={styles.wartet}>{t("claudeNoSentence")}</div>;
  } else if (waiting) {
    right = (
      <div className={styles.wartet} data-testid="kd-claude-wartet">
        {t("claudeWaiting")}
      </div>
    );
  } else if (state.phase === "failed") {
    right = (
      <div className={styles.wartet} data-testid="kd-claude-fehler">
        <p>{state.error === "rate_limited" ? t("claudeRateLimited") : t("claudeFailed")}</p>
        <button type="button" className={`${styles.knopf} ${styles.nochmal}`} onClick={onRetry}>
          {t("claudeRetry")}
        </button>
      </div>
    );
  } else if (columns) {
    right = (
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
    );
  }

  const ready = recipe !== null && summary !== null;

  return (
    <div className={styles.stage} ref={stageRef} data-kd-root data-theme="hell">
      <div className={styles.kd} style={{ transform }}>
        <div className={`${styles.links} ${styles.ueber}`}>
          <Link href={`/${locale}/kd/recipes`} className={`${styles.knopf} ${styles.zurueck}`} onClick={() => proposal.discard()}>
            {t("back")}
          </Link>
          <div className={styles.marke} data-testid="kd-claude-marke">
            {mark}
          </div>
          {recipe ? (
            <FitTitle text={recipe.title} className={styles.titel} data-testid="kd-titel" />
          ) : (
            // Der gesprochene Satz steht ganz da, auch wenn er lang ist.
            <div className={styles.satz} data-testid="kd-titel">
              {sentence ? `„${sentence}“` : ""}
            </div>
          )}
          <div className={styles.daten}>{ready && minutes > 0 ? tCook("minutes", { count: minutes }) : " "}</div>
          {ready && (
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
          )}
          {ready && (
            <div className={styles.herkunft} data-testid="kd-claude-herkunft">
              {saved ? t("claudeSaved") : t("claudeNotSaved")}
            </div>
          )}
        </div>

        <div className={styles.rechts}>
          <div className={styles.kopfzeile}>{t("ingredientsReady")}</div>
          {right}
          {ready && (
            <div className={styles.losleiste}>
              <span data-testid="kd-umfang">
                {summary.parts > 1 ? t("stepsInParts", { count: summary.steps, parts: summary.parts }) : t("steps", { count: summary.steps })}
              </span>
              <div className={styles.knoepfe}>
                {!saved && (
                  <button type="button" className={`${styles.knopf} ${styles.behalten}`} disabled={busy} onClick={() => void keep()} data-testid="kd-behalten">
                    {t("keep")}
                  </button>
                )}
                <button type="button" className={`${styles.knopf} ${styles.los}`} disabled={busy} onClick={() => void go()} data-testid="kd-los">
                  <i />
                  {t("go")}
                </button>
              </div>
              {state.phase === "ready" && state.saveFailed && (
                <div className={styles.speicherfehler} data-testid="kd-claude-speicherfehler">
                  {t("claudeSaveFailed")}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
