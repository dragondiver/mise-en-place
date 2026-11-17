import { NextResponse } from "next/server";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { kdToday } from "@/lib/kd-data";

/** Was heute im Wochenplan der Familie steht (Küchen-Display). */
export async function GET() {
  const user = await requireFamily();
  if (!user) return unauthorized();
  return NextResponse.json(await kdToday(user.familyId));
}
