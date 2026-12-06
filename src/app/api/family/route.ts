import { NextRequest, NextResponse } from "next/server";
import { readWebJsonBody } from "@/lib/json-body";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { apiError, invalidInput } from "@/lib/api-errors";

export async function GET() {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const family = await prisma.family.findUnique({
    where: { id: user.familyId },
    include: {
      users: { select: { id: true, name: true, email: true } },
    },
  });

  if (!family) return apiError("not_found", 404);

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

  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  const data: Record<string, unknown> = {};

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || body.name.trim().length === 0 || body.name.length > 100) {
      return invalidInput({ name: ["must be a non-empty string (max 100 chars)"] });
    }
    data.name = body.name.trim();
  }

  if (body.categorySortOrder !== undefined) {
    if (!Array.isArray(body.categorySortOrder) || !body.categorySortOrder.every((c: unknown) => typeof c === "string")) {
      return invalidInput({ categorySortOrder: ["must be an array of strings"] });
    }
    data.categorySortOrder = body.categorySortOrder;
  }

  if (body.shoppingStandards !== undefined) {
    if (!Array.isArray(body.shoppingStandards) || !body.shoppingStandards.every((s: unknown) => typeof s === "string")) {
      return invalidInput({ shoppingStandards: ["must be an array of strings"] });
    }
    data.shoppingStandards = body.shoppingStandards;
  }

  if (Object.keys(data).length === 0) {
    return apiError("no_valid_fields", 400);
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
