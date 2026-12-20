"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { KdRecipeCard, KdTodayEntry } from "@/lib/kd-data";
import { dayChangedSince } from "@/lib/kd-today";
import { discardResume, loadResume, type KdResume } from "@/lib/kd-resume";
import { KD_KOCHBUCH_FILTERS, type KdKochbuchFilter } from "@/lib/kd-kochbuch";
import type { Cuisine } from "@/lib/cuisines";
import { claudeHref } from "@/lib/kd-claude";
import { FitTitle } from "../fit-title";
import { useFit } from "../use-fit";
import { useScrollList } from "../use-scroll-list";
import styles from "../kd.module.css";

const SEARCH_ID = "kd-suche";
const SEARCH_DELAY_MS = 250;
const REFRESH_CHECK_MS = 60_000;

type TodayResponse = { date: string; entries: KdTodayEntry[] };
type ListResponse = { mode: "favorites" | "newest" | "search" | "kochbuch"; query: string; recipes: KdRecipeCard[]; cuisines?: Cuisine[] };
type Liste = "favorites" | "newest" | "kochbuch";
const LISTEN: Liste[] = ["favorites", "newest", "kochbuch"];
const LISTEN_TESTID: Record<Liste, string> = { favorites: "favoriten", newest: "neueste", kochbuch: "kochbuch" };

function imageStyle(url: string | null): React.CSSProperties | undefined {
  return url ? { backgroundImage: `url(${JSON.stringify(url)})` } : undefined;
}

export default function RezeptAuswahlPage() {
  const locale = useLocale();
  const t = useTranslations("kd");
  const tCookbook = useTranslations("cookbook");
  const tCook = useTranslations("cook");
  const tCommon = useTranslations("common");
  // Mit der Bildschirmtastatur (Fenster nur noch 1280 × 484) bleibt die Fläche in voller Breite, oben ausgerichtet.
  const { stageRef, transform, height } = useFit({ keepWidthWhenShort: true });

  const [today, setToday] = useState<KdTodayEntry[] | null>(null);
  const [favorites, setFavorites] = useState<KdRecipeCard[] | null>(null);
  const [newest, setNewest] = useState<KdRecipeCard[] | null>(null);
  const [liste, setListe] = useState<Liste>("favorites");
  // Kochbuch (#349): Filter und Küche stehen in der Anfrage, die Liste kommt vom Server.
  const [diet, setDiet] = useState<KdKochbuchFilter[]>([]);
  const [cuisine, setCuisine] = useState<Cuisine | null>(null);
  const [kochbuch, setKochbuch] = useState<KdRecipeCard[] | null>(null);
  const [cuisines, setCuisines] = useState<Cuisine[]>([]);
  const [kochbuchFailed, setKochbuchFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<KdRecipeCard[] | null>(null);
  const [resume, setResume] = useState<KdResume | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { ref: listRef, bar, resetScroll, scrollPage } = useScrollList<HTMLDivElement>();

  // Heute, Favoriten und Neueste laden: beim Öffnen, wenn die Seite wieder sichtbar wird
  // und wenn sich der Berliner Kalendertag geändert hat (Minutentakt, nichts
  // bewegt sich auf dem Bildschirm). Ein Fehlschlag beim Auffrischen lässt die
  // alte Anzeige stehen; nur das erste Laden zeigt den Fehler.
  const loadedDate = useRef<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    let first = true;
    function load() {
      Promise.all([
        fetch("/api/kd/today").then((r) => (r.ok ? r.json() : Promise.reject(new Error("today")))),
        fetch("/api/kd/recipes").then((r) => (r.ok ? r.json() : Promise.reject(new Error("recipes")))),
        fetch("/api/kd/recipes?liste=neueste").then((r) => (r.ok ? r.json() : Promise.reject(new Error("newest")))),
      ])
        .then(([td, fav, neu]: [TodayResponse, ListResponse, ListResponse]) => {
          if (cancelled) return;
          loadedDate.current = td.date;
          setResume(loadResume());
          setToday(td.entries);
          setFavorites(fav.recipes);
          setNewest(neu.recipes);
          setReload((n) => n + 1);
        })
        .catch(() => {
          if (!cancelled && first) setError(true);
        })
        .finally(() => {
          first = false;
        });
    }
    function onVisible() {
      if (document.visibilityState === "visible") load();
    }
    load();
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(() => {
      if (dayChangedSince(loadedDate.current)) load();
    }, REFRESH_CHECK_MS);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
    };
  }, []);

  // Das Suchfeld ist nicht gesteuert und hört selbst auf "input": Die Kiosk-
  // Erweiterung setzt das Diktat von außen (value plus input-Ereignis), und
  // React würde ein so gesetztes value bei einem gesteuerten Feld übergehen.
  // Als Ref-Callback, weil das Feld erst nach dem Laden der Daten erscheint.
  const searchRef = useCallback((el: HTMLInputElement | null) => {
    inputRef.current = el;
    if (!el) return;
    function onInput() {
      const value = el!.value;
      setQuery(value);
      setSearchFailed(false);
      setTick((n) => n + 1); // jede Eingabe versucht die Suche neu, auch nach einem Fehler
      if (!value.trim()) setResults(null);
    }
    el.addEventListener("input", onInput);
    return () => el.removeEventListener("input", onInput);
  }, []);

  // Kochbuch laden, solange es gewählt ist: beim Wählen, bei jedem Filter und beim Auffrischen der Seite.
  // Die alte Liste bleibt stehen, bis die neue da ist.
  const dietKey = diet.join(",");
  useEffect(() => {
    if (liste !== "kochbuch") return;
    let cancelled = false;
    const params = new URLSearchParams({ liste: "kochbuch" });
    if (dietKey) params.set("filter", dietKey);
    if (cuisine) params.set("kueche", cuisine);
    fetch(`/api/kd/recipes?${params}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("kochbuch"))))
      .then((data: ListResponse) => {
        if (cancelled) return;
        setKochbuch(data.recipes);
        setCuisines(data.cuisines ?? []);
        setKochbuchFailed(false);
      })
      .catch(() => {
        if (!cancelled) setKochbuchFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [liste, dietKey, cuisine, reload]);

  function toggleDiet(key: KdKochbuchFilter) {
    setDiet((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  }

  // Weiterkochen beenden (#350): der gemerkte Stand fällt weg, die Kachel verschwindet. Keine Rückfrage,
  // das Rezept lässt sich jederzeit neu öffnen.
  function endResume() {
    discardResume();
    setResume(null);
  }

  const trimmed = query.trim();
  useEffect(() => {
    if (!trimmed) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch(`/api/kd/recipes?q=${encodeURIComponent(trimmed)}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error("search"))))
        .then((data: ListResponse) => {
          if (!cancelled) setResults(data.recipes);
        })
        .catch(() => {
          // Nur die Liste meldet es; Heute und Favoriten bleiben stehen.
          if (!cancelled) {
            setResults(null);
            setSearchFailed(true);
          }
        });
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed, tick]);

  const searching = trimmed.length > 0;
  // "Neues Rezept mit Claude": unter jeder fertigen Suche, auch ohne Treffer.
  const claudeLink = searching && results !== null && !searchFailed ? claudeHref(locale, trimmed) : null;
  const shown = searching ? results : liste === "newest" ? newest : liste === "kochbuch" ? kochbuch : favorites;
  const hasToday = (today?.length ?? 0) > 0;
  const hasLeft = hasToday || resume !== null;

  // Neue Liste (Suche, Favoriten, Neueste, Laden): wieder nach oben.
  useLayoutEffect(() => {
    resetScroll();
  }, [shown, hasLeft, resetScroll]);

  // Elektra blättert über Pfeil hoch und runter am window: eine Bildschirmhöhe je Druck.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      if (scrollPage(e.key === "ArrowDown" ? 1 : -1)) e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [scrollPage]);

  function clear() {
    const el = inputRef.current;
    if (el) {
      el.value = "";
      el.focus();
    }
    setQuery("");
    setResults(null);
    setSearchFailed(false);
  }

  function meta(servings: number, minutes: number | null) {
    return [tCook("servings", { count: servings }), minutes ? tCook("minutes", { count: minutes }) : null]
      .filter(Boolean)
      .join(" · ");
  }

  const loading = !error && (today === null || favorites === null || newest === null);
  const crowd = (today?.length ?? 0) > 2 ? styles.viele : (today?.length ?? 0) === 2 ? styles.zwei : "";

  return (
    <div className={styles.stage} ref={stageRef} data-kd-root data-theme="hell">
      <div
        className={`${styles.kd} ${hasLeft ? "" : styles.voll} ${height !== undefined ? styles.kompakt : ""}`}
        style={{ transform, height }}
        data-testid="kd-flaeche"
      >
        {error ? (
          <p className={styles.status}>{tCommon("loadFailed")}</p>
        ) : loading ? (
          <p className={styles.status}>{tCommon("loading")}</p>
        ) : (
          <>
            {hasLeft && (
              <div
                className={`${styles.links} ${styles.auswahlLinks} ${crowd} ${resume ? styles.mitweiter : ""}`}
                data-testid="kd-heute"
              >
                {resume && (
                  <div className={styles.weiterWrap}>
                    <Link href={`/${locale}/kd/recipes/${encodeURIComponent(resume.recipeId)}`} className={`${styles.knopf} ${styles.weiter}`} data-testid="kd-weiterkochen">
                      <div className={styles.marke}>{t("resume")}</div>
                      <div className={styles.weiterZeile}>
                        <FitTitle text={resume.title} className={styles.titel} />
                      </div>
                      <div className={styles.daten}>
                        {[resume.part, tCook("progress", { step: Math.min(resume.steps[resume.tab] ?? 0, Math.max(0, resume.total - 1)) + 1, total: Math.max(1, resume.total) })]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </Link>
                    <button
                      type="button"
                      className={`${styles.knopf} ${styles.beenden}`}
                      aria-label={t("end")}
                      title={t("end")}
                      data-testid="kd-weiterkochen-beenden"
                      onClick={endResume}
                    >
                      ×
                    </button>
                  </div>
                )}
                {(today ?? []).map((e) => (
                  <Link
                    key={`${e.mealType}-${e.recipe.id}`}
                    href={`/${locale}/kd/recipes/${e.recipe.id}/overview?plan=${e.servings}`}
                    className={`${styles.knopf} ${styles.heute}`}
                    data-testid="kd-heute-eintrag"
                  >
                    <div className={styles.marke}>{t(`today.${e.mealType}`)}</div>
                    <div className={styles.bild} style={imageStyle(e.recipe.imageUrl)} />
                    <FitTitle text={e.recipe.title} className={`${styles.titel} ${crowd}`} />
                    <div className={styles.daten}>{meta(e.servings, e.recipe.minutes)}</div>
                  </Link>
                ))}
              </div>
            )}
            <div className={styles.rechts}>
              <div className={styles.suche}>
                <input
                  id={SEARCH_ID}
                  ref={searchRef}
                  type="search"
                  placeholder={t("searchPlaceholder")}
                  autoComplete="off"
                  aria-label={t("searchLabel")}
                />
                {query && (
                  <button type="button" className={`${styles.knopf} ${styles.leeren}`} aria-label={t("clearSearch")} onClick={clear}>
                    ×
                  </button>
                )}
                <button
                  type="button"
                  className={`${styles.knopf} ${styles.mikro}`}
                  aria-label={t("dictate")}
                  data-kd-diktat={SEARCH_ID}
                  // Vertrag für die Kiosk-Erweiterung (mise-en-place#239): "ganz" heißt, der Satz soll für dieses Feld
                  // unverkürzt ankommen, nicht auf einen Suchbegriff gekürzt. Ohne Auswertung bleibt es beim Kürzen.
                  data-kd-diktat-satz="ganz"
                  // Am Display übernimmt die Kiosk-Erweiterung (Element #kuechen-rueckweg direkt unter <html>)
                  // das Diktat und schreibt den Text per Wert plus input-Ereignis ins Feld. Das Feld bekommt dann
                  // keinen Fokus, weil am Pi schon der Fokus die Bildschirmtastatur aufklappt (inputmode="none"
                  // half dort nicht, gemessen). Ohne Erweiterung (Rechner) bleibt es beim Fokus als Rückfall.
                  onClick={() => {
                    if (document.getElementById("kuechen-rueckweg")) return;
                    inputRef.current?.focus();
                  }}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="9" y="3" width="6" height="11" rx="3" />
                    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
                  </svg>
                </button>
              </div>
              <div className={styles.listenkopf}>
                {searching ? (
                  <span className={styles.marke}>{t("results")}</span>
                ) : (
                  <div className={styles.listenwahl} role="group" aria-label={t("listChoice")}>
                    {LISTEN.map((key) => (
                      <button
                        key={key}
                        type="button"
                        className={`${styles.knopf} ${styles.wahl} ${liste === key ? styles.aktiv : ""}`}
                        aria-pressed={liste === key}
                        data-testid={`kd-liste-${LISTEN_TESTID[key]}`}
                        onClick={() => setListe(key)}
                      >
                        {t(key === "kochbuch" ? "cookbook" : key)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {!searching && liste === "kochbuch" && (
                <div className={styles.filter} role="group" aria-label={t("filterGroup")} data-testid="kd-kochbuch-filter">
                  {KD_KOCHBUCH_FILTERS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      className={`${styles.knopf} ${styles.chip} ${diet.includes(key) ? styles.aktiv : ""}`}
                      aria-pressed={diet.includes(key)}
                      data-testid={`kd-filter-${key}`}
                      onClick={() => toggleDiet(key)}
                    >
                      {tCookbook(`filter.${key}`)}
                    </button>
                  ))}
                  {cuisines.length > 0 && <span className={styles.trenner} aria-hidden="true" />}
                  {cuisines.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`${styles.knopf} ${styles.chip} ${cuisine === c ? styles.aktiv : ""}`}
                      aria-pressed={cuisine === c}
                      data-testid={`kd-kueche-${c}`}
                      onClick={() => setCuisine(cuisine === c ? null : c)}
                    >
                      {tCookbook(`cuisines.${c}`)}
                    </button>
                  ))}
                </div>
              )}
              <div className={`${styles.listeWrap} ${!searching && liste === "kochbuch" ? styles.mitFilter : ""}`}>
              <div className={styles.liste} ref={listRef} data-testid="kd-liste">
                {searching && searchFailed ? (
                  <div className={styles.nichts} data-testid="kd-suchfehler">
                    {t("searchFailed")}
                  </div>
                ) : !searching && liste === "kochbuch" && kochbuchFailed ? (
                  <div className={styles.nichts} data-testid="kd-kochbuchfehler">
                    {t("cookbookFailed")}
                  </div>
                ) : shown === null ? null : shown.length === 0 ? (
                  <div className={styles.nichts} data-testid="kd-nichts">
                    {searching ? t("nothingFound", { query: trimmed }) : liste === "newest" ? t("noNewest") : liste === "kochbuch" ? t("noCookbook") : t("noFavorites")}
                  </div>
                ) : (
                  shown.map((r) => (
                    <Link
                      key={r.id}
                      href={`/${locale}/kd/recipes/${r.id}/overview`}
                      className={`${styles.knopf} ${styles.fav}`}
                      draggable={false}
                      data-testid="kd-rezept"
                    >
                      <div className={styles.bild} style={imageStyle(r.imageUrl)} />
                      <div>
                        <b>{r.title}</b>
                        <small>{meta(r.servings, r.minutes)}</small>
                      </div>
                    </Link>
                  ))
                )}
                {claudeLink && (
                  <Link href={claudeLink} className={`${styles.knopf} ${styles.claude}`} draggable={false} data-testid="kd-claude-zeile">
                    <i />
                    <div>
                      <b>{t("claudeRow")}</b>
                      <small>{`„${trimmed}“`}</small>
                    </div>
                  </Link>
                )}
              </div>
              {bar && (
                <div className={styles.lauf} data-testid="kd-lauf">
                  <i style={{ top: bar.top, height: bar.height }} />
                </div>
              )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
