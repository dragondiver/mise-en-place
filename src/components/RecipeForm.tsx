"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import { translateApiError } from "@/lib/api-errors";
import { IngredientInput, type IngredientRow } from "./IngredientInput";
import { InstructionEditor } from "./InstructionEditor";
import { ImageUpload } from "./ImageUpload";
import { DEFAULT_CATEGORY } from "@/lib/categories";
import { request } from "@/lib/client-request";
import { CUISINES } from "@/lib/cuisines";

type RecipeSource = "manual" | "ai_generated" | "scanned";

type RecipeData = {
  title: string;
  description: string;
  servings: number;
  /** null = the field is empty. 0 is a time of zero minutes. */
  prepTime: number | null;
  cookTime: number | null;
  instructions: string[];
  tags: string[];
  ingredients: IngredientRow[];
  imageUrl?: string;
  sourceUrl?: string;
  source?: RecipeSource;
  /** Nur beim Bearbeiten: Küche des Rezepts (#157). null = keine. */
  cuisine?: string | null;
  /** Nur beim Bearbeiten: Küche wurde von Hand gesetzt, die KI ändert sie nicht. */
  cuisineManual?: boolean;
};

const defaultData: RecipeData = {
  title: "",
  description: "",
  servings: 4,
  prepTime: null,
  cookTime: null,
  instructions: [""],
  tags: [],
  ingredients: [{ clientId: crypto.randomUUID(), name: "", amount: 0, unit: "g", category: DEFAULT_CATEGORY }],
};

export function RecipeForm({
  initial,
  recipeId,
}: {
  initial?: Partial<RecipeData>;
  recipeId?: string;
}) {
  const t = useTranslations("recipe");
  const tErr = useTranslations("apiErrors");
  const tCuisine = useTranslations("cookbook.cuisines");
  const router = useRouter();
  const locale = useLocale();
  const [data, setData] = useState<RecipeData>({ ...defaultData, ...initial });
  const [initialCuisine] = useState<string | null>(initial?.cuisine ?? null);
  const [tagInput, setTagInput] = useState("");
  const [allTagNames, setAllTagNames] = useState<string[]>([]);
  const [tagSuggestions, setTagSuggestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/tags")
      .then((r) => (r.ok ? r.json() : []))
      .then((tags: { name: string }[]) => setAllTagNames(tags.map((t) => t.name)))
      .catch(() => {});
  }, []);

  function update<K extends keyof RecipeData>(key: K, value: RecipeData[K]) {
    setData((d) => ({ ...d, [key]: value }));
  }

  // Editing shows a stored 0; a new recipe (also one prefilled by an import) leaves it empty.
  const timeValue = (minutes: number | null) => (recipeId ? (minutes ?? "") : minutes || "");

  function addTag() {
    const tag = tagInput.trim().toLowerCase();
    if (tag && !data.tags.includes(tag)) {
      update("tags", [...data.tags, tag]);
    }
    setTagInput("");
    setTagSuggestions([]);
  }

  function addTagFromSuggestion(name: string) {
    if (!data.tags.includes(name)) {
      update("tags", [...data.tags, name]);
    }
    setTagInput("");
    setTagSuggestions([]);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const url = recipeId ? `/api/recipes/${recipeId}` : "/api/recipes";
    const method = recipeId ? "PUT" : "POST";

    // Die Küche geht nur mit, wenn man sie hier geändert hat. Ein unverändertes
    // KI-Urteil würde sonst beim Speichern zur Handwahl (#157).
    const { cuisine, cuisineManual: _cuisineManual, ...rest } = data;
    const cuisineChanged = Boolean(recipeId) && (cuisine ?? null) !== initialCuisine;

    const res = await request<{ id?: string }>(url, method, {
      ...rest,
      ...(cuisineChanged && { cuisine: cuisine ?? null }),
      // Editing: an emptied field goes as null, which clears it. Left out it would keep
      // the old value (#403). Creating leaves empty times out.
      ...(recipeId
        ? { description: data.description || null, sourceUrl: data.sourceUrl || null }
        : { prepTime: data.prepTime || undefined, cookTime: data.cookTime || undefined }),
    });

    setLoading(false);
    if (res.ok && res.data?.id) {
      router.push(`/${locale}/recipes/${res.data.id}`);
      router.refresh();
    } else {
      setError(translateApiError(tErr, res.code, t("saveFailed")));
    }
  }

  return (
    <form onSubmit={handleSubmit} className="max-w-2xl space-y-6">
      {error && (
        <p role="alert" className="text-red-500 text-sm bg-red-50 border border-red-200 rounded-lg px-4 py-2">
          {error}
        </p>
      )}

      <div>
        <label className="block text-sm font-medium mb-1">{t("imageLabel")}</label>
        <ImageUpload
          value={data.imageUrl}
          onChange={(url) => update("imageUrl", url)}
        />
      </div>

      <div>
        <label className="block text-sm font-medium mb-1">{t("title")} *</label>
        <input
          value={data.title}
          onChange={(e) => update("title", e.target.value)}
          required
          className="w-full border rounded-lg px-4 py-2"
        />
      </div>

      <div>
        <label className="block text-sm font-medium mb-1">{t("description")}</label>
        <textarea
          value={data.description}
          onChange={(e) => update("description", e.target.value)}
          rows={3}
          className="w-full border rounded-lg px-4 py-2"
        />
      </div>

      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <div>
          <label className="block text-xs font-medium mb-1 truncate">{t("servings")}</label>
          <input
            type="number"
            value={data.servings}
            onChange={(e) => update("servings", Number(e.target.value))}
            min={1}
            className="w-full border rounded-lg px-2 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1 truncate">{t("prepTime")}</label>
          <input
            type="number"
            value={timeValue(data.prepTime)}
            onChange={(e) => update("prepTime", e.target.value === "" ? null : Number(e.target.value))}
            min={0}
            placeholder={t("minutes")}
            className="w-full border rounded-lg px-2 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1 truncate">{t("cookTime")}</label>
          <input
            type="number"
            value={timeValue(data.cookTime)}
            onChange={(e) => update("cookTime", e.target.value === "" ? null : Number(e.target.value))}
            min={0}
            placeholder={t("minutes")}
            className="w-full border rounded-lg px-2 py-2 text-sm"
          />
        </div>
      </div>

      {recipeId && (
        <div>
          <label htmlFor="recipe-cuisine" className="block text-sm font-medium mb-1">{t("cuisine")}</label>
          <select
            id="recipe-cuisine"
            value={data.cuisine ?? ""}
            onChange={(e) => update("cuisine", e.target.value || null)}
            data-testid="recipe-cuisine"
            className="w-full sm:w-auto border rounded-lg px-3 py-2 text-sm bg-white"
          >
            <option value="">{t("cuisineNone")}</option>
            {CUISINES.map((c) => (
              <option key={c} value={c}>{tCuisine(c)}</option>
            ))}
          </select>
          <p className="text-xs text-stone-500 mt-1">
            {data.cuisineManual || (data.cuisine ?? null) !== initialCuisine ? t("cuisineHintManual") : t("cuisineHintAuto")}
          </p>
        </div>
      )}

      <div>
        <label className="block text-sm font-medium mb-1">{t("tags")}</label>
        <div className="flex flex-wrap gap-1 mb-2">
          {data.tags.map((tag) => (
            <span
              key={tag}
              className="px-2 py-0.5 bg-amber-100 text-amber-800 text-xs rounded-full flex items-center gap-1"
            >
              {tag}
              <button
                type="button"
                onClick={() => update("tags", data.tags.filter((t) => t !== tag))}
                className="text-amber-400 hover:text-amber-600"
                aria-label={t("removeTag", { tag })}
              >
                ✕
              </button>
            </span>
          ))}
        </div>
        <div className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <input
              value={tagInput}
              onChange={(e) => {
                const v = e.target.value;
                setTagInput(v);
                if (v) {
                  setTagSuggestions(
                    allTagNames.filter(
                      (n) => n.toLowerCase().includes(v.toLowerCase()) && !data.tags.includes(n)
                    )
                  );
                } else {
                  setTagSuggestions([]);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addTag();
                }
              }}
              placeholder={t("tagPlaceholder")}
              className="w-full border rounded px-3 py-1.5 text-sm"
            />
            {tagSuggestions.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-1 z-10 bg-white border rounded-lg shadow-md p-2 flex flex-wrap gap-1">
                {tagSuggestions.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => addTagFromSuggestion(name)}
                    className="px-2 py-0.5 bg-amber-100 text-amber-800 text-xs rounded-full hover:bg-amber-200"
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={addTag}
            className="text-sm text-stone-500 hover:text-stone-700 px-2 flex-shrink-0"
          >
            +
          </button>
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium mb-2">{t("ingredients")} *</label>
        <IngredientInput
          ingredients={data.ingredients}
          onChange={(v) => update("ingredients", v)}
        />
      </div>

      <div>
        <label className="block text-sm font-medium mb-2">{t("instructions")} *</label>
        <InstructionEditor
          steps={data.instructions}
          onChange={(v) => update("instructions", v)}
        />
      </div>

      <div>
        <label className="block text-sm font-medium mb-1">{t("sourceUrl")}</label>
        <input
          type="text"
          value={data.sourceUrl ?? ""}
          onChange={(e) => update("sourceUrl", e.target.value || undefined)}
          placeholder={t("sourceUrlPlaceholder")}
          className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 focus:border-transparent"
        />
      </div>

      <div className="flex gap-3 pt-2">
        <button
          type="submit"
          disabled={loading}
          className="bg-stone-900 text-white px-6 py-2 rounded-lg hover:bg-stone-800 disabled:opacity-50 font-medium"
        >
          {loading ? "..." : t("save")}
        </button>
        <button
          type="button"
          onClick={() => router.back()}
          className="px-6 py-2 rounded-lg border hover:bg-stone-50"
        >
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}
