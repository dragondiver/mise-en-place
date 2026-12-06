"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { RecipeForm } from "@/components/RecipeForm";
import { PageHelp } from "@/components/PageHelp";
import { PhotoCropper } from "@/components/PhotoCropper";
import type { GeneratedRecipe } from "@/lib/ai";
import { translateApiError } from "@/lib/api-errors";

async function uploadImageToR2(file: File): Promise<string | null> {
  try {
    const res = await fetch("/api/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contentType: file.type, fileSize: file.size }),
    });
    if (!res.ok) return null;

    const { signedUrl, publicUrl } = (await res.json()) as {
      signedUrl: string;
      publicUrl: string;
    };

    const uploadRes = await fetch(signedUrl, {
      method: "PUT",
      body: file,
      headers: { "Content-Type": file.type },
    });

    return uploadRes.ok ? publicUrl : null;
  } catch {
    return null;
  }
}

export default function ScanRecipePage() {
  const t = useTranslations("recipe");
  const tScan = useTranslations("scan");
  const tCommon = useTranslations("common");
  const tErr = useTranslations("apiErrors");
  const [scanned, setScanned] = useState<(GeneratedRecipe & { imageUrl?: string; sourceUrl?: string }) | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pendingCrop, setPendingCrop] = useState<{ recipe: GeneratedRecipe; sourceUrl: string | null } | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      setError(tScan("invalidType"));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError(tScan("fileTooLarge"));
      return;
    }

    setSelectedFile(file);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));
    setLoading(true);
    setError("");

    const reader = new FileReader();
    reader.onerror = () => {
      setLoading(false);
      setError(tScan("readError"));
    };
    reader.onload = async () => {
      const result = reader.result;
      if (typeof result !== "string") {
        setLoading(false);
        setError(tScan("readError"));
        return;
      }
      const base64 = result.split(",")[1];
      try {
        const res = await fetch("/api/ai/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image: base64, mediaType: file.type }),
        });
        if (res.ok) {
          const recipe = await res.json() as GeneratedRecipe;
          const sourceUrl = await uploadImageToR2(file);
          setLoading(false);
          if (recipe.hasPhoto === true) {
            setPendingCrop({ recipe, sourceUrl });
          } else {
            setScanned({ ...recipe, sourceUrl: sourceUrl ?? undefined });
          }
        } else if (res.status === 429) {
          setLoading(false);
          setError(tScan("rateLimitError"));
        } else {
          const data = await res.json().catch(() => ({})) as { error?: unknown };
          setLoading(false);
          setError(translateApiError(tErr, data.error, tScan("scanError")));
        }
      } catch {
        setLoading(false);
        setError(tScan("networkError"));
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleCropConfirm(croppedFile: File) {
    if (!pendingCrop) return;
    const imageUrl = await uploadImageToR2(croppedFile);
    setScanned({
      ...pendingCrop.recipe,
      imageUrl: imageUrl ?? undefined,
      sourceUrl: pendingCrop.sourceUrl ?? undefined,
    });
    setPendingCrop(null);
  }

  function handleCropSkip() {
    if (!pendingCrop) return;
    setScanned({ ...pendingCrop.recipe, sourceUrl: pendingCrop.sourceUrl ?? undefined });
    setPendingCrop(null);
  }

  if (pendingCrop && selectedFile) {
    return (
      <div className="max-w-xl mx-auto py-6">
        <PhotoCropper
          file={selectedFile}
          initialRegion={pendingCrop.recipe.photoRegion}
          rotation={pendingCrop.recipe.pageRotation ?? 0}
          onConfirm={handleCropConfirm}
          onSkip={handleCropSkip}
        />
      </div>
    );
  }

  if (scanned) {
    // Map AI ingredients to IngredientRow shape expected by RecipeForm
    const ingredientsWithClientId = scanned.ingredients.map((ing) => ({
      ...ing,
      clientId: crypto.randomUUID(),
    }));

    return (
      <div>
        <h1 className="text-2xl font-bold mb-2">{t("editRecipeTitle")}</h1>
        <p className="text-stone-500 mb-6">{tScan("editDescription")}</p>
        <RecipeForm
          initial={{
            ...scanned,
            ingredients: ingredientsWithClientId,
            source: "scanned",
          }}
        />
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto text-center space-y-6 py-12">
      <div className="flex items-center justify-center gap-2">
        <h1 className="text-2xl font-bold">{tScan("title")}</h1>
        <PageHelp pageKey="scan" />
      </div>
      <p className="text-stone-500">{tScan("description")}</p>

      {error && <p className="text-red-500 text-sm">{error}</p>}

      {loading && previewUrl ? (
        <div className="relative rounded-xl overflow-hidden border border-stone-200 bg-stone-100">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={previewUrl} alt="" className="w-full max-h-[60vh] object-contain" />
          <div className="absolute inset-0 bg-stone-900/40 flex flex-col items-center justify-center gap-3 backdrop-blur-[2px]">
            <svg viewBox="0 0 24 24" className="w-10 h-10 text-white animate-spin" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" opacity="0.25" />
              <path d="M22 12a10 10 0 0 1-10 10" strokeLinecap="round" />
            </svg>
            <p className="text-white text-sm font-medium drop-shadow">{tScan("scanning")}</p>
          </div>
        </div>
      ) : (
        <label className="block cursor-pointer">
          <div className="border-2 border-dashed border-stone-200 rounded-xl p-12 hover:border-amber-400 transition-colors">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-10 h-10 mx-auto mb-2 text-stone-400">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" />
            </svg>
            <p className="text-stone-500">{tScan("selectPhoto")}</p>
            <p className="text-xs text-stone-400 mt-1">{tScan("fileHint")}</p>
          </div>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileSelect}
            className="hidden"
            disabled={loading}
            aria-label={tCommon("loading")}
          />
        </label>
      )}
    </div>
  );
}
