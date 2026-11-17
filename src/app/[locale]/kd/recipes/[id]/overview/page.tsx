import { KD_SERVINGS_MAX, parseServingsParam } from "@/lib/kd-servings";
import { Overview } from "./overview";

export default async function OverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ plan?: string | string[]; servings?: string | string[] }>;
}) {
  const { id } = await params;
  const { plan, servings } = await searchParams;
  // Portionen aus dem Wochenplan; fehlt der Parameter, kommt das Rezept aus der Favoritenliste.
  // ?servings (von "zurück" aus der Koch-Ansicht) hat Vorrang vor den Portionen des Plans als Startwert.
  return <Overview id={id} plan={parseServingsParam(plan)} servings={parseServingsParam(servings, KD_SERVINGS_MAX)} />;
}
