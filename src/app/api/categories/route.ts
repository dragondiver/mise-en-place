import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";

export async function GET() {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const categories = await prisma.ingredient.findMany({
    select: { category: true },
    distinct: ["category"],
    orderBy: { category: "asc" },
  });

  return NextResponse.json(categories.map((c) => c.category));
}
