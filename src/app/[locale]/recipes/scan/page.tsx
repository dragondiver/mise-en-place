"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { RecipeForm } from "@/components/RecipeForm";
import type { GeneratedRecipe } from "@/lib/ai";

export default function ScanRecipePage() {
  const t = useTranslations("recipe");
  const tScan = useTranslations("scan");
  const tCommon = useTranslations("common");
  const [scanned, setScanned] = useState<GeneratedRecipe | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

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
        setLoading(false);
        if (res.ok) {
          const recipe = await res.json();
          setScanned(recipe);
        } else if (res.status === 429) {
          setError(tScan("rateLimitError"));
        } else {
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
        <p className="text-gray-500 mb-6">{tScan("editDescription")}</p>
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
      <h1 className="text-2xl font-bold">{tScan("title")}</h1>
      <p className="text-gray-500">{tScan("description")}</p>

      {error && <p className="text-red-500 text-sm">{error}</p>}

      <label className="block cursor-pointer">
        <div className="border-2 border-dashed border-gray-300 rounded-xl p-12 hover:border-indigo-400 transition-colors">
          {loading ? (
            <p className="text-gray-500">{tScan("scanning")}</p>
          ) : (
            <>
              <p className="text-4xl mb-2">📷</p>
              <p className="text-gray-500">{tScan("selectPhoto")}</p>
              <p className="text-xs text-gray-400 mt-1">{tScan("fileHint")}</p>
            </>
          )}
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
    </div>
  );
}
