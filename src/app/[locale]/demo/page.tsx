"use client";

import { useMemo, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import Link from "next/link";

/* ------------------------------------------------------------------ */
/* Sample data — drives the interactive wizard (no backend, no auth).  */
/* ------------------------------------------------------------------ */

type Ingredient = { name: string; qty: number; unit: string };
type SampleRecipe = { id: string; emoji: string; title: string; ingredients: Ingredient[] };

const SAMPLE: Record<"de" | "en", SampleRecipe[]> = {
  de: [
    { id: "pasta", emoji: "🍝", title: "Tomaten-Pasta", ingredients: [
      { name: "Spaghetti", qty: 500, unit: "g" },
      { name: "Tomaten", qty: 6, unit: "Stk" },
      { name: "Knoblauch", qty: 2, unit: "Zehen" },
      { name: "Olivenöl", qty: 3, unit: "EL" },
    ]},
    { id: "curry", emoji: "🍛", title: "Gemüse-Curry", ingredients: [
      { name: "Reis", qty: 300, unit: "g" },
      { name: "Kokosmilch", qty: 1, unit: "Dose" },
      { name: "Knoblauch", qty: 2, unit: "Zehen" },
      { name: "Paprika", qty: 2, unit: "Stk" },
    ]},
    { id: "salad", emoji: "🥗", title: "Bunter Salat", ingredients: [
      { name: "Tomaten", qty: 4, unit: "Stk" },
      { name: "Paprika", qty: 1, unit: "Stk" },
      { name: "Olivenöl", qty: 2, unit: "EL" },
      { name: "Feta", qty: 200, unit: "g" },
    ]},
    { id: "soup", emoji: "🍲", title: "Kürbissuppe", ingredients: [
      { name: "Kürbis", qty: 1, unit: "Stk" },
      { name: "Kokosmilch", qty: 1, unit: "Dose" },
      { name: "Knoblauch", qty: 1, unit: "Zehe" },
      { name: "Olivenöl", qty: 1, unit: "EL" },
    ]},
  ],
  en: [
    { id: "pasta", emoji: "🍝", title: "Tomato pasta", ingredients: [
      { name: "Spaghetti", qty: 500, unit: "g" },
      { name: "Tomatoes", qty: 6, unit: "pcs" },
      { name: "Garlic", qty: 2, unit: "cloves" },
      { name: "Olive oil", qty: 3, unit: "tbsp" },
    ]},
    { id: "curry", emoji: "🍛", title: "Veggie curry", ingredients: [
      { name: "Rice", qty: 300, unit: "g" },
      { name: "Coconut milk", qty: 1, unit: "can" },
      { name: "Garlic", qty: 2, unit: "cloves" },
      { name: "Bell pepper", qty: 2, unit: "pcs" },
    ]},
    { id: "salad", emoji: "🥗", title: "Garden salad", ingredients: [
      { name: "Tomatoes", qty: 4, unit: "pcs" },
      { name: "Bell pepper", qty: 1, unit: "pcs" },
      { name: "Olive oil", qty: 2, unit: "tbsp" },
      { name: "Feta", qty: 200, unit: "g" },
    ]},
    { id: "soup", emoji: "🍲", title: "Pumpkin soup", ingredients: [
      { name: "Pumpkin", qty: 1, unit: "pcs" },
      { name: "Coconut milk", qty: 1, unit: "can" },
      { name: "Garlic", qty: 1, unit: "clove" },
      { name: "Olive oil", qty: 1, unit: "tbsp" },
    ]},
  ],
};

const DAYS: Record<"de" | "en", string[]> = {
  de: ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"],
  en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
};

/* ------------------------------------------------------------------ */

function FeatureCard({ emoji, title, body }: { emoji: string; title: string; body: string }) {
  return (
    <div className="bg-white rounded-2xl border border-stone-200 p-6 shadow-sm">
      <div className="text-3xl mb-3">{emoji}</div>
      <h3 className="font-semibold text-stone-900 mb-1.5">{title}</h3>
      <p className="text-sm text-stone-500 leading-relaxed">{body}</p>
    </div>
  );
}

function Wizard() {
  const t = useTranslations("landing");
  const locale = (useLocale() === "en" ? "en" : "de") as "de" | "en";
  const recipes = SAMPLE[locale];
  const days = DAYS[locale];

  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [assignments, setAssignments] = useState<Record<string, string>>({}); // recipeId -> day

  const selectedRecipes = recipes.filter((r) => selected.includes(r.id));

  // Step 3: aggregate ingredients across selected recipes (the "magic").
  const shoppingList = useMemo(() => {
    const map = new Map<string, Ingredient>();
    for (const r of selectedRecipes) {
      for (const ing of r.ingredients) {
        const key = `${ing.name}|${ing.unit}`;
        const existing = map.get(key);
        if (existing) existing.qty += ing.qty;
        else map.set(key, { ...ing });
      }
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, locale));
  }, [selectedRecipes, locale]);

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function reset() {
    setStep(0);
    setSelected([]);
    setAssignments({});
  }

  const canNext = step === 0 ? selected.length > 0 : true;
  const steps = [t("step1"), t("step2"), t("step3")];

  return (
    <div className="bg-stone-50 rounded-3xl border border-stone-200 p-6 sm:p-8">
      {/* Stepper */}
      <div className="flex items-center justify-center gap-2 mb-6">
        {steps.map((label, i) => (
          <div key={label} className="flex items-center gap-2">
            <div
              className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                i === step
                  ? "bg-amber-600 text-white"
                  : i < step
                    ? "bg-amber-100 text-amber-800"
                    : "bg-white border border-stone-200 text-stone-400"
              }`}
            >
              <span className="w-4 h-4 rounded-full bg-white/30 flex items-center justify-center text-[10px]">
                {i < step ? "✓" : i + 1}
              </span>
              <span className="hidden sm:inline">{label}</span>
            </div>
            {i < steps.length - 1 && <div className="w-4 h-px bg-stone-300" />}
          </div>
        ))}
      </div>

      {/* Step 1 — pick recipes */}
      {step === 0 && (
        <div>
          <p className="text-sm text-stone-500 mb-4 text-center">{t("step1Hint")}</p>
          <div className="grid grid-cols-2 gap-3">
            {recipes.map((r) => {
              const on = selected.includes(r.id);
              return (
                <button
                  key={r.id}
                  onClick={() => toggle(r.id)}
                  aria-pressed={on}
                  className={`text-left rounded-2xl border p-4 transition-all ${
                    on
                      ? "border-amber-500 bg-amber-50 ring-1 ring-amber-500"
                      : "border-stone-200 bg-white hover:border-stone-300"
                  }`}
                >
                  <div className="text-2xl mb-1">{r.emoji}</div>
                  <div className="text-sm font-medium text-stone-900">{r.title}</div>
                  <div className="text-xs text-stone-400 mt-0.5">{r.ingredients.length} {locale === "de" ? "Zutaten" : "ingredients"}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Step 2 — assign to days */}
      {step === 1 && (
        <div>
          <p className="text-sm text-stone-500 mb-4 text-center">{t("step2Hint")}</p>
          <div className="space-y-3">
            {selectedRecipes.map((r) => (
              <div key={r.id} className="bg-white rounded-2xl border border-stone-200 p-3">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xl">{r.emoji}</span>
                  <span className="text-sm font-medium text-stone-900">{r.title}</span>
                  <span className="ml-auto text-xs text-stone-400">
                    {assignments[r.id] ?? t("unassigned")}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {days.map((d) => (
                    <button
                      key={d}
                      onClick={() => setAssignments((a) => ({ ...a, [r.id]: d }))}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                        assignments[r.id] === d
                          ? "bg-indigo-600 text-white"
                          : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Step 3 — shopping list */}
      {step === 2 && (
        <div>
          <p className="text-sm text-stone-500 mb-1 text-center">{t("step3Hint")}</p>
          <p className="text-xs text-amber-700 mb-4 text-center">
            {t("shopHint", { count: shoppingList.length })}
          </p>
          <div className="bg-white rounded-2xl border border-stone-200 divide-y divide-stone-100">
            {shoppingList.map((ing) => (
              <div key={`${ing.name}|${ing.unit}`} className="flex items-center gap-3 px-4 py-2.5">
                <span className="w-4 h-4 rounded border border-stone-300 flex-shrink-0" />
                <span className="text-sm text-stone-700 flex-1">{ing.name}</span>
                <span className="text-xs text-stone-400 tabular-nums">
                  {ing.qty} {ing.unit}
                </span>
              </div>
            ))}
          </div>
          <Link
            href="/login"
            className="mt-5 block text-center bg-amber-600 text-white rounded-xl px-4 py-3 text-sm font-medium hover:bg-amber-700 transition-colors"
          >
            {t("finishCta")}
          </Link>
        </div>
      )}

      {/* Controls */}
      <div className="flex items-center justify-between mt-6">
        {step > 0 ? (
          <button
            onClick={() => setStep((s) => s - 1)}
            className="text-sm text-stone-500 hover:text-stone-700 px-3 py-2"
          >
            ← {t("back")}
          </button>
        ) : (
          <span className="text-xs text-stone-400">
            {selected.length > 0 ? t("selectedCount", { count: selected.length }) : ""}
          </span>
        )}

        {step < 2 ? (
          <button
            onClick={() => canNext && setStep((s) => s + 1)}
            disabled={!canNext}
            className="bg-stone-900 text-white rounded-xl px-5 py-2.5 text-sm font-medium hover:bg-stone-800 transition-colors disabled:opacity-40"
          >
            {t("next")} →
          </button>
        ) : (
          <button
            onClick={reset}
            className="text-sm text-stone-500 hover:text-stone-700 px-3 py-2"
          >
            ↺ {t("restart")}
          </button>
        )}
      </div>
    </div>
  );
}

export default function DemoPage() {
  const t = useTranslations("landing");

  return (
    <div className="min-h-screen bg-stone-50">
      {/* Top bar */}
      <header className="max-w-5xl mx-auto px-4 py-5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <svg viewBox="0 0 64 64" fill="none" className="w-8 h-8 text-amber-600" aria-hidden="true">
            <circle cx="32" cy="34" r="18" stroke="currentColor" strokeWidth="2.5" />
            <circle cx="32" cy="34" r="12" stroke="currentColor" strokeWidth="2" opacity="0.5" />
            <path d="M16 14v20M16 14c2 0 4 2 4 5s-2 5-4 5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M48 14v6m0 0v14m0-14h-3m3 0h3" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
          <span className="font-semibold text-stone-900" style={{ fontFamily: "var(--font-display)" }}>
            Mise en Place
          </span>
        </div>
        <Link
          href="/login"
          className="text-sm font-medium text-stone-600 hover:text-stone-900 transition-colors"
        >
          {t("signIn")}
        </Link>
      </header>

      <main className="max-w-5xl mx-auto px-4 pb-20">
        {/* Hero */}
        <section className="text-center pt-10 pb-14">
          <span className="inline-block text-xs font-medium text-amber-700 bg-amber-100 rounded-full px-3 py-1 mb-5">
            {t("badge")}
          </span>
          <h1
            className="text-4xl sm:text-5xl font-bold text-stone-900 leading-tight max-w-2xl mx-auto"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {t("heroTitle")}
          </h1>
          <p className="text-stone-500 text-base sm:text-lg mt-5 max-w-xl mx-auto leading-relaxed">
            {t("heroSubtitle")}
          </p>
          <div className="flex items-center justify-center gap-3 mt-8">
            <Link
              href="/login"
              className="bg-amber-600 text-white rounded-xl px-6 py-3 text-sm font-medium hover:bg-amber-700 transition-colors"
            >
              {t("ctaPrimary")}
            </Link>
            <a
              href="#wizard"
              className="bg-white border border-stone-200 text-stone-700 rounded-xl px-6 py-3 text-sm font-medium hover:bg-stone-50 transition-colors"
            >
              {t("ctaSecondary")}
            </a>
          </div>
        </section>

        {/* Video */}
        <section className="mb-20">
          <div className="text-center mb-6">
            <h2 className="text-2xl font-semibold text-stone-900" style={{ fontFamily: "var(--font-display)" }}>
              {t("videoTitle")}
            </h2>
            <p className="text-stone-500 text-sm mt-2">{t("videoSubtitle")}</p>
          </div>
          {/* 16:9 placeholder — replace with a real <video>/<iframe> when ready */}
          <div className="relative w-full rounded-3xl overflow-hidden border border-stone-200 bg-gradient-to-br from-amber-50 to-stone-100 shadow-sm aspect-video flex items-center justify-center">
            <button
              type="button"
              className="group flex flex-col items-center gap-3"
              aria-label={t("videoPlay")}
            >
              <span className="w-16 h-16 rounded-full bg-white shadow-md flex items-center justify-center group-hover:scale-105 transition-transform">
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-7 h-7 text-amber-600 ml-1">
                  <path d="M8 5v14l11-7z" />
                </svg>
              </span>
              <span className="text-sm font-medium text-stone-600">{t("videoPlay")}</span>
            </button>
            <span className="absolute bottom-3 right-4 text-xs text-stone-400">{t("videoCaption")}</span>
          </div>
        </section>

        {/* Features */}
        <section className="mb-20">
          <h2
            className="text-2xl font-semibold text-stone-900 text-center mb-8"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {t("featuresTitle")}
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <FeatureCard emoji="📷" title={t("feature1Title")} body={t("feature1Body")} />
            <FeatureCard emoji="✨" title={t("feature2Title")} body={t("feature2Body")} />
            <FeatureCard emoji="🗓️" title={t("feature3Title")} body={t("feature3Body")} />
            <FeatureCard emoji="🛒" title={t("feature4Title")} body={t("feature4Body")} />
          </div>
        </section>

        {/* Interactive wizard */}
        <section id="wizard" className="mb-20 scroll-mt-6">
          <div className="text-center mb-6">
            <h2 className="text-2xl font-semibold text-stone-900" style={{ fontFamily: "var(--font-display)" }}>
              {t("wizardTitle")}
            </h2>
            <p className="text-stone-500 text-sm mt-2">{t("wizardSubtitle")}</p>
          </div>
          <div className="max-w-xl mx-auto">
            <Wizard />
          </div>
        </section>

        {/* Final CTA */}
        <section className="text-center bg-stone-900 rounded-3xl px-6 py-14">
          <h2 className="text-2xl sm:text-3xl font-semibold text-white" style={{ fontFamily: "var(--font-display)" }}>
            {t("finalTitle")}
          </h2>
          <p className="text-stone-300 text-sm mt-3 max-w-md mx-auto">{t("finalSubtitle")}</p>
          <Link
            href="/login"
            className="inline-block mt-7 bg-amber-500 text-stone-900 rounded-xl px-7 py-3 text-sm font-semibold hover:bg-amber-400 transition-colors"
          >
            {t("finalCta")}
          </Link>
        </section>

        <p className="text-center text-xs text-stone-400 mt-10">{t("footer")}</p>
      </main>
    </div>
  );
}
