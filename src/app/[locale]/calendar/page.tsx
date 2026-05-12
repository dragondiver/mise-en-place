import { getTranslations } from "next-intl/server";
import { WeekCalendar } from "@/components/WeekCalendar";
import { PageHelp } from "@/components/PageHelp";

export default async function CalendarPage() {
  const t = await getTranslations("calendar");
  return (
    <div>
      <div className="flex items-center gap-2 mb-6">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <PageHelp pageKey="calendar" />
      </div>
      <WeekCalendar />
    </div>
  );
}
