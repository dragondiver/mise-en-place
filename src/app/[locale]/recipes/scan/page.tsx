"use client";

import { useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { RecipeForm } from "@/components/RecipeForm";
import { PageHelp } from "@/components/PageHelp";
import type { GeneratedRecipe } from "@/lib/ai";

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

async function cropImageToRegion(
  file: File,
  region: { x: number; y: number; w: number; h: number },
  rotation: 0 | 90 | 180 | 270 = 0
): Promise<File | null> {
  try {
    const img = await createImageBitmap(file);
    const cropX = Math.round((region.x / 100) * img.width);
    const cropY = Math.round((region.y / 100) * img.height);
    const cropW = Math.round((region.w / 100) * img.width);
    const cropH = Math.round((region.h / 100) * img.height);
    img.close();

    if (cropW < 100 || cropH < 100) return null;

    const canvas = document.createElement("canvas");
    // Swap width/height for 90°/270° rotations
    const swap = rotation === 90 || rotation === 270;
    canvas.width = swap ? cropH : cropW;
    canvas.height = swap ? cropW : cropH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);

    const imgForDraw = await createImageBitmap(file);
    try {
      ctx.drawImage(imgForDraw, cropX, cropY, cropW, cropH, -cropW / 2, -cropH / 2, cropW, cropH);
    } finally {
      imgForDraw.close();
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85)
    );
    if (!blob) return null;

    return new File([blob], "recipe-photo.jpg", { type: "image/jpeg" });
  } catch {
    return null;
  }
}

export default function ScanRecipePage() {
  const t = useTranslations("recipe");
  const tScan = useTranslations("scan");
  const tCommon = useTranslations("common");
  const [scanned, setScanned] = useState<(GeneratedRecipe & { imageUrl?: string; sourceUrl?: string }) | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const fileRef = useRef<File | null>(null);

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

    fileRef.current = file;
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

          // Upload original scan to R2 as source reference
          const sourceUrl = await uploadImageToR2(file);

          // Only upload the scan as recipe image if Claude confirmed a food photo is visible
          let imageUrl: string | null = null;
          if (recipe.hasPhoto === true && recipe.photoRegion) {
            const cropped = await cropImageToRegion(file, recipe.photoRegion, recipe.pageRotation ?? 0);
            if (cropped) imageUrl = await uploadImageToR2(cropped);
          }

          setLoading(false);
          setScanned({ ...recipe, imageUrl: imageUrl ?? undefined, sourceUrl: sourceUrl ?? undefined });
        } else if (res.status === 429) {
          setLoading(false);
          setError(tScan("rateLimitError"));
        } else {
          setLoading(false);
          setError(tScan("scanError"));
        }
      } catch {
        setLoading(false);
        setError(tScan("networkError"));
      }
    };
    reader.readAsDataURL(file);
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
