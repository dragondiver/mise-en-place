import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";

export async function GET() {
  const user = await requireFamily();
  if (!user) {
    return unauthorized();
  }
  const tags = await prisma.tag.findMany({
    where: { recipes: { some: { recipe: { familyId: user.familyId } } } },
    orderBy: { name: "asc" },
  });
  return NextResponse.json(tags);
}
