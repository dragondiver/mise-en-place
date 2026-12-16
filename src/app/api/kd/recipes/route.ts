import { NextRequest, NextResponse } from "next/server";
import { badRequest, requireFamily, unauthorized } from "@/lib/auth-helpers";
import { kdFavorites, kdKochbuch, kdNewest, kdSearch } from "@/lib/kd-data";
import { parseKochbuchAuswahl } from "@/lib/kd-kochbuch";

/**
 * Rezeptliste fürs Küchen-Display: ohne `q` die Favoriten der ganzen Familie,
 * mit `q` die Treffer in Titel und Zutaten aller Rezepte der Familie,
 * mit `liste=neueste` (ohne `q`) die 20 zuletzt angelegten Rezepte,
 * mit `liste=kochbuch` (ohne `q`) das Kochbuch als flache Liste nach Titel, gefiltert mit
 * `filter` (kommagetrennt aus vegetarian, vegan, inSeason) und `kueche`; `cuisines` nennt
 * die Küchen, zu denen es Rezepte gibt (#349).
 */
export async function GET(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const params = new URL(request.url).searchParams;
  const q = (params.get("q") ?? "").trim().slice(0, 100);
  if (!q && params.get("liste") === "neueste") {
    return NextResponse.json({ mode: "newest", query: "", recipes: await kdNewest(user.familyId) });
  }
  if (!q && params.get("liste") === "kochbuch") {
    const auswahl = parseKochbuchAuswahl(params.get("filter"), params.get("kueche"));
    if (!auswahl) return badRequest("Unbekannter Filter oder unbekannte Küche");
    const { recipes, cuisines } = await kdKochbuch(user.familyId, auswahl.filters, auswahl.cuisine);
    return NextResponse.json({ mode: "kochbuch", query: "", recipes, cuisines });
  }
  if (!q) return NextResponse.json({ mode: "favorites", query: "", recipes: await kdFavorites(user.familyId) });
  return NextResponse.json({ mode: "search", query: q, recipes: await kdSearch(user.familyId, q) });
}
