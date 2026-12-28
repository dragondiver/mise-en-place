"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useParams, useRouter } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import { translateApiError } from "@/lib/api-errors";
import Link from "next/link";
import Image from "next/image";
import { ServingsAdjuster } from "@/components/ServingsAdjuster";
import { useWakeLock } from "@/hooks/useWakeLock";
import type { SimilarRecipe } from "@/lib/kochbuch";
import { request } from "@/lib/client-request";
import { formatAmount } from "@/lib/format-amount";
import { isHttpUrl } from "@/lib/is-http-url";
import { buildRecipeTabs } from "@/lib/recipe-tabs";
import { monthRanges } from "@/lib/cuisines";
import { useUnitLabel } from "@/lib/use-unit-label";

type RecipeComponent = {
  name: string;
  emoji?: string;
  ingredients: Array<{ name: string; amount?: number; unit?: string }>;
  instructions: string[];
};

type RecipeDetail = {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  servings: number;
  prepTime: number | null;
  cookTime: number | null;
  instructions: string[];
  components: RecipeComponent[] | null;
  tags: { tag: { name: string } }[];
  ingredients: {
    id: string;
    amount: string;
    unit: string;
    ingredient: { name: string };
  }[];
  favorites: { userId: string }[];
  caloriesPerServing: string | null;
  proteinPerServing: string | null;
  fatPerServing: string | null;
  saturatedFatPerServing: string | null;
  carbsPerServing: string | null;
  sugarPerServing: string | null;
  fiberPerServing: string | null;
  rating: number | null;
  sourceUrl: string | null;
  cuisine: string | null;
  diet: "vegan" | "vegetarisch" | "fleisch" | null;
  seasonMonths: number[];
  notes: {
    id: string;
    text: string;
    createdAt: string;
    user: { name: string };
  }[];
};

function monthName(m: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2026, m - 1, 15)));
}

// localStorage as an external store: a same-tab custom event drives re-reads
// since the native `storage` event only fires in *other* tabs.
const WAKE_LOCK_EVENT = "recipe-wake-lock-change";
function subscribeWakeLock(callback: () => void) {
  window.addEventListener(WAKE_LOCK_EVENT, callback);
  return () => window.removeEventListener(WAKE_LOCK_EVENT, callback);
}
function getWakeLockSnapshot() {
  return localStorage.getItem("recipe-wake-lock") === "true";
}
function getWakeLockServerSnapshot() {
  return false;
}
function setWakeLockStorage(value: boolean) {
  localStorage.setItem("recipe-wake-lock", String(value));
  window.dispatchEvent(new Event(WAKE_LOCK_EVENT));
}

export default function RecipeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations("recipe");
  const tCuisines = useTranslations("cookbook.cuisines");
  const tCommon = useTranslations("common");
  const tErr = useTranslations("apiErrors");
  const unitLabel = useUnitLabel();
  const [recipe, setRecipe] = useState<RecipeDetail | null>(null);
  const [multiplier, setMultiplier] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [rating, setRating] = useState<number | null>(null);
  const [ratingHover, setRatingHover] = useState<number | null>(null);
  const [notes, setNotes] = useState<RecipeDetail["notes"]>([]);
  const [similar, setSimilar] = useState<SimilarRecipe[]>([]);
  const [noteText, setNoteText] = useState("");
  const [addingNote, setAddingNote] = useState(false);
  const [activeComponent, setActiveComponent] = useState<number | "alle">("alle");
  const [deletingNoteId, setDeletingNoteId] = useState<string | null>(null);
  const [favError, setFavError] = useState("");
  const [ratingError, setRatingError] = useState("");
  const [noteError, setNoteError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Letzte vom Server bestätigte Bewertung: dahin wird nach einem Fehler zurückgesetzt.
  const savedRating = useRef<number | null>(null);

  useEffect(() => {
    fetch(`/api/recipes/${id}`)
      .then((r) => {
        if (!r.ok) { setError("not_found"); return; }
        return r.json();
      })
      .then((data) => {
        if (data) {
          setRecipe(data);
          setRating(data.rating);
          savedRating.current = data.rating;
          setNotes(data.notes ?? []);
        }
      })
      .catch(() => setError("load_failed"));
    // Nur eine Zugabe: Schlägt das fehl, fehlt der Abschnitt, das Rezept steht trotzdem.
    fetch(`/api/recipes/${id}/similar`)
      .then((r) => (r.ok ? r.json() : []))
      .then(setSimilar)
      .catch(() => setSimilar([]));
  }, [id]);

  const wakeLockOn = useSyncExternalStore(subscribeWakeLock, getWakeLockSnapshot, getWakeLockServerSnapshot);
  const { supported: wakeLockSupported } = useWakeLock(wakeLockOn);
  function toggleWakeLock() {
    setWakeLockStorage(!wakeLockOn);
  }

  if (error) return <p className="text-red-500">{tCommon("error")}</p>;
  if (!recipe) {
    return <p className="text-stone-400">{tCommon("loading")}</p>;
  }

  const isFav = recipe.favorites.length > 0;

  async function toggleFav() {
    setFavError("");
    const res = await request(`/api/recipes/${id}/favorite`, isFav ? "DELETE" : "POST");
    if (!res.ok) {
      setFavError(translateApiError(tErr, res.code, tCommon("saveFailed")));
      return;
    }
    const updated = await fetch(`/api/recipes/${id}`).then((r) => r.json()).catch(() => null);
    if (updated && !updated.error) setRecipe(updated);
  }

  async function handleDelete() {
    setDeleting(true);
    setDeleteError("");
    const res = await request(`/api/recipes/${id}`, "DELETE");
    if (res.ok) {
      router.push(`/${locale}`);
    } else {
      // Status 0: keine Antwort, eine HTTP-Nummer gäbe es nicht zu nennen.
      const fallback =
        res.status >= 400
          ? t("deleteFailed", { status: res.status })
          : res.status
            ? tCommon("deleteFailed")
            : t("deleteNoConnection");
      setDeleteError(translateApiError(tErr, res.code, fallback));
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      setUploadError(t("invalidImageType"));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError(t("imageTooLarge"));
      return;
    }

    setUploading(true);
    setUploadError("");
    let apiCode: unknown;

    try {
      const uploadRes = await fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentType: file.type, fileSize: file.size }),
      });
      if (!uploadRes.ok) {
        const data = await uploadRes.json().catch(() => ({})) as { error?: unknown };
        apiCode = data.error;
        throw new Error("upload_init_failed");
      }

      const { signedUrl, publicUrl } = await uploadRes.json() as { signedUrl: string; publicUrl: string };

      const putRes = await fetch(signedUrl, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type },
      });
      if (!putRes.ok) throw new Error("upload_failed");

      const patchRes = await fetch(`/api/recipes/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageUrl: publicUrl }),
      });
      if (!patchRes.ok) {
        const data = await patchRes.json().catch(() => ({})) as { error?: unknown };
        apiCode = data.error;
        throw new Error("save_failed");
      }

      setRecipe((prev) => prev ? { ...prev, imageUrl: publicUrl } : prev);
    } catch {
      setUploadError(translateApiError(tErr, apiCode, t("uploadFailed")));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleRating(value: number) {
    setRating(value);
    setRatingError("");
    const res = await request(`/api/recipes/${id}`, "PUT", { rating: value });
    if (res.ok) {
      savedRating.current = value;
    } else {
      setRating(savedRating.current);
      setRatingError(translateApiError(tErr, res.code, tCommon("saveFailed")));
    }
  }

  async function handleAddNote() {
    if (!noteText.trim()) return;
    setAddingNote(true);
    setNoteError("");
    const res = await request<RecipeDetail["notes"][number]>(`/api/recipes/${id}/notes`, "POST", {
      text: noteText.trim(),
    });
    const newNote = res.data;
    if (newNote) {
      setNotes((prev) => [newNote, ...prev]);
      setNoteText("");
    } else {
      setNoteError(translateApiError(tErr, res.code, tCommon("saveFailed")));
    }
    setAddingNote(false);
  }

  async function handleDeleteNote(noteId: string) {
    setDeletingNoteId(noteId);
    setNoteError("");
    const res = await request(`/api/recipes/${id}/notes/${noteId}`, "DELETE");
    if (res.ok) setNotes((prev) => prev.filter((n) => n.id !== noteId));
    else setNoteError(translateApiError(tErr, res.code, tCommon("saveFailed")));
    setDeletingNoteId(null);
  }

  const componentTabs =
    recipe.components && recipe.components.length > 1
      ? buildRecipeTabs(recipe.ingredients, recipe.components, t("otherIngredients"))
      : null;
  const amountText = (value: number) => formatAmount(value, locale);
  // Steps the open tab shows itself; empty on "all" and without tabs.
  const openSteps =
    componentTabs && activeComponent !== "alle"
      ? componentTabs[activeComponent].instructions.filter((step) => step.trim())
      : [];

  return (
    <div className="max-w-3xl space-y-6">
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        disabled={uploading}
        className="relative w-full group block text-left"
        aria-label={recipe.imageUrl ? t("changeImage") : t("uploadImage")}
      >
        {recipe.imageUrl ? (
          <div className="relative w-full h-64 rounded-xl overflow-hidden">
            <Image
              src={recipe.imageUrl}
              alt={recipe.title}
              fill
              unoptimized
              className="object-cover"
            />
            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
              <span className="opacity-0 group-hover:opacity-100 transition-opacity bg-white/90 text-stone-800 text-sm font-medium px-3 py-1.5 rounded-lg flex items-center gap-1.5">
                <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                  <path fillRule="evenodd" d="M1 8a2 2 0 0 1 2-2h.93a2 2 0 0 0 1.664-.89l.812-1.22A2 2 0 0 1 8.07 3h3.86a2 2 0 0 1 1.664.89l.812 1.22A2 2 0 0 0 16.07 6H17a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8Zm13.5 3a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM10 14a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" clipRule="evenodd" />
                </svg>
                {uploading ? t("uploading") : t("changeImage")}
              </span>
            </div>
          </div>
        ) : (
          <div className="w-full h-48 rounded-xl bg-gradient-to-br from-amber-50 to-stone-100 flex flex-col items-center justify-center gap-2 border-2 border-dashed border-stone-200 group-hover:border-amber-400 transition-colors">
            {uploading ? (
              <p className="text-sm text-stone-400">{t("uploading")}</p>
            ) : (
              <>
                <svg viewBox="0 0 20 20" fill="currentColor" className="w-8 h-8 text-stone-300 group-hover:text-amber-400 transition-colors">
                  <path fillRule="evenodd" d="M1 8a2 2 0 0 1 2-2h.93a2 2 0 0 0 1.664-.89l.812-1.22A2 2 0 0 1 8.07 3h3.86a2 2 0 0 1 1.664.89l.812 1.22A2 2 0 0 0 16.07 6H17a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8Zm13.5 3a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM10 14a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" clipRule="evenodd" />
                </svg>
                <p className="text-sm text-stone-400 group-hover:text-amber-600 transition-colors">{t("uploadImage")}</p>
              </>
            )}
          </div>
        )}
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handlePhotoUpload}
        className="hidden"
      />
      {uploadError && <p className="text-red-500 text-sm -mt-4">{uploadError}</p>}

      <div className="flex items-start justify-between gap-4">
        <h1 className="text-3xl font-bold">{recipe.title}</h1>
        <div className="flex items-center gap-2 flex-shrink-0">
          {wakeLockSupported && (
            <button
              onClick={toggleWakeLock}
              className={`transition-colors ${wakeLockOn ? "text-amber-500" : "text-stone-300 hover:text-amber-400"}`}
              aria-label={wakeLockOn ? t("wakeLockDisable") : t("wakeLockEnable")}
              title={wakeLockOn ? t("wakeLockOn") : t("wakeLockOff")}
            >
              {wakeLockOn ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-6 h-6">
                  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                  <circle cx="12" cy="12" r="3" fill="currentColor" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-6 h-6">
                  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              )}
            </button>
          )}
          <button
            onClick={toggleFav}
            className={`transition-colors ${isFav ? "text-amber-500" : "text-stone-300 hover:text-amber-400"}`}
            aria-label={isFav ? t("removeFavorite") : t("addFavorite")}
          >
            <svg viewBox="0 0 24 24" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-6 h-6"
              fill={isFav ? "currentColor" : "none"} stroke="currentColor">
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>
          </button>
        </div>
      </div>

      {favError && <p role="alert" className="text-red-500 text-sm">{favError}</p>}

      {recipe.description && (
        <p className="text-stone-600">{recipe.description}</p>
      )}

      {/* Rating */}
      <div className="space-y-2">
        <div className="flex items-center gap-3">
          <p className="text-sm font-medium text-stone-700">{t("rating")}</p>
          {!rating && <p className="text-xs text-stone-400">{t("ratingUnset")}</p>}
        </div>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              onClick={() => handleRating(star)}
              onMouseEnter={() => setRatingHover(star)}
              onMouseLeave={() => setRatingHover(null)}
              aria-label={`${star} ${t("rating")}`}
              className="p-1 -m-1 rounded transition-transform hover:scale-110"
            >
              <svg viewBox="0 0 24 24" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-7 h-7"
                fill={(ratingHover ?? rating ?? 0) >= star ? "currentColor" : "none"}
                stroke="currentColor"
                style={{ color: (ratingHover ?? rating ?? 0) >= star ? "#f59e0b" : "#d6d3d1", transition: "color 0.1s" }}>
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
            </button>
          ))}
        </div>
        {ratingError && <p role="alert" className="text-red-500 text-sm">{ratingError}</p>}
      </div>

      <div className="flex flex-wrap gap-4 text-sm text-stone-400">
        {recipe.prepTime != null && recipe.prepTime > 0 && (
          <span>
            {t("prepTime")}: {recipe.prepTime} {t("minutes")}
          </span>
        )}
        {recipe.cookTime != null && recipe.cookTime > 0 && (
          <span>
            {t("cookTime")}: {recipe.cookTime} {t("minutes")}
          </span>
        )}
        {recipe.sourceUrl && !isHttpUrl(recipe.sourceUrl) && (
          <span className="break-all">
            {t("sourceUrlLabel")}: {recipe.sourceUrl}
          </span>
        )}
        {recipe.sourceUrl && isHttpUrl(recipe.sourceUrl) && (
          <a
            href={recipe.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-amber-600 hover:text-amber-700 transition-colors"
          >
            <svg viewBox="0 0 20 20" fill="currentColor" className="w-3.5 h-3.5">
              <path fillRule="evenodd" d="M4.25 5.5a.75.75 0 00-.75.75v8.5c0 .414.336.75.75.75h8.5a.75.75 0 00.75-.75v-4a.75.75 0 011.5 0v4A2.25 2.25 0 0112.75 17h-8.5A2.25 2.25 0 012 14.75v-8.5A2.25 2.25 0 014.25 4h5a.75.75 0 010 1.5h-5z" clipRule="evenodd" />
              <path fillRule="evenodd" d="M6.194 12.753a.75.75 0 001.06.053L16.5 4.44v2.81a.75.75 0 001.5 0v-4.5a.75.75 0 00-.75-.75h-4.5a.75.75 0 000 1.5h2.553l-9.056 8.194a.75.75 0 00-.053 1.06z" clipRule="evenodd" />
            </svg>
            {t("sourceUrlLabel")}
          </a>
        )}
      </div>

      {recipe.caloriesPerServing && (
        <div className="text-sm text-stone-500 space-y-0.5">
          <p>
            ~{Math.round(Number(recipe.caloriesPerServing))} {t("nutritionCalories")}
            {recipe.proteinPerServing && (
              <> · {Number(recipe.proteinPerServing).toFixed(1)} g {t("nutritionProtein")}</>
            )}
            {recipe.fatPerServing && (
              <> · {Number(recipe.fatPerServing).toFixed(1)} g {t("nutritionFat")}</>
            )}
            {recipe.carbsPerServing && (
              <> · {Number(recipe.carbsPerServing).toFixed(1)} g {t("nutritionCarbs")}</>
            )}
          </p>
          {(recipe.saturatedFatPerServing || recipe.sugarPerServing || recipe.fiberPerServing) && (
            <p className="text-stone-400 text-xs">
              {t("nutritionSaturatedFat")}: {Number(recipe.saturatedFatPerServing ?? 0).toFixed(1)} g
              {recipe.sugarPerServing && (
                <> · {t("nutritionSugar")}: {Number(recipe.sugarPerServing).toFixed(1)} g</>
              )}
              {recipe.fiberPerServing && (
                <> · {t("nutritionFiber")}: {Number(recipe.fiberPerServing).toFixed(1)} g</>
              )}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-1">
        {recipe.tags.map(({ tag }) => (
          <span
            key={tag.name}
            className="px-2 py-0.5 bg-amber-100 text-amber-800 text-xs rounded-full"
          >
            {tag.name}
          </span>
        ))}
      </div>

      {(recipe.cuisine || recipe.diet || recipe.seasonMonths.length > 0) && (
        <p className="text-stone-500 text-sm" data-testid="recipe-profile">
          {[
            recipe.cuisine && `${t("profileCuisine")}: ${tCuisines(recipe.cuisine)}`,
            recipe.diet && `${t("profileDiet")}: ${t(`diets.${recipe.diet}`)}`,
            recipe.seasonMonths.length > 0 &&
              `${t("profileSeason")}: ${
                recipe.seasonMonths.length === 12
                  ? t("seasonAllYear")
                  : monthRanges(recipe.seasonMonths)
                      .map(([a, b]) => (a === b ? monthName(a, locale) : `${monthName(a, locale)}–${monthName(b, locale)}`))
                      .join(", ")
              }`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}

      <ServingsAdjuster
        baseServings={recipe.servings}
        onChange={setMultiplier}
      />

      {componentTabs ? (
        <div>
          {/* Pill-Tab-Navigation */}
          <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 scrollbar-none">
            {componentTabs.map((comp, i) => (
              <button
                key={i}
                onClick={() => setActiveComponent(i)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium whitespace-nowrap transition-colors flex-shrink-0 ${
                  activeComponent === i
                    ? "bg-amber-100 text-amber-800 border border-amber-300"
                    : "bg-stone-100 text-stone-500 hover:text-stone-700 border border-transparent"
                }`}
              >
                {comp.emoji && <span>{comp.emoji}</span>}
                {comp.name}
              </button>
            ))}
            <button
              onClick={() => setActiveComponent("alle")}
              className={`flex items-center px-3 py-1.5 rounded-full text-sm font-medium whitespace-nowrap transition-colors flex-shrink-0 ${
                activeComponent === "alle"
                  ? "bg-amber-100 text-amber-800 border border-amber-300"
                  : "bg-stone-100 text-stone-500 hover:text-stone-700 border border-transparent"
              }`}
            >
              {t("componentAll")}
            </button>
          </div>

          {/* Tab-Inhalt: einzelne Komponente */}
          {activeComponent !== "alle" && (() => {
            const comp = componentTabs[activeComponent];
            return (
              <div className="mt-4 space-y-5">
                {comp.ingredients.length > 0 && (
                  <div>
                    <h2 className="text-base font-semibold text-stone-500 uppercase tracking-wide text-xs mb-2">{t("ingredients")}</h2>
                    <ul className="space-y-1">
                      {comp.ingredients.map((ing, j) => {
                        const scaled = (ing.amount ?? 1) * multiplier;
                        const display = amountText(scaled);
                        return (
                          <li key={j} className="flex gap-2">
                            <span className="font-medium w-12 text-right">{ing.amount != null ? display : ""}</span>
                            <span className="text-stone-400 w-12">{ing.unit ? unitLabel(ing.unit, ing.amount != null ? scaled : null) : ""}</span>
                            <span>{ing.name}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
                {openSteps.length > 0 && (
                  <div>
                    <h2 className="text-base font-semibold text-stone-500 uppercase tracking-wide text-xs mb-2">{t("instructions")}</h2>
                    <ol className="space-y-3">
                      {openSteps.map((step, j) => (
                        <li key={j} className="flex gap-3">
                          <span className="flex-shrink-0 w-7 h-7 bg-amber-100 text-amber-800 rounded-full flex items-center justify-center text-sm font-medium">
                            {j + 1}
                          </span>
                          <p className="pt-0.5">{step}</p>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Tab-Inhalt: Alle Komponenten */}
          {activeComponent === "alle" && (
            <div className="mt-4 space-y-6">
              {componentTabs.map((comp, i) => (
                <div key={i}>
                  <h3 className="font-semibold text-stone-800 flex items-center gap-1.5 mb-3">
                    {comp.emoji && <span>{comp.emoji}</span>}
                    {comp.name}
                  </h3>
                  {comp.ingredients.length > 0 && (
                    <ul className="space-y-1 mb-4">
                      {comp.ingredients.map((ing, j) => {
                        const scaled = (ing.amount ?? 1) * multiplier;
                        const display = amountText(scaled);
                        return (
                          <li key={j} className="flex gap-2 text-sm">
                            <span className="font-medium w-12 text-right">{ing.amount != null ? display : ""}</span>
                            <span className="text-stone-400 w-12">{ing.unit ? unitLabel(ing.unit, ing.amount != null ? scaled : null) : ""}</span>
                            <span>{ing.name}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          <div>
            <h2 className="text-xl font-semibold mb-3">{t("ingredients")}</h2>
            <ul className="space-y-1">
              {recipe.ingredients.map((ri) => {
                const scaled = Number(ri.amount) * multiplier;
                const display = amountText(scaled);
                return (
                  <li key={ri.id} className="flex gap-2">
                    <span className="font-medium w-12 text-right">{display}</span>
                    <span className="text-stone-400 w-12">{unitLabel(ri.unit, scaled)}</span>
                    <span>{ri.ingredient.name}</span>
                  </li>
                );
              })}
            </ul>
          </div>

        </>
      )}

      {/* Top-level instructions: recipes without tabs, the "all" tab, and tabs of
          components without steps of their own. A tab with its own steps shows
          those above instead, so they do not appear twice (#426). */}
      {openSteps.length === 0 && recipe.instructions.length > 0 && (
        <div>
          <h2 className="text-xl font-semibold mb-3">{t("instructions")}</h2>
          <ol className="space-y-3">
            {recipe.instructions.map((step, i) => (
              <li key={i} className="flex gap-3">
                <span className="flex-shrink-0 w-7 h-7 bg-amber-100 text-amber-800 rounded-full flex items-center justify-center text-sm font-medium">
                  {i + 1}
                </span>
                <p className="pt-0.5">{step}</p>
              </li>
            ))}
          </ol>
        </div>
      )}

      {similar.length > 0 && (
        <div className="space-y-3" data-testid="similar-recipes">
          <h2 className="text-xl font-semibold">{t("similar")}</h2>
          <ul className="space-y-1.5">
            {similar.map((s) => (
              <li key={s.id} className="text-sm">
                <Link href={`/${locale}/recipes/${s.id}`} className="text-stone-700 underline decoration-stone-300 hover:text-stone-900">
                  {s.title}
                </Link>
                <span className="text-stone-400"> · {s.shared.join(", ")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Notes */}
      <div className="space-y-3">
        <h2 className="text-xl font-semibold">{t("notes")}</h2>
        {notes.map((note) => (
          <div key={note.id} className="group bg-stone-50 rounded-lg p-3 space-y-1 hover:bg-stone-100 transition-colors">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-stone-400">
                {note.user.name} · {new Date(note.createdAt).toLocaleDateString()}
              </p>
              <button
                onClick={() => handleDeleteNote(note.id)}
                disabled={deletingNoteId === note.id}
                aria-label={t("deleteNote")}
                className="opacity-0 group-hover:opacity-100 text-stone-300 hover:text-red-400 transition-all disabled:opacity-50"
              >
                <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                  <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
                </svg>
              </button>
            </div>
            <p className="text-sm text-stone-700 leading-relaxed">{note.text}</p>
          </div>
        ))}
        <div className="flex gap-2">
          <textarea
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder={t("notePlaceholder")}
            rows={2}
            className="flex-1 border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 focus:border-transparent resize-none"
          />
          <button
            onClick={handleAddNote}
            disabled={addingNote || !noteText.trim()}
            className="px-4 py-2 bg-amber-600 text-white rounded-lg text-sm font-medium hover:bg-amber-700 disabled:opacity-50 transition-colors self-end"
          >
            {t("addNote")}
          </button>
        </div>
        {noteError && <p role="alert" className="text-red-500 text-sm">{noteError}</p>}
      </div>

      <div className="flex flex-wrap gap-3 pt-4 border-t">
        <Link
          href={`/${locale}/recipes/${id}/edit`}
          className="px-4 py-2 bg-white border border-stone-200 text-stone-600 rounded-lg text-sm hover:bg-stone-50 transition-colors"
        >
          {t("edit")}
        </Link>
        <Link
          href={`/${locale}/calendar?addRecipe=${id}`}
          className="px-4 py-2 bg-stone-900 text-white rounded-lg text-sm font-medium hover:bg-stone-800 transition-colors"
        >
          {t("addToCalendar")}
        </Link>
        {confirmDelete ? (
          <div className="flex items-center gap-2">
            <span className="text-sm text-stone-500">{t("deleteConfirm")}</span>
            <button
              onClick={handleDelete}
              disabled={deleting}
              className="px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 disabled:opacity-50 transition-colors"
            >
              {deleting ? tCommon("loading") : tCommon("delete")}
            </button>
            <button
              onClick={() => setConfirmDelete(false)}
              className="px-3 py-1.5 border border-stone-200 text-stone-500 rounded-lg text-sm hover:bg-stone-50 transition-colors"
            >
              {tCommon("cancel")}
            </button>
          </div>
        ) : (
          <button
            onClick={() => setConfirmDelete(true)}
            className="px-4 py-2 text-red-600 border border-red-200 rounded-lg text-sm hover:bg-red-50 transition-colors"
          >
            {t("delete")}
          </button>
        )}
      </div>
      {deleteError && <p className="text-red-500 text-sm">{deleteError}</p>}
    </div>
  );
}
