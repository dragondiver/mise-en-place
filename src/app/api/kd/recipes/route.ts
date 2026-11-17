import { NextRequest, NextResponse } from "next/server";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { kdFavorites, kdSearch } from "@/lib/kd-data";

/**
 * Rezeptliste fürs Küchen-Display: ohne `q` die Favoriten der ganzen Familie,
 * mit `q` die Treffer in Titel und Zutaten aller Rezepte der Familie.
 */
export async function GET(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  if (!q) return NextResponse.json({ mode: "favorites", query: "", recipes: await kdFavorites(user.familyId) });
  return NextResponse.json({ mode: "search", query: q, recipes: await kdSearch(user.familyId, q) });
}
