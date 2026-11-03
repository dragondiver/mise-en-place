import { NextResponse } from "next/server";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { getKochbuch } from "@/lib/kochbuch";

export async function GET() {
  const user = await requireFamily();
  if (!user) {
    return unauthorized();
  }
  return NextResponse.json(await getKochbuch(user.familyId));
}
