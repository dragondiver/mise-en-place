import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized, badRequest } from "@/lib/auth-helpers";

export async function GET() {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const family = await prisma.family.findUnique({
    where: { id: user.familyId },
    include: {
      users: { select: { id: true, name: true, email: true } },
    },
  });

  if (!family) return NextResponse.json({ error: "Family not found" }, { status: 404 });

  return NextResponse.json({
    id: family.id,
    name: family.name,
    members: family.users,
    categorySortOrder: family.categorySortOrder,
  });
}

export async function PUT(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const body = await request.json();

  if (!body.categorySortOrder || !Array.isArray(body.categorySortOrder)) {
    return badRequest("categorySortOrder must be an array of strings");
  }

  if (!body.categorySortOrder.every((c: unknown) => typeof c === "string")) {
    return badRequest("categorySortOrder must be an array of strings");
  }

  const family = await prisma.family.update({
    where: { id: user.familyId },
    data: { categorySortOrder: body.categorySortOrder },
  });

  return NextResponse.json({ categorySortOrder: family.categorySortOrder });
}
