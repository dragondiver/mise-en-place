import { NextResponse } from "next/server";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { INGREDIENT_CATEGORIES } from "@/lib/ai";

export async function GET() {
  const user = await requireFamily();
  if (!user) return unauthorized();

  return NextResponse.json([...INGREDIENT_CATEGORIES]);
}
