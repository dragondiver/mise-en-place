import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";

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

  return NextResponse.json({ id: family.id, name: family.name, members: family.users });
}
