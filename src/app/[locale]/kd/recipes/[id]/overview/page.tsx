import { parseServingsParam } from "@/lib/kd-servings";
import { Overview } from "./overview";

export default async function OverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ plan?: string | string[] }>;
}) {
  const { id } = await params;
  const { plan } = await searchParams;
  // Portionen aus dem Wochenplan; fehlt der Parameter, kommt das Rezept aus der Favoritenliste.
  return <Overview id={id} plan={parseServingsParam(plan)} />;
}
