"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { RecipeForm } from "@/components/RecipeForm";

type RecipeFormData = {
  title: string;
  description: string;
  servings: number;
  prepTime: number | null;
  cookTime: number | null;
  instructions: string[];
  tags: string[];
  ingredients: { clientId: string; name: string; amount: number; unit: string; category: string }[];
  imageUrl?: string;
  sourceUrl?: string;
  cuisine: string | null;
  cuisineManual: boolean;
};

export default function EditRecipePage() {
  const { id } = useParams<{ id: string }>();
  const t = useTranslations("recipe");
  const tCommon = useTranslations("common");
  const [initial, setInitial] = useState<RecipeFormData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/recipes/${id}`)
      .then(async (r) => {
        if (!r.ok) { setError(tCommon("notFound")); return; }
        const data = await r.json();
        setInitial({
          title: data.title,
          description: data.description || "",
          servings: data.servings,
          prepTime: data.prepTime ?? null,
          cookTime: data.cookTime ?? null,
          instructions: data.instructions as string[],
          tags: data.tags.map((t: { tag: { name: string } }) => t.tag.name),
          ingredients: data.ingredients.map(
            (ri: { ingredient: { name: string; category: string }; amount: string; unit: string }) => ({
              clientId: crypto.randomUUID(),
              name: ri.ingredient.name,
              amount: Number(ri.amount),
              unit: ri.unit,
              category: ri.ingredient.category,
            })
          ),
          imageUrl: data.imageUrl || undefined,
          sourceUrl: data.sourceUrl || undefined,
          cuisine: data.cuisine ?? null,
          cuisineManual: Boolean(data.cuisineManual),
        });
      })
      .catch(() => setError(tCommon("loadFailed")));
  }, [id, tCommon]);

  if (error) {
    return <p className="text-red-500">{error}</p>;
  }

  if (!initial) return <p className="text-stone-400">{tCommon("loading")}</p>;

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">{t("editRecipeTitle")}</h1>
      <RecipeForm initial={initial} recipeId={id} />
    </div>
  );
}
