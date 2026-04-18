import { getTranslations } from "next-intl/server";
import { PantryList } from "@/components/PantryList";

export default async function PantryPage() {
  const t = await getTranslations("pantry");
  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">{t("title")}</h1>
      <PantryList />
    </div>
  );
}
