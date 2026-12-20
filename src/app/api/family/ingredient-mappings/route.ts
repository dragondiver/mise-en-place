import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";

// Die Zuordnungen Rohname -> Einkaufsname der eigenen Familie (#370).
export async function GET() {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const rows = await prisma.ingredientMapping.findMany({
    where: { familyId: user.familyId },
    orderBy: [{ shoppingName: "asc" }, { rawName: "asc" }],
    select: { id: true, rawName: true, shoppingName: true, handling: true, part: true, source: true },
  });
  return NextResponse.json(rows);
}
