"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations, useLocale } from "next-intl";
import { MealSlot } from "./MealSlot";
import { RecipePicker } from "./RecipePicker";

type Meal = {
  id: string;
  date: string;
  mealType: "breakfast" | "lunch" | "dinner" | "snack";
  servings: number;
  recipe: { id: string; title: string; imageUrl: string | null };
};

const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"] as const;

function getWeekStart(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatDate(d: Date): string {
  return d.toISOString().split("T")[0];
}

export function WeekCalendar() {
  const t = useTranslations("calendar");
  const locale = useLocale();
  const [weekStart, setWeekStart] = useState(() => getWeekStart(new Date()));
  const [meals, setMeals] = useState<Meal[]>([]);
  const [picker, setPicker] = useState<{ date: string; mealType: string } | null>(null);

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + i);
    return d;
  });

  const fetchMeals = useCallback(async () => {
    const start = formatDate(weekDays[0]);
    const end = formatDate(weekDays[6]);
    fetch(`/api/calendar?start=${start}&end=${end}`)
      .then((r) => (r.ok ? r.json() : []))
      .then(setMeals)
      .catch(() => setMeals([]));
  // weekDays is derived from weekStart; listing weekStart as dep avoids stale closure
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart]);

  useEffect(() => {
    fetchMeals();
  }, [fetchMeals]);

  function navigate(dir: number) {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + dir * 7);
    setWeekStart(d);
  }

  const addMeal = useCallback(async (recipeId: string) => {
    if (!picker) return;
    await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: picker.date,
        mealType: picker.mealType,
        recipeId,
      }),
    });
    setPicker(null);
    fetchMeals();
  }, [picker, fetchMeals]);

  const removeMeal = useCallback(async (id: string) => {
    await fetch(`/api/calendar?id=${id}`, { method: "DELETE" });
    fetchMeals();
  }, [fetchMeals]);

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <button onClick={() => navigate(-1)} className="px-3 py-1 border rounded hover:bg-gray-100 text-sm">
          {t("prevWeek")}
        </button>
        <h2 className="font-semibold">
          {weekDays[0].toLocaleDateString(locale)} – {weekDays[6].toLocaleDateString(locale)}
        </h2>
        <button onClick={() => navigate(1)} className="px-3 py-1 border rounded hover:bg-gray-100 text-sm">
          {t("nextWeek")}
        </button>
      </div>

      <div className="grid grid-cols-7 gap-2">
        {weekDays.map((day) => {
          const dateStr = formatDate(day);
          const dayLabel = day.toLocaleDateString(locale, { weekday: "short" });
          return (
            <div key={dateStr} className="space-y-1">
              <p className="text-center text-sm font-medium">
                {dayLabel}
                <br />
                <span className="text-gray-400 text-xs">{day.getDate()}.{day.getMonth() + 1}</span>
              </p>
              {MEAL_TYPES.map((mt) => {
                const meal = meals.find(
                  (m) => formatDate(new Date(m.date)) === dateStr && m.mealType === mt
                );
                return (
                  <MealSlot
                    key={mt}
                    mealType={mt}
                    meal={meal}
                    onAdd={() => setPicker({ date: dateStr, mealType: mt })}
                    onRemove={removeMeal}
                  />
                );
              })}
            </div>
          );
        })}
      </div>

      {picker && (
        <RecipePicker
          onSelect={addMeal}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
}
