"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useWakeLock } from "@/hooks/useWakeLock";
import {
  buildCookView,
  neededIngredients,
  sortIngredientsForStep,
  type CookRecipeInput,
} from "@/lib/cook-view";
import { storedStepsForTab } from "@/lib/step-ingredients";
import { useUnitLabel } from "@/lib/use-unit-label";
import { buildResume, clearResume, discardResume, loadResume, saveResume, startServings, startState } from "@/lib/kd-resume";
import { paginate, sizeCandidates } from "@/lib/kd-step-text";
import { parseServingsParam } from "@/lib/kd-servings";
import { parseReiterParam, parseSchrittParam, parseSprung, standSchritt, zielIndex, zielReiter } from "@/lib/kd-sprung";
import { findeZeiten, freierTimerName, KD_TIMER_QUELLE, parseRueckweg, timerAuftrag, type LaufenderTimer } from "@/lib/kd-timer";
import {
  aktuelleAusstehende,
  bereinigeMerk,
  erzeugeMerkSpeicher,
  erzeugeOffenSpeicher,
  gleichMerk,
  lerneIds,
  msBisAblauf,
  type TimerMerk,
} from "@/lib/kd-timer-merk";
import { StepTimers } from "./step-timers";
import { alignAmounts, KOCH_AMOUNT_MIN } from "../../align-amounts";
import { FitTitle } from "../../fit-title";
import { useFit } from "../../use-fit";
import { useScrollList } from "../../use-scroll-list";
import styles from "../../kd.module.css";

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
  const unitLabel = useUnitLabel();
  const tRecipe = useTranslations("recipe");

  const [recipe, setRecipe] = useState<ApiRecipe | null>(null);
  const [error, setError] = useState(false);
  const [tab, setTab] = useState(0);
  const [stand, setStand] = useState<number[]>([]);
  const [servings, setServings] = useState<number | null>(null);
  const [plan, setPlan] = useState<number | null>(null);
  const router = useRouter();
  // Zutatenliste links: rollt senkrecht; "+ N weitere" zählt, was unten noch verborgen ist.
  const [hiddenBelow, setHiddenBelow] = useState(0);
  const [scrolledDown, setScrolledDown] = useState(false);
  const { ref: zutatenRef, resetScroll: zutatenNachOben } = useScrollList<HTMLDivElement>((el) => {
    let n = 0;
    for (const row of Array.from(el.children) as HTMLElement[]) {
      // Nur Zutaten zählen, nicht die Überschrift "Weitere Zutaten".
      if (row.dataset.needed && row.offsetTop + row.offsetHeight > el.scrollTop + el.clientHeight + 1) n += 1;
    }
    setHiddenBelow(n);
    setScrolledDown(el.scrollTop > 1);
  }, (el) => alignAmounts([el], KOCH_AMOUNT_MIN));
  const { stageRef, transform, scale } = useFit();
  const pointer = useRef<{ x: number; y: number } | null>(null);
  // Nach "Fertig gekocht" darf der Merk-Effekt den Stand nicht noch einmal schreiben.
  const fertigGekocht = useRef(false);

  useWakeLock(true);

  // Timer aus dem Schritttext (#347): Die Rückweg-Erweiterung des Küchen-Displays meldet sich mit "bereit";
  // erst dann gibt es Knöpfe. Sie schickt den Stand der Timer ("timer") und das Ergebnis jedes Auftrags.
  const [timerBereit, setTimerBereit] = useState(false);
  const [laufend, setLaufend] = useState<LaufenderTimer[]>([]);
  const [timerFehler, setTimerFehler] = useState<string | null>(null);
  // Welcher Knopf welchen Timer gestellt hat (#368): Knopf-Schlüssel -> Id aus der Liste der Erweiterung.
  const [merk, setMerk] = useState<TimerMerk>({});
  const merkRef = useRef<TimerMerk>({});
  const merkSpeicher = useRef(erzeugeMerkSpeicher());
  // Abgeschickte Aufträge, deren Timer noch nicht in der Liste steht. Sie liegen auch im localStorage: wer das Rezept
  // sofort verlässt, bindet die id auf der nächsten Seite. Sie zählen für die Namenswahl mit (zwei Tipps innerhalb
  // einer Sekunde) und sperren den Knopf bis zur Liste.
  const offenSpeicher = useRef(erzeugeOffenSpeicher());
  const [ausstehend, setAusstehend] = useState<string[]>([]);
  const laufendRef = useRef<LaufenderTimer[]>([]);
  const ablaufRef = useRef<() => unknown>(() => {});
  const ablaufFrist = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fehlerFrist = useRef<ReturnType<typeof setTimeout> | null>(null);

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
        setPlan(parseServingsParam(new URLSearchParams(window.location.search).get("plan")));
        // ?reiter=n und ?schritt=m (von der Übersicht, kuechen-display#142): Reiter n (ohne Angabe der
        // erste), Schritt m darin, Seite 1; das überstimmt den gemerkten Stand. Ungültige Werte werden
        // ignoriert. Danach fliegen die Parameter aus der Adresse, damit ein Neuladen nicht erneut
        // dorthin springt.
        const query = new URLSearchParams(window.location.search);
        const reiterWahl = parseReiterParam(query.get("reiter"), counts.length);
        const sprungTab = reiterWahl ?? 0;
        const sprung = parseSchrittParam(query.get("schritt"), counts[sprungTab] ?? 0);
        if (reiterWahl != null) state.tab = reiterWahl;
        if (sprung != null) {
          state.tab = sprungTab;
          state.steps = counts.map((_, i) => (i === sprungTab ? sprung : (state.steps[i] ?? 0)));
        }
        if (query.has("schritt") || query.has("reiter")) {
          const url = new URL(window.location.href);
          url.searchParams.delete("schritt");
          url.searchParams.delete("reiter");
          window.history.replaceState(window.history.state, "", url);
        }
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
    if (!recipe || recipe.id !== id || servings == null || !view || fertigGekocht.current) return;
    saveResume(
      buildResume({ recipeId: id, title: recipe.title, servings, tab, steps: stand, part: currentName, total: stepCount })
    );
  }, [id, recipe, servings, view, tab, stand, currentName, stepCount]);

  // Beim Schrittwechsel springt die Zutatenliste nach oben (die benötigten stehen oben).
  useLayoutEffect(() => {
    zutatenNachOben();
  }, [tab, stepIndex, zutatenNachOben]);

  // Lange Schritte, die auch in 24 px nicht auf einen Bildschirm passen, laufen über mehrere
  // Seiten (Nummer und Skala bleiben). `sub` ist die Seite des aktuellen Schritts.
  const stepKey = `${tab}:${stepIndex}`;
  const [subState, setSubState] = useState({ key: "", n: 0 });
  const [pageCount, setPageCount] = useState(1);
  // Beim Zurückgehen in einen geteilten Schritt steht n auf "ganz hinten" und gilt als letzte Seite.
  const sub = subState.key === stepKey ? Math.min(subState.n, pageCount - 1) : 0;

  function go(direction: 1 | -1) {
    if (!current) return;
    if (direction === 1 && sub < pageCount - 1) {
      setSubState({ key: stepKey, n: sub + 1 });
      return;
    }
    if (direction === -1 && sub > 0) {
      setSubState({ key: stepKey, n: sub - 1 });
      return;
    }
    const now = Math.min(stand[tab] ?? 0, current.steps.length - 1);
    const target = Math.max(0, Math.min(current.steps.length - 1, now + direction));
    if (target === now) {
      // Zurück im ersten Schritt (erste Seite) des ersten Reiters: zur Übersicht mit den Portionen von hier.
      // In anderen Reitern bleibt es ohne Wirkung. Der Weiterkochen-Stand bleibt erhalten.
      if (direction === -1 && tab === 0 && now === 0 && servings != null) {
        router.push(`/${locale}/kd/recipes/${id}/overview?servings=${servings}${plan != null ? `&plan=${plan}` : ""}`);
      }
      return;
    }
    setSubState({ key: `${tab}:${target}`, n: direction === 1 ? 0 : Number.MAX_SAFE_INTEGER });
    setStand((prev) => {
      const next = [...prev];
      next[tab] = target;
      return next;
    });
  }

  /** Abgelaufene Aufträge wegwerfen, die übrigen zurückgeben und die gesperrten Knöpfe nachziehen. */
  const frischeAusstehende = useCallback(() => {
    const alle = offenSpeicher.current.lade();
    const frisch = aktuelleAusstehende(alle, Date.now());
    if (frisch.length !== alle.length) offenSpeicher.current.speichere(frisch);
    setAusstehend(frisch.map((a) => a.key));
    // Auch ein Auftrag, der von einer früheren Seite im localStorage liegt, verfällt ohne weitere Meldung der
    // Erweiterung (abgelehnt, abgelaufen): der Knopf wird zur rechten Zeit wieder frei.
    if (ablaufFrist.current) clearTimeout(ablaufFrist.current);
    const bis = msBisAblauf(frisch, Date.now());
    ablaufFrist.current = bis === null ? null : setTimeout(() => ablaufRef.current(), bis + 50);
    return frisch;
  }, []);

  useEffect(() => {
    ablaufRef.current = frischeAusstehende;
  }, [frischeAusstehende]);

  function startTimer(wunschname: string, sekunden: number, key: string) {
    const offen = frischeAusstehende();
    // Frei heißt: kein Timer des Geräts und kein eben abgeschickter Auftrag trägt den Namen (ohne Groß-/Kleinschreibung).
    const belegt = [...laufendRef.current.map((x) => x.name), ...offen.map((a) => a.name)];
    const name = freierTimerName(wunschname, belegt);
    const auftragId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const vorher = laufendRef.current.flatMap((x) => (x.id === null ? [] : [x.id]));
    const neu = [...offen, { auftrag: auftragId, key, name, t: Date.now(), vorher }];
    offenSpeicher.current.speichere(neu);
    frischeAusstehende();
    window.postMessage(timerAuftrag(auftragId, name, sekunden), window.location.origin);
  }

  // "Fertig gekocht" (#350): der Stand fällt weg, weiter geht es auf der Rezeptauswahl.
  function finish() {
    fertigGekocht.current = true;
    discardResume();
    router.push(`/${locale}/kd/recipes`);
  }

  // Sprung auf Schritt `target` (0-basiert) im Reiter `inTab` (Standard: offener), immer auf Seite 1.
  function jumpTo(target: number, inTab: number = tab) {
    setTab(inTab);
    setSubState({ key: `${inTab}:${target}`, n: 0 });
    setStand((prev) => {
      const next = [...prev];
      next[inTab] = target;
      return next;
    });
  }

  // Der Listener hängt ab dem ersten Einhängen der Seite einmal an window und ruft immer die
  // neueste go() auf (#243). Vorher wurde er in einem Effekt nach jedem Render neu gesetzt; ein
  // Tastendruck direkt nach dem Erscheinen der Schrittnummer traf noch den alten Listener.
  const goRef = useRef(go);
  const sprungRef = useRef<(data: unknown) => void>(() => {});
  useLayoutEffect(() => {
    goRef.current = go;
    // Sprung per postMessage (kuechen-display#142): Ziel außerhalb des offenen Reiters wird ignoriert.
    sprungRef.current = (data) => {
      const sprung = parseSprung(data);
      if (!sprung || !current) return;
      if (sprung.befehl === "reiter") {
        if (!view?.showTabs) return;
        const ziel = zielReiter(sprung, view.tabs.map((x) => x.steps.length));
        if (!ziel) return;
        if (ziel.schritt != null) jumpTo(ziel.schritt, ziel.reiter);
        else {
          // Wie ein Klick auf den Reiter: gemerkter Schritt, Seite 1.
          setTab(ziel.reiter);
          setSubState({ key: "", n: 0 });
        }
        return;
      }
      const target = zielIndex(sprung, stepIndex, stepCount);
      if (target != null) jumpTo(target);
    };
  });
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "ArrowRight") goRef.current(1);
      if (e.key === "ArrowLeft") goRef.current(-1);
    }
    function onMessage(e: MessageEvent) {
      if (e.source !== window) return;
      sprungRef.current(e.data);
      if (e.origin !== window.location.origin) return;
      const m = parseRueckweg(e.data);
      if (!m) return;
      if (m.art === "bereit") setTimerBereit(true);
      else if (m.art === "timer") {
        setLaufend(m.timer);
        laufendRef.current = m.timer;
        // Ids der eben gestellten Timer lernen (auch von einer früheren Seite); alte Einträge nach Alter wegwerfen,
        // nicht weil sie hier fehlen: nach einem Neustart des Küchen-Dienstes ist die Liste erst einmal leer.
        const jetzt = Date.now();
        const offen = aktuelleAusstehende(offenSpeicher.current.lade(), jetzt);
        const gelernt = lerneIds(merkRef.current, offen, m.timer, jetzt);
        offenSpeicher.current.speichere(gelernt.offen);
        const neu = bereinigeMerk(gelernt.merk, jetzt);
        if (!gleichMerk(neu, merkRef.current)) {
          merkRef.current = neu;
          merkSpeicher.current.speichere(neu);
          setMerk(neu);
        }
        frischeAusstehende();
      } else {
        const alle = offenSpeicher.current.lade();
        const auftrag = alle.find((x) => x.auftrag === m.id);
        // Abgelehnt: kein Timer, nichts zu lernen. Angenommen: bleibt ausstehend, bis die Liste ihn zeigt.
        if (!m.ok && auftrag) offenSpeicher.current.speichere(alle.filter((x) => x !== auftrag));
        frischeAusstehende();
        if (!m.ok && auftrag) {
          setTimerFehler(auftrag.key);
          if (fehlerFrist.current) clearTimeout(fehlerFrist.current);
          fehlerFrist.current = setTimeout(() => setTimerFehler(null), 4000);
        }
      }
    }
    const gemerkt = bereinigeMerk(merkSpeicher.current.lade(), Date.now());
    merkRef.current = gemerkt;
    merkSpeicher.current.speichere(gemerkt);
    setMerk(gemerkt);
    frischeAusstehende();
    window.addEventListener("keydown", onKey);
    window.addEventListener("message", onMessage);
    // Die Erweiterung meldet sich beim Laden einmal; war sie früher da als diese Seite, fragt das "hallo".
    window.postMessage({ quelle: KD_TIMER_QUELLE, art: "hallo" }, window.location.origin);
    return () => {
      if (fehlerFrist.current) clearTimeout(fehlerFrist.current);
      if (ablaufFrist.current) clearTimeout(ablaufFrist.current);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("message", onMessage);
    };
  }, [frischeAusstehende]);

  // Schrifthöhe: Der Text startet in seiner Stufe und wird nach dem Layout gemessen, bis er in den
  // Kasten passt (bis 24 px). Passt er auch dann nicht, wird er in Seiten geteilt.
  const textRef = useRef<HTMLDivElement>(null);
  const [fontsTick, setFontsTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const remeasure = () => {
      if (alive) setFontsTick((n) => n + 1);
    };
    // Schrift schon geladen (ready) oder erst nach dem ersten Messen geladen (loadingdone): jeweils neu messen.
    document.fonts?.ready.then(remeasure);
    document.fonts?.addEventListener?.("loadingdone", remeasure);
    return () => {
      alive = false;
      document.fonts?.removeEventListener?.("loadingdone", remeasure);
    };
  }, []);
  const stepText = current?.steps[stepIndex] ?? "";
  const showTabs = view?.showTabs ?? false;
  const textShown = view !== null && stepCount > 0;
  // Die Knopfzeile nimmt Höhe vom Textkasten; sie ist Teil der Messung der Schrift.
  const timerZeile = timerBereit && textShown && findeZeiten(stepText).length > 0;
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const fits = (t: string) => {
      el.textContent = t;
      return el.scrollHeight <= el.clientHeight;
    };
    let pages = [stepText];
    let size = sizeCandidates(stepText).find((c) => {
      el.style.fontSize = `${c}px`;
      return fits(stepText);
    });
    if (size === undefined) {
      size = sizeCandidates(stepText).at(-1)!;
      el.style.fontSize = `${size}px`;
      pages = paginate(stepText, fits);
    }
    el.style.fontSize = `${size}px`;
    el.textContent = pages[Math.min(sub, pages.length - 1)];
    setPageCount(pages.length);
  }, [stepText, showTabs, textShown, timerZeile, fontsTick, sub]);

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
    // Zutaten ohne Komponente (#401) haben keine gespeicherte Zuordnung: Namensvergleich.
    const neededOthers = neededIngredients(step, view.others);
    const zutatZeile = (ing: (typeof view.others)[number], key: React.Key, isNeeded: boolean) => {
      const unit = unitLabel(ing.unit, ing.amount);
      return (
        <div key={key} className={`${styles.zutat} ${isNeeded ? styles.jetzt : ""}`} data-needed={isNeeded ? "true" : "false"}>
          <b>{[ing.amount, unit].filter(Boolean).join(" ")}</b>
          <span>{ing.name}</span>
        </div>
      );
    };
    // A needed ingredient from the others moves up with the other needed ones (#411).
    const tabZeilen = (wanted: boolean) =>
      sorted.filter((x) => x.needed === wanted).map(({ index }) => zutatZeile(current.ingredients[index], index, wanted));
    const otherZeilen = (wanted: boolean) =>
      view.others.flatMap((ing, i) =>
        neededOthers.includes(i) === wanted ? [zutatZeile(ing, `weitere-${i}`, wanted)] : []
      );
    const restOthers = otherZeilen(false);
    const meta = [
      t("servings", { count: servings }),
      recipe.prepTime || recipe.cookTime
        ? t("minutes", { count: (recipe.prepTime ?? 0) + (recipe.cookTime ?? 0) })
        : null,
    ]
      .filter(Boolean)
      .join(" · ");

    const atEnd = tab === view.tabs.length - 1 && stepIndex === stepCount - 1 && sub >= pageCount - 1;

    body = (
      <>
        <div className={`${styles.links} ${styles.kochLinks}`}>
          <Link href={`/${locale}/kd/recipes`} className={`${styles.knopf} ${styles.zurueck}`}>
            {tKd("back")}
          </Link>
          <FitTitle text={recipe.title} className={styles.titel} data-testid="kd-titel" />
          <div className={styles.daten} data-testid="kd-daten">{meta}</div>
          <div className={styles.marke}>
            {current.name ? t("ingredientsOf", { name: current.name }) : t("ingredients")}
          </div>
          <div className={styles.zutatenWrap}>
            <div className={styles.fadeOben} data-an={scrolledDown ? "true" : "false"} data-testid="kd-fade-oben" />
            <div className={styles.zutatenListe} ref={zutatenRef} data-testid="kd-zutaten">
              {tabZeilen(true)}
              {otherZeilen(true)}
              {tabZeilen(false)}
              {restOthers.length > 0 && <div className={styles.marke}>{tRecipe("otherIngredients")}</div>}
              {restOthers}
            </div>
          </div>
          <div className={styles.rest} data-more={hiddenBelow > 0 ? "true" : "false"} data-testid="kd-rest">
            {hiddenBelow > 0 ? t("more", { count: hiddenBelow }) : ""}
          </div>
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
                  onClick={() => {
                    setTab(i);
                    // Ein Reiterwechsel beginnt jeden Schritt wieder auf Seite 1.
                    setSubState({ key: "", n: 0 });
                  }}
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
                  {pageCount > 1 && (
                    <div className={styles.fortsetzung} data-testid="kd-seite">
                      {/* On the very last page there is no "weiter", and "Fertig gekocht" needs the room. */}
                      {atEnd
                        ? `${pageCount}/${pageCount}`
                        : tKd("continued", { page: Math.min(sub, pageCount - 1) + 1, total: pageCount })}
                    </div>
                  )}
                  {/* Nach dem letzten Schritt des letzten Reiters (auf der letzten Seite): Rezept beenden.
                      Zeiger-Ereignisse bleiben am Knopf, sonst zählt der Tipp als Weiterblättern. */}
                  {atEnd && (
                    <button
                      type="button"
                      className={`${styles.knopf} ${styles.fertig}`}
                      data-testid="kd-fertig"
                      onPointerDown={(e) => e.stopPropagation()}
                      onPointerUp={(e) => e.stopPropagation()}
                      onClick={finish}
                    >
                      {tKd("done")}
                    </button>
                  )}
                </div>
                <StepTimers
                  text={step}
                  schritt={stepIndex + 1}
                  rezeptId={id}
                  reiterIndex={tab}
                  rezept={recipe.title}
                  zutaten={current.ingredients.map((i) => i.name)}
                  zugeordnet={stored?.[stepIndex]}
                  bereit={timerBereit}
                  laufend={laufend}
                  merk={merk}
                  ausstehend={ausstehend}
                  fehlerKey={timerFehler}
                  onStart={startTimer}
                />
                <div className={styles.text} ref={textRef} data-testid="kd-text" />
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
    <div
      className={styles.stage}
      ref={stageRef}
      data-kd-root
      data-theme="hell"
      {...standSchritt({
        schritt: stepIndex + 1,
        schritte: stepCount,
        seite: Math.min(sub, pageCount - 1) + 1,
        seiten: pageCount,
        reiter: showTabs ? (current?.name ?? "") : "",
        reiterliste: showTabs ? view?.tabs.map((x) => ({ name: x.name, schritte: x.steps.length })) : null,
      })}
    >
      <div
        className={styles.kd}
        style={{ transform }}
      >
        {body}
      </div>
    </div>
  );
}
