"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useSearchParams, useRouter } from "next/navigation";
import { MealSlot } from "./MealSlot";
import { RecipePicker } from "./RecipePicker";
import { Spinner } from "./Spinner";
import { MEAL_TYPES, type MealType } from "@/lib/meal-types";
import { MEAL_SERVINGS_MAX } from "@/lib/validators";
import { request } from "@/lib/client-request";

type Meal = {
  id: string;
  date: string;
  mealType: MealType;
  servings: number;
  recipe: { id: string; title: string; imageUrl: string | null };
};


function formatDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function todayDate(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export function WeekCalendar() {
  const t = useTranslations("calendar");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const searchParams = useSearchParams();
  const router = useRouter();
  const addRecipeId = searchParams.get("addRecipe");
  const [windowStart, setWindowStart] = useState(() => todayDate());
  const [meals, setMeals] = useState<Meal[]>([]);
  const [picker, setPicker] = useState<{ date: string; mealType: MealType } | null>(null);
  const [error, setError] = useState(false);
  // A failed add or remove; the list on screen stays as it is.
  const [actionError, setActionError] = useState("");
  const [loadingMeals, setLoadingMeals] = useState(true);
  const [addRecipeTitle, setAddRecipeTitle] = useState<string | null>(null);

  // Reset the looked-up title the instant addRecipeId itself goes away — done
  // during render (not an effect) so there's no stale-title flash.
  const [prevAddRecipeId, setPrevAddRecipeId] = useState(addRecipeId);
  if (addRecipeId !== prevAddRecipeId) {
    setPrevAddRecipeId(addRecipeId);
    if (!addRecipeId) setAddRecipeTitle(null);
  }

  useEffect(() => {
    if (!addRecipeId) return;
    fetch(`/api/recipes/${addRecipeId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((data) => setAddRecipeTitle(data.title))
      .catch(() => setAddRecipeTitle(null));
  }, [addRecipeId]);

  // "Heute" springt nach Mitternacht um, auch wenn die Seite offen bleibt: per
  // Timer bis Mitternacht und beim Sichtbarwerden der Seite (Hintergrund-Tabs
  // und ein schlafender Rechner halten Timer an). Die gewählte Woche bleibt.
  const [today, setToday] = useState(() => formatDate(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      const now = formatDate(new Date());
      setToday((prev) => (prev === now ? prev : now));
    };
    const schedule = () => {
      clearTimeout(timer);
      const now = new Date();
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = setTimeout(() => {
        refresh();
        schedule();
      }, midnight.getTime() - now.getTime() + 50);
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      refresh();
      schedule();
    };
    schedule();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const d = new Date(windowStart);
        d.setDate(d.getDate() + i);
        return d;
      }),
    [windowStart]
  );

  // Fetch only — callers reset error/loading themselves beforehand (kept out
  // of here so the mount effect below never calls setState synchronously).
  // Nur die Antwort der zuletzt gestarteten Anfrage zählt: Blättert man schnell
  // oder lädt nach einer Bearbeitung neu, darf eine späte Antwort einer anderen
  // Woche die Anzeige nicht überschreiben. Beim Unmount verfällt die laufende.
  const latestRequest = useRef(0);
  const fetchMeals = useCallback(async () => {
    const request = ++latestRequest.current;
    const isCurrent = () => request === latestRequest.current;
    const start = formatDate(days[0]);
    const end = formatDate(days[6]);
    fetch(`/api/calendar?start=${start}&end=${end}`)
      .then((r) => (r.ok ? r.json() : r.text().then((t) => Promise.reject(new Error(`${r.status}: ${t}`)))))
      .then((data) => {
        if (!isCurrent()) return;
        setMeals(data);
        setLoadingMeals(false);
      })
      .catch((e) => {
        if (!isCurrent()) return;
        console.error("[calendar] fetch error:", e);
        setMeals([]);
        setError(true);
        setLoadingMeals(false);
      });
  }, [days]);

  useEffect(() => {
    fetchMeals();
    const requests = latestRequest;
    return () => {
      requests.current++;
    };
  }, [fetchMeals]);

  function navigate(dir: number) {
    setError(false);
    setActionError("");
    setLoadingMeals(true);
    setWindowStart((prev) => {
      const d = new Date(prev);
      d.setDate(d.getDate() + dir * 7);
      // Never navigate before today
      const minDate = todayDate();
      return d < minDate ? minDate : d;
    });
  }

  const canGoBack = useMemo(() => {
    const firstDay = formatDate(days[0]);
    return firstDay > today;
  }, [days, today]);

  function openPicker(date: string, mealType: MealType) {
    setActionError("");
    setPicker({ date, mealType });
  }

  const addMeal = useCallback(async (recipeId: string) => {
    if (!picker) return;
    setActionError("");
    const res = await request("/api/calendar", "POST", { date: picker.date, mealType: picker.mealType, recipeId });
    if (res.ok) {
      setPicker(null);
      setError(false);
      setLoadingMeals(true);
      fetchMeals();
    } else {
      // The picker stays open with the search text, so it shows the message.
      setActionError(tCommon("saveFailed"));
    }
  }, [picker, fetchMeals, tCommon]);

  const addRecipeDirectly = useCallback(async (date: string, mealType: string) => {
    if (!addRecipeId) return;
    setActionError("");
    const res = await request("/api/calendar", "POST", { date, mealType, recipeId: addRecipeId });
    if (res.ok) {
      router.replace("/calendar");
      setError(false);
      setLoadingMeals(true);
      fetchMeals();
    } else {
      setActionError(tCommon("saveFailed"));
    }
  }, [addRecipeId, fetchMeals, router, tCommon]);

  const removeMeal = useCallback(async (id: string) => {
    setActionError("");
    const res = await request(`/api/calendar?id=${id}`, "DELETE");
    if (!res.ok) {
      // No reload: offline it would empty the calendar.
      setActionError(tCommon("deleteFailed"));
      return;
    }
    setError(false);
    setLoadingMeals(true);
    fetchMeals();
  }, [fetchMeals, tCommon]);

  // Optimistic: the number changes on tap and is saved once tapping pauses,
  // so three quick taps are one save and one list refresh. A failed save
  // puts back the value from before the taps.
  const servingsSaves = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; before: number }>());
  const changeServings = useCallback((id: string, servings: number) => {
    const current = meals.find((m) => m.id === id)?.servings;
    if (current === undefined || servings < 1 || servings > MEAL_SERVINGS_MAX) return;
    setMeals((ms) => ms.map((m) => (m.id === id ? { ...m, servings } : m)));

    const pending = servingsSaves.current.get(id);
    if (pending) clearTimeout(pending.timer);
    const before = pending?.before ?? current;
    const timer = setTimeout(async () => {
      servingsSaves.current.delete(id);
      const res = await fetch("/api/calendar", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, servings }),
      }).catch(() => null);
      if (!res?.ok) {
        setMeals((ms) => ms.map((m) => (m.id === id ? { ...m, servings: before } : m)));
      }
    }, 600);
    servingsSaves.current.set(id, { timer, before });
  }, [meals]);

  const headerLabel = useMemo(() => {
    const start = days[0].toLocaleDateString(locale, { day: "numeric", month: "short" });
    const end = days[6].toLocaleDateString(locale, { day: "numeric", month: "short" });
    return `${start} – ${end}`;
  }, [days, locale]);

  return (
    <div className="overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-2 mb-4">
        <button
          onClick={() => navigate(-1)}
          disabled={!canGoBack}
          aria-label={t("prevWeek")}
          className="p-2 border rounded-lg hover:bg-stone-50 text-stone-500 flex-shrink-0 disabled:opacity-30 disabled:cursor-not-allowed transition-opacity"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <h2 className="font-semibold text-sm text-center flex-1 min-w-0">{headerLabel}</h2>
        <button
          onClick={() => navigate(1)}
          aria-label={t("nextWeek")}
          className="p-2 border rounded-lg hover:bg-stone-50 text-stone-500 flex-shrink-0"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 18l6-6-6-6" />
          </svg>
        </button>
      </div>

      {addRecipeId && addRecipeTitle && (
        <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-center justify-between">
          <p className="text-sm text-amber-800">
            <span className="font-medium">{addRecipeTitle}</span> — {t("tapToAssign")}
          </p>
          <button
            onClick={() => router.replace("/calendar")}
            className="text-amber-400 hover:text-amber-600 text-sm ml-2 flex-shrink-0"
          >✕</button>
        </div>
      )}

      {error && (
        <p className="text-sm text-red-500 mb-2">{tCommon("loadFailed")}</p>
      )}
      {actionError && !picker && (
        <p role="alert" className="text-sm text-red-500 mb-2">{actionError}</p>
      )}

      {loadingMeals ? (
        <Spinner label={tCommon("loading")} />
      ) : (
        <>
          {/* Mobile: vertical list */}
          <div className="md:hidden space-y-3">
            {days.map((day) => {
              const dateStr = formatDate(day);
              const isToday = dateStr === today;
              const isWeekend = day.getDay() === 0 || day.getDay() === 6;
              const dayLabel = day.toLocaleDateString(locale, { weekday: "short" });
              return (
                <div key={dateStr} className={`border rounded-xl p-3 ${isToday ? "border-amber-200 bg-white" : isWeekend ? "border-stone-200 bg-stone-50/60" : "border-stone-200 bg-white"}`}>
                  <div className="flex items-baseline justify-between mb-2.5 px-1">
                    <span className={`text-sm font-semibold ${isToday ? "text-amber-800" : isWeekend ? "text-stone-700" : "text-stone-900"}`}>{dayLabel}</span>
                    <span className={`text-xs tabular-nums ${isToday ? "text-amber-700" : "text-stone-400"}`}>{day.getDate()}.{day.getMonth() + 1}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {MEAL_TYPES.map((mt) => {
                      const slotMeals = meals.filter(
                        (m) => formatDate(new Date(m.date)) === dateStr && m.mealType === mt
                      );
                      return (
                        <MealSlot
                          key={mt}
                          mealType={mt}
                          meals={slotMeals}
                          onAdd={() => addRecipeId ? addRecipeDirectly(dateStr, mt) : openPicker(dateStr, mt)}
                          onRemove={removeMeal}
                          onServingsChange={changeServings}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop: 7-column card grid */}
          <div className="hidden md:block overflow-x-auto -mx-4 px-4 pb-2">
            <div className="grid grid-cols-7 gap-2" style={{ minWidth: 700 }}>
              {days.map((day) => {
                const dateStr = formatDate(day);
                const isToday = dateStr === today;
                const isWeekend = day.getDay() === 0 || day.getDay() === 6;
                const dayLabel = day.toLocaleDateString(locale, { weekday: "short" });

                const cardBg = isToday
                  ? "bg-amber-50/40 border-amber-200"
                  : isWeekend
                  ? "bg-stone-50/60 border-stone-200"
                  : "bg-white border-stone-200";

                const labelColor = isToday
                  ? "text-amber-700"
                  : isWeekend
                  ? "text-stone-700"
                  : "text-stone-900";

                const dateColor = isToday
                  ? "text-amber-500 font-medium"
                  : "text-stone-400";

                return (
                  <div key={dateStr} className={`rounded-xl border p-3 space-y-1.5 ${cardBg}`}>
                    <div className={`flex items-baseline justify-between px-1 pb-2 mb-1 border-b ${isToday ? "border-amber-200" : "border-stone-100"}`}>
                      <span className={`text-sm font-semibold ${labelColor}`}>{dayLabel}</span>
                      <span className={`text-xs tabular-nums ${dateColor}`}>{day.getDate()}.{day.getMonth() + 1}</span>
                    </div>
                    {MEAL_TYPES.map((mt) => {
                      const slotMeals = meals.filter(
                        (m) => formatDate(new Date(m.date)) === dateStr && m.mealType === mt
                      );
                      return (
                        <MealSlot
                          key={mt}
                          mealType={mt}
                          meals={slotMeals}
                          onAdd={() => addRecipeId ? addRecipeDirectly(dateStr, mt) : openPicker(dateStr, mt)}
                          onRemove={removeMeal}
                          onServingsChange={changeServings}
                        />
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {picker && (
        <RecipePicker
          onSelect={addMeal}
          onClose={() => {
            setPicker(null);
            setActionError("");
          }}
          error={actionError}
        />
      )}
    </div>
  );
}
