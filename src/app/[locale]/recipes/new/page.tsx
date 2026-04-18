"use client";

import { useTranslations } from "next-intl";
import { RecipeForm } from "@/components/RecipeForm";

export default function NewRecipePage() {
  const t = useTranslations("recipe");
  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">{t("newRecipeTitle")}</h1>
      <RecipeForm />
    </div>
  );
}
