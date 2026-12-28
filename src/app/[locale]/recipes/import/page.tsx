"use client";

import { useState, useEffect, useRef, useId } from "react";
import { useTranslations } from "next-intl";
import { translateApiError } from "@/lib/api-errors";
import { useRouter, useSearchParams, useParams } from "next/navigation";
import Link from "next/link";
import type { ScrapedRecipe } from "@/lib/recipe-scraper";
import { guessComponentEmoji } from "@/lib/component-emoji";
import {
  importUnit,
  mergeImportIngredients,
  markUnnamed,
  gapsOf,
  patchGap,
  withoutOmitted,
  restoreOmitted,
  isOpen,
  needsAmount,
  type Gap,
} from "@/lib/import-ingredients";
import { request } from "@/lib/client-request";
import { ImportIngredientList } from "@/components/ImportIngredientList";
import { DEFAULT_CATEGORY } from "@/lib/categories";

type Tab = "url" | "pdf" | "text";

type IngredientPatch = { name?: string; amountInput?: string; omitted?: boolean };

/** A failed import or translation, shown in the card it came from. */
type ActionError = { tab: Tab; target: number | "meal"; message: string };

// Module-level, so React calls it only when the message appears.
const reveal = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: "nearest" });

function ErrorMessage({ children }: { children: string }) {
  return (
    <p ref={reveal} role="alert" className="scroll-mb-24 text-sm text-red-500">
      {children}
    </p>
  );
}

// A shared file (e.g. "Drucken → PDF teilen") gets coerced to text by the
// Shortcut and lands here as a filename or binary noise rather than a recipe.
// Detect that so we can point the user at the PDF tab instead of wasting an
// AI call on un-importable input.
function looksLikeFileNotRecipe(text: string): boolean {
  const t = text.trim();
  // A short filename/path ending in a document or image extension.
  if (/\.(pdf|docx?|pages|rtf|jpe?g|png|heic|webp|gif)\b/i.test(t) && t.split(/\s+/).length <= 5) {
    return true;
  }
  // Mostly non-letters → binary noise, not prose.
  const letters = (t.match(/\p{L}/gu) ?? []).length;
  return t.length >= 20 && letters / t.length < 0.5;
}

type Translate = ReturnType<typeof useTranslations>;

/** What still has to be filled in before an import, as one text. */
function missingText(t: Translate, open: Gap[]) {
  const names = open.filter((g) => !g.name.trim()).length;
  const amounts = open.filter(needsAmount).length;
  return [
    names > 0 && t("importNamesMissing", { count: names }),
    amounts > 0 && t("importAmountsUnclear", { count: amounts }),
  ]
    .filter(Boolean)
    .join(" ");
}

function RecipeCards({
  recipes,
  importingIndex,
  importingMeal,
  translatingIndex,
  onImport,
  onImportAsMeal,
  onTranslate,
  onPatchIngredient,
  error,
  imageCandidates,
  onSelectImage,
  t,
}: {
  recipes: ScrapedRecipe[];
  importingIndex: number | null;
  importingMeal: boolean;
  translatingIndex: number | null;
  onImport: (recipe: ScrapedRecipe, index: number) => void;
  onImportAsMeal: (recipes: ScrapedRecipe[]) => void;
  onTranslate: (index: number) => void;
  onPatchIngredient: (index: number, gap: number, patch: IngredientPatch) => void;
  error: Omit<ActionError, "tab"> | null;
  // Bilder aus dem PDF; ab zwei Bildern bekommt jede Karte eine Auswahl.
  imageCandidates?: string[];
  onSelectImage?: (index: number, url: string) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const idPrefix = useId();
  const openGaps = recipes.map((r) => gapsOf(r).filter(isOpen));
  const openCount = openGaps.reduce((sum, g) => sum + g.length, 0);

  /** Jumps to the first open name field instead of sending a request that fails (#408). */
  function focusFirstGap(index: number) {
    const first = openGaps[index][0];
    const kind = first.name.trim() ? "amount" : "gap";
    document.getElementById(`${idPrefix}-${index}-${kind}-${first.gap}`)?.focus();
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-stone-500">{t("importFoundRecipes", { count: recipes.length })}</p>

      {recipes.length > 1 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-amber-900">{t("importAsMealTitle")}</p>
            <p className="text-xs text-amber-700 mt-0.5">
              {recipes.map((r) => `${guessComponentEmoji(r.title)} ${r.title}`).join(" · ")}
            </p>
            {openCount > 0 && (
              <p id={`${idPrefix}-meal-blocked`} className="text-xs font-medium text-amber-900 mt-1">
                {missingText(t, openGaps.flat())}
              </p>
            )}
            {error?.target === "meal" && <ErrorMessage>{error.message}</ErrorMessage>}
          </div>
          <button
            onClick={() => (openCount > 0 ? focusFirstGap(openGaps.findIndex((g) => g.length > 0)) : onImportAsMeal(recipes))}
            disabled={importingMeal || translatingIndex !== null}
            aria-describedby={openCount > 0 ? `${idPrefix}-meal-blocked` : undefined}
            className="bg-amber-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-amber-700 disabled:opacity-50 transition-colors flex-shrink-0"
          >
            {importingMeal ? t("importMealImporting") : t("importAsMealButton")}
          </button>
        </div>
      )}

      {recipes.map((recipe, i) => {
        const named = (label: string) =>
          recipes.length > 1 ? t("importForRecipe", { label, title: recipe.title }) : label;
        const translating = translatingIndex === i;
        return (
        <div key={i} className="bg-white rounded-xl border border-stone-200 p-5 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <h2 className="font-semibold text-stone-900 truncate">{recipe.title}</h2>
            {!recipe.imageUrl && (
              <span className="inline-block mt-1 text-xs text-stone-400 bg-stone-100 rounded-full px-2 py-0.5">
                {t("importNoImage")}
              </span>
            )}
            {recipe.description && (
              <p className="text-sm text-stone-500 mt-1 line-clamp-2">{recipe.description}</p>
            )}
            <p className="text-xs text-stone-400 mt-2">
              {t("importIngredientCount", { count: recipe.ingredients.length })} · {t("importStepCount", { count: recipe.instructions.length })}
              {recipe.prepTime ? ` · ${t("importPrepTime", { minutes: recipe.prepTime })}` : ""}
              {recipe.cookTime ? ` · ${t("importCookTime", { minutes: recipe.cookTime })}` : ""}
            </p>
            {recipe.components && recipe.components.length > 1 && (
              <p className="text-xs text-amber-700 bg-amber-50 inline-block px-2 py-0.5 rounded mt-1.5">
                {t("importComponentsDetected", { count: recipe.components.length, names: recipe.components.map((c) => c.name).join(" · ") })}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2 flex-shrink-0">
            <button
              onClick={() => (openGaps[i].length > 0 ? focusFirstGap(i) : onImport(recipe, i))}
              disabled={importingIndex === i || importingMeal || translatingIndex === i}
              aria-describedby={openGaps[i].length > 0 ? `${idPrefix}-${i}-blocked` : undefined}
              aria-label={named(importingIndex === i ? t("importImporting") : t("importRecipeButton"))}
              className="bg-amber-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-amber-700 disabled:opacity-50 transition-colors"
            >
              {importingIndex === i ? t("importImporting") : t("importRecipeButton")}
            </button>
            <button
              onClick={() => onTranslate(i)}
              disabled={translatingIndex !== null || importingIndex !== null || importingMeal}
              aria-label={named(translating ? t("importTranslating") : t("importTranslate"))}
              className="border border-stone-200 text-stone-600 px-4 py-1.5 rounded-lg text-xs font-medium hover:bg-stone-50 disabled:opacity-50 transition-colors"
            >
              {translatingIndex === i ? t("importTranslating") : t("importTranslate")}
            </button>
          </div>
        </div>
        {error?.target === i && <ErrorMessage>{error.message}</ErrorMessage>}
        {openGaps[i].length > 0 && (
          <p id={`${idPrefix}-${i}-blocked`} className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            {missingText(t, openGaps[i])}
          </p>
        )}
        <ImportIngredientList
          recipe={recipe}
          idPrefix={`${idPrefix}-${i}`}
          onPatch={(gap, patch) => onPatchIngredient(i, gap, patch)}
          named={named}
          disabled={translating}
        />
        {imageCandidates && imageCandidates.length > 1 && onSelectImage && (
          <div role="radiogroup" aria-label={t("importImagePick", { title: recipe.title })}>
            <p className="text-xs text-stone-400 mb-2">{t("importImagePickHint")}</p>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {imageCandidates.map((url, n) => {
                const selected = recipe.imageUrl === url;
                return (
                  <button
                    key={url}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={t("importImageOption", { number: n + 1 })}
                    onClick={() => onSelectImage(i, url)}
                    disabled={translating}
                    className={`relative flex-shrink-0 w-16 h-16 rounded-lg overflow-hidden border-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 ${
                      selected ? "border-amber-500" : "border-stone-200 hover:border-stone-300"
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt="" className="w-full h-full object-cover" />
                    {selected && (
                      <span className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-amber-500 text-white flex items-center justify-center">
                        <svg viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3" aria-hidden="true">
                          <path fillRule="evenodd" d="M16.7 5.3a1 1 0 010 1.4l-7 7a1 1 0 01-1.4 0l-3-3a1 1 0 011.4-1.4L9 11.6l6.3-6.3a1 1 0 011.4 0z" clipRule="evenodd" />
                        </svg>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        </div>
        );
      })}
    </div>
  );
}

export default function ImportPage() {
  const t = useTranslations("recipe");
  const tErr = useTranslations("apiErrors");
  const router = useRouter();
  const searchParams = useSearchParams();
  const { locale } = useParams<{ locale: string }>();

  // Shared text (no URL) deep-links land on the text tab even without ?tab=.
  const initialTab: Tab =
    (searchParams.get("tab") as Tab) ??
    (!searchParams.get("url") && searchParams.get("text") ? "text" : "url");
  const [tab, setTab] = useState<Tab>(initialTab);

  // URL tab state
  const [url, setUrl] = useState(searchParams.get("url") ?? "");
  const [urlStatus, setUrlStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [urlError, setUrlError] = useState("");
  const [urlRecipes, setUrlRecipes] = useState<ScrapedRecipe[]>([]);
  const [urlVia, setUrlVia] = useState<"direct" | "jina" | null>(null);

  // PDF tab state
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfStatus, setPdfStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [pdfError, setPdfError] = useState("");
  const [pdfRecipes, setPdfRecipes] = useState<ScrapedRecipe[]>([]);
  const [pdfImageCandidates, setPdfImageCandidates] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Text tab state
  const [textInput, setTextInput] = useState(searchParams.get("text") ?? "");
  const [textStatus, setTextStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [textError, setTextError] = useState("");
  const [textRecipes, setTextRecipes] = useState<ScrapedRecipe[]>([]);
  const [needsPdfHint, setNeedsPdfHint] = useState(false);

  const [importingIndex, setImportingIndex] = useState<number | null>(null);
  const [importingMeal, setImportingMeal] = useState(false);
  const [translatingIndex, setTranslatingIndex] = useState<number | null>(null);
  const [actionError, setActionError] = useState<ActionError | null>(null);
  const [pdfSourceUrl, setPdfSourceUrl] = useState<string | undefined>(undefined);

  const activeSetter = () => (tab === "url" ? setUrlRecipes : tab === "pdf" ? setPdfRecipes : setTextRecipes);

  const cardError = actionError?.tab === tab ? actionError : null;
  const activeRecipes = tab === "url" ? urlRecipes : tab === "pdf" ? pdfRecipes : textRecipes;
  const open = activeRecipes.flatMap((r) => gapsOf(r).filter(isOpen));

  function patchIngredient(index: number, gap: number, patch: IngredientPatch) {
    setActionError(null);
    activeSetter()((prev) => prev.map((r, i) => (i === index ? patchGap(r, gap, patch) : r)));
  }

  async function doTranslate(index: number) {
    const source = tab === "url" ? urlRecipes : tab === "pdf" ? pdfRecipes : textRecipes;
    const setter = activeSetter();
    const recipe = source[index];
    if (!recipe) return;
    setTranslatingIndex(index);
    setActionError(null);
    const res = await request<{ recipe?: ScrapedRecipe }>("/api/recipes/import/translate", "POST", {
      recipe: withoutOmitted(recipe),
    });
    setTranslatingIndex(null);
    const translated = res.data?.recipe;
    const readable =
      Array.isArray(translated?.ingredients) &&
      (translated.components == null ||
        (Array.isArray(translated.components) &&
          translated.components.every((c) => c?.ingredients == null || Array.isArray(c.ingredients))));
    if (!res.ok || !translated || !readable) {
      setActionError({ tab, target: index, message: t("importTranslateFailed") });
      return;
    }
    // Only the recipe that was sent: a new preview may have replaced it meanwhile.
    setter((prev) =>
      prev.map((r) => (r === recipe ? restoreOmitted(r, { ...translated, imageUrl: r.imageUrl }) : r))
    );
  }

  const [pasteHint, setPasteHint] = useState("");
  const [needsAuth, setNeedsAuth] = useState(false);

  function goToLogin() {
    const callbackUrl = `${window.location.pathname}${window.location.search}`;
    router.push(`/${locale}/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  }

  async function pasteFromClipboard() {
    setPasteHint("");
    try {
      const text = (await navigator.clipboard.readText()).trim();
      const match = text.match(/https?:\/\/\S+/);
      if (!match) {
        setPasteHint(t("importPasteNoLink"));
        return;
      }
      const found = match[0];
      setUrl(found);
      doUrlPreview(found);
    } catch {
      setPasteHint(t("importPasteFailed"));
    }
  }

  async function doUrlPreview(targetUrl: string) {
    if (!targetUrl) return;
    setUrlStatus("loading");
    setUrlError("");
    setNeedsAuth(false);
    setUrlRecipes([]);

    const res = await request<{ recipes?: ScrapedRecipe[]; via?: "direct" | "jina" }>(
      "/api/recipes/import/preview",
      "POST",
      { url: targetUrl }
    );

    if (res.status === 401) {
      setNeedsAuth(true);
      setUrlStatus("error");
      return;
    }

    if (!res.ok || !res.data?.recipes) {
      setUrlError(translateApiError(tErr, res.code, t("importFetchError")));
      setUrlStatus("error");
      return;
    }

    setUrlRecipes(res.data.recipes.map(markUnnamed));
    setUrlVia(res.data.via ?? "direct");
    setUrlStatus("done");
  }

  async function doPdfUpload(file: File) {
    setPdfStatus("loading");
    setPdfError("");
    setPdfRecipes([]);
    setPdfImageCandidates([]);

    const form = new FormData();
    form.append("file", file);

    const res = await request<{ recipes?: ScrapedRecipe[]; sourceUrl?: string; imageCandidates?: string[] }>(
      "/api/recipes/import/pdf",
      "POST",
      form
    );

    if (!res.ok || !res.data?.recipes) {
      setPdfError(translateApiError(tErr, res.code, t("importFetchError")));
      setPdfStatus("error");
      return;
    }

    setPdfRecipes(res.data.recipes.map(markUnnamed));
    setPdfImageCandidates(res.data.imageCandidates ?? []);
    setPdfSourceUrl(res.data.sourceUrl);
    setPdfStatus("done");
  }

  async function doTextExtract(text: string) {
    if (text.trim().length < 20) return;
    if (looksLikeFileNotRecipe(text)) {
      setNeedsPdfHint(true);
      setTextStatus("idle");
      setTextRecipes([]);
      return;
    }
    setNeedsPdfHint(false);
    setTextStatus("loading");
    setTextError("");
    setNeedsAuth(false);
    setTextRecipes([]);

    const res = await request<{ recipes?: ScrapedRecipe[] }>("/api/recipes/import/text", "POST", { text });

    if (res.status === 401) {
      setNeedsAuth(true);
      setTextStatus("error");
      return;
    }

    if (!res.ok || !res.data?.recipes) {
      setTextError(translateApiError(tErr, res.code, t("importFetchError")));
      setTextStatus("error");
      return;
    }

    setTextRecipes(res.data.recipes.map(markUnnamed));
    setTextStatus("done");
  }

  // Auto-trigger when arriving from share sheet or FAB deep link. One-time
  // mount action driven by the initial URL, not state synchronization — the
  // setState calls inside doUrlPreview/doTextExtract are unavoidable here.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const sharedUrl = searchParams.get("url");
    const sharedText = searchParams.get("text");
    if (sharedUrl) {
      doUrlPreview(sharedUrl);
    } else if (sharedText) {
      doTextExtract(sharedText);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Page-wide paste: accept a PDF from clipboard and import it directly.
  // Ignored when focus is inside an editable input/textarea/contenteditable.
  useEffect(() => {
    function handlePaste(e: ClipboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const files = e.clipboardData?.files;
      if (!files) return;
      for (const file of Array.from(files)) {
        if (file.type === "application/pdf") {
          e.preventDefault();
          setTab("pdf");
          setPdfFile(file);
          doPdfUpload(file);
          return;
        }
      }
    }
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Die Wahl steht direkt im Rezept (imageUrl); Import und „Als Mahlzeit“
  // lesen sie von dort.
  function selectPdfImage(index: number, url: string) {
    setPdfRecipes((prev) => prev.map((r, i) => (i === index ? { ...r, imageUrl: url } : r)));
  }

  async function saveImport(body: unknown, target: ActionError["target"]) {
    const res = await request<{ id?: string }>("/api/recipes", "POST", body);
    if (res.ok && res.data?.id) {
      router.push(`/${locale}/recipes/${res.data.id}`);
    } else {
      setActionError({ tab, target, message: translateApiError(tErr, res.code, t("importFailed")) });
    }
  }

  async function handleImport(preview: ScrapedRecipe, index: number) {
    const recipe = withoutOmitted(preview);
    setImportingIndex(index);
    setActionError(null);

    const cleanInstructions = recipe.instructions.filter((s) => s.trim().length > 0);

    // Filter out section-header pseudo-ingredients (no amount, no unit, name ends with ":" or starts with "Für")
    const realIngredients = recipe.ingredients.filter((i) =>
      !(i.amount === undefined && i.unit === undefined && (/:$/.test(i.name) || /^für\s+(die|das|den)\s+/i.test(i.name)))
    );

    if (cleanInstructions.length === 0 || realIngredients.length === 0) {
      setImportingIndex(null);
      setActionError({
        tab,
        target: index,
        message:
          cleanInstructions.length === 0 && realIngredients.length === 0
            ? t("importErrorNothingToImport")
            : realIngredients.length === 0
              ? t("importErrorNoIngredients")
              : t("importErrorNoSteps"),
      });
      return;
    }

    const components = recipe.components && recipe.components.length > 1
      ? recipe.components.map((c) => ({
          name: c.name,
          emoji: guessComponentEmoji(c.name),
          ingredients: c.ingredients.map((i) => ({ name: i.name, amount: i.amount, unit: i.unit })),
          instructions: c.instructions.filter((s) => s.trim().length > 0),
        }))
      : undefined;

    const body = {
      title: recipe.title,
      description: recipe.description,
      servings: recipe.servings ?? 4,
      prepTime: recipe.prepTime ?? undefined,
      cookTime: recipe.cookTime ?? undefined,
      instructions: cleanInstructions,
      ingredients: realIngredients.map((i) => ({
        name: i.name,
        amount: i.amount ?? 1,
        unit: importUnit(i.unit),
        category: DEFAULT_CATEGORY,
      })),
      components,
      imageUrl: recipe.imageUrl || undefined,
      source: "imported" as const,
      language: "de",
      sourceUrl: tab === "url" ? url : tab === "pdf" ? pdfSourceUrl : undefined,
    };

    await saveImport(body, index);
    setImportingIndex(null);
  }

  async function handleImportAsMeal(previews: ScrapedRecipe[]) {
    const recipes = previews.map(withoutOmitted);
    setImportingMeal(true);
    setActionError(null);

    const components = recipes.map((r) => ({
      name: r.title,
      emoji: guessComponentEmoji(r.title),
      ingredients: r.ingredients.map((i) => ({ name: i.name, amount: i.amount, unit: i.unit })),
      instructions: r.instructions.filter((s) => s.trim().length > 0),
    }));

    const merged = mergeImportIngredients(recipes.map((r) => r.ingredients));
    const first = recipes[0];
    // The flat list holds every course's steps: it is what the edit form, the
    // phone and MCP see, and what is left once the components are cleared (#419).
    const instructions = components.flatMap((c) => c.instructions);

    if (merged.length === 0 || instructions.length === 0) {
      setImportingMeal(false);
      setActionError({
        tab,
        target: "meal",
        message: merged.length === 0 ? t("importErrorMealNoIngredients") : t("importErrorMealNoSteps"),
      });
      return;
    }

    const body = {
      title: first.title,
      description: first.description,
      servings: first.servings ?? 4,
      prepTime: recipes.reduce((s, r) => s + (r.prepTime ?? 0), 0) || undefined,
      cookTime: recipes.reduce((s, r) => s + (r.cookTime ?? 0), 0) || undefined,
      instructions,
      ingredients: merged,
      components,
      imageUrl: recipes.find((r) => r.imageUrl)?.imageUrl || undefined,
      source: "imported" as const,
      language: "de",
      sourceUrl: tab === "url" ? url : tab === "pdf" ? pdfSourceUrl : undefined,
    };

    await saveImport(body, "meal");
    setImportingMeal(false);
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href={`/${locale}`} className="text-stone-400 hover:text-stone-700 text-sm">
          {t("importBack")}
        </Link>
        <h1 className="text-xl font-bold text-stone-900">{t("importFromUrl")}</h1>
      </div>

      {needsAuth && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2">
          <p className="text-sm font-medium text-amber-900">{t("importLoginTitle")}</p>
          <p className="text-xs text-amber-700">
            {t("importLoginHint")}
          </p>
          <button
            onClick={goToLogin}
            className="mt-1 bg-amber-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-amber-700 transition-colors"
          >
            {t("importLoginButton")}
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 p-1 bg-stone-100 rounded-lg w-fit">
        <button
          onClick={() => setTab("url")}
          className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors ${
            tab === "url" ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-700"
          }`}
        >
          {t("importTabUrl")}
        </button>
        <button
          onClick={() => setTab("pdf")}
          className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors ${
            tab === "pdf" ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-700"
          }`}
        >
          {t("importTabPdf")}
        </button>
        <button
          onClick={() => setTab("text")}
          className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors ${
            tab === "text" ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-700"
          }`}
        >
          {t("importTabText")}
        </button>
      </div>

      {/* URL tab */}
      {tab === "url" && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => { e.preventDefault(); doUrlPreview(url); }}
            className="flex gap-2"
          >
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={t("importUrlPlaceholder")}
              required
              className="flex-1 border border-stone-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-transparent"
            />
            <button
              type="submit"
              disabled={urlStatus === "loading"}
              className="bg-amber-600 text-white px-5 py-3 rounded-xl text-sm font-medium hover:bg-amber-700 disabled:opacity-50 transition-colors"
            >
              {urlStatus === "loading" ? t("importLoading") : t("importPreview")}
            </button>
          </form>

          <button
            type="button"
            onClick={pasteFromClipboard}
            className="flex items-center gap-1.5 text-sm text-amber-700 hover:text-amber-800 font-medium"
          >
            <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
              <path d="M9 2a1 1 0 0 0-1 1v1H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2V3a1 1 0 0 0-1-1H9zm0 2h2v1H9V4z" />
            </svg>
            {t("importPasteButton")}
          </button>
          {pasteHint && <p className="text-stone-400 text-xs">{pasteHint}</p>}

          {urlStatus === "error" && <p role="alert" className="text-red-500 text-sm">{urlError}</p>}
          {urlStatus === "done" && urlRecipes.length === 0 && (
            <p className="text-stone-400 text-sm">{t("importNoRecipes")}</p>
          )}
          {urlVia === "jina" && urlStatus === "done" && (
            <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-800">
              <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4 mt-0.5 flex-shrink-0">
                <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
              </svg>
              {t("importViaJina")}
            </div>
          )}
          {urlRecipes.length > 0 && (
            <RecipeCards recipes={urlRecipes} importingIndex={importingIndex} importingMeal={importingMeal} translatingIndex={translatingIndex} onImport={handleImport} onImportAsMeal={handleImportAsMeal} onTranslate={doTranslate} onPatchIngredient={patchIngredient} error={cardError} t={t} />
          )}
        </div>
      )}

      {/* PDF tab */}
      {tab === "pdf" && (
        <div className="space-y-4">
          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files[0];
              if (file?.type === "application/pdf") {
                setPdfFile(file);
                doPdfUpload(file);
              }
            }}
            className="border-2 border-dashed border-stone-200 rounded-xl px-6 py-10 text-center cursor-pointer hover:border-stone-300 hover:bg-stone-50 transition-colors"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-8 h-8 text-stone-300 mx-auto mb-3">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="12" y1="12" x2="12" y2="18" />
              <line x1="9" y1="15" x2="15" y2="15" />
            </svg>
            {pdfFile ? (
              <p className="text-sm font-medium text-stone-700">{pdfFile.name}</p>
            ) : (
              <>
                <p className="text-sm font-medium text-stone-600">{t("importPdfHint")}</p>
                <p className="text-xs text-stone-400 mt-1">{t("importPdfDropHint")}</p>
              </>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Choosing the same file again after a failure must fire again.
              e.target.value = "";
              if (file) {
                setPdfFile(file);
                doPdfUpload(file);
              }
            }}
          />

          {pdfStatus === "loading" && (
            <p className="text-sm text-stone-500 text-center">{t("importPdfLoading")}</p>
          )}
          {pdfStatus === "error" && <p role="alert" className="text-red-500 text-sm">{pdfError}</p>}
          {pdfStatus === "done" && pdfRecipes.length === 0 && (
            <p className="text-stone-400 text-sm">{t("importNoRecipes")}</p>
          )}
          {pdfRecipes.length > 0 && (
            <RecipeCards recipes={pdfRecipes} importingIndex={importingIndex} importingMeal={importingMeal} translatingIndex={translatingIndex} onImport={handleImport} onImportAsMeal={handleImportAsMeal} onTranslate={doTranslate} onPatchIngredient={patchIngredient} error={cardError} imageCandidates={pdfImageCandidates} onSelectImage={selectPdfImage} t={t} />
          )}
        </div>
      )}

      {/* Text tab */}
      {tab === "text" && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => { e.preventDefault(); doTextExtract(textInput); }}
            className="space-y-3"
          >
            <textarea
              value={textInput}
              onChange={(e) => { setTextInput(e.target.value); setNeedsPdfHint(false); }}
              placeholder={t("importTextPlaceholder")}
              rows={10}
              className="w-full border border-stone-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-transparent resize-y"
            />
            <button
              type="submit"
              disabled={textStatus === "loading" || textInput.trim().length < 20}
              className="bg-amber-600 text-white px-5 py-3 rounded-xl text-sm font-medium hover:bg-amber-700 disabled:opacity-50 transition-colors"
            >
              {textStatus === "loading" ? t("importLoading") : t("importTextButton")}
            </button>
          </form>

          {needsPdfHint && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2">
              <p className="text-sm font-medium text-amber-900">{t("importLooksLikeFileTitle")}</p>
              <p className="text-xs text-amber-700">
                {t("importLooksLikeFileHint")}
              </p>
              <button
                onClick={() => setTab("pdf")}
                className="mt-1 bg-amber-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-amber-700 transition-colors"
              >
                {t("importToPdfTab")}
              </button>
            </div>
          )}
          {textStatus === "error" && <p role="alert" className="text-red-500 text-sm">{textError}</p>}
          {textStatus === "done" && textRecipes.length === 0 && (
            <p className="text-stone-400 text-sm">{t("importNoRecipes")}</p>
          )}
          {textRecipes.length > 0 && (
            <RecipeCards recipes={textRecipes} importingIndex={importingIndex} importingMeal={importingMeal} translatingIndex={translatingIndex} onImport={handleImport} onImportAsMeal={handleImportAsMeal} onTranslate={doTranslate} onPatchIngredient={patchIngredient} error={cardError} t={t} />
          )}
        </div>
      )}

      {/* In the DOM before its text, so that screen readers announce it. */}
      <p role="status" className="sr-only">
        {missingText(t, open)}
      </p>
    </div>
  );
}
