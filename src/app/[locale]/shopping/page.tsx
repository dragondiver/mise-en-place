import { getTranslations } from "next-intl/server";
import { ShoppingListView } from "@/components/ShoppingListView";

export default async function ShoppingPage() {
  const t = await getTranslations("shopping");
  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">{t("title")}</h1>
      <ShoppingListView />
    </div>
  );
}
