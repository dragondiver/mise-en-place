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
    shoppingStandards: family.shoppingStandards,
  });
}

export async function PUT(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const body = await request.json();

  const data: Record<string, unknown> = {};

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || body.name.trim().length === 0 || body.name.length > 100) {
      return badRequest("name must be a non-empty string (max 100 chars)");
    }
    data.name = body.name.trim();
  }

  if (body.categorySortOrder !== undefined) {
    if (!Array.isArray(body.categorySortOrder) || !body.categorySortOrder.every((c: unknown) => typeof c === "string")) {
      return badRequest("categorySortOrder must be an array of strings");
    }
    data.categorySortOrder = body.categorySortOrder;
  }

  if (body.shoppingStandards !== undefined) {
    if (!Array.isArray(body.shoppingStandards) || !body.shoppingStandards.every((s: unknown) => typeof s === "string")) {
      return badRequest("shoppingStandards must be an array of strings");
    }
    data.shoppingStandards = body.shoppingStandards;
  }

  if (Object.keys(data).length === 0) {
    return badRequest("No valid fields to update");
  }

  const family = await prisma.family.update({
    where: { id: user.familyId },
    data,
  });

  return NextResponse.json({
    name: family.name,
    categorySortOrder: family.categorySortOrder,
    shoppingStandards: family.shoppingStandards,
  });
}
