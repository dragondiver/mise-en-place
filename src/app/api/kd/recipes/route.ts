import { NextRequest, NextResponse } from "next/server";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { kdFavorites, kdNewest, kdSearch } from "@/lib/kd-data";

/**
 * Rezeptliste fürs Küchen-Display: ohne `q` die Favoriten der ganzen Familie,
 * mit `q` die Treffer in Titel und Zutaten aller Rezepte der Familie,
 * mit `liste=neueste` (ohne `q`) die 20 zuletzt angelegten Rezepte.
 */
export async function GET(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const params = new URL(request.url).searchParams;
  const q = (params.get("q") ?? "").trim().slice(0, 100);
  if (!q && params.get("liste") === "neueste") {
    return NextResponse.json({ mode: "newest", query: "", recipes: await kdNewest(user.familyId) });
  }
  if (!q) return NextResponse.json({ mode: "favorites", query: "", recipes: await kdFavorites(user.familyId) });
  return NextResponse.json({ mode: "search", query: q, recipes: await kdSearch(user.familyId, q) });
}
