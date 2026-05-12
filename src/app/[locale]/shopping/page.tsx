import { getTranslations } from "next-intl/server";
import { ShoppingListView } from "@/components/ShoppingListView";
import { PageHelp } from "@/components/PageHelp";

export default async function ShoppingPage() {
  const t = await getTranslations("shopping");
  return (
    <div>
      <div className="flex items-center gap-2 mb-6">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <PageHelp pageKey="shopping" />
      </div>
      <ShoppingListView />
    </div>
  );
}
