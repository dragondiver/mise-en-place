import { getTranslations } from "next-intl/server";
import { WeekCalendar } from "@/components/WeekCalendar";

export default async function CalendarPage() {
  const t = await getTranslations("calendar");
  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">{t("title")}</h1>
      <WeekCalendar />
    </div>
  );
}
