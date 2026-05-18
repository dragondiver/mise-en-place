import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized, badRequest } from "@/lib/auth-helpers";

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { id } = await params;

  // Check if trying to remove self
  if (id === user.id) {
    return badRequest("Cannot remove yourself");
  }

  // Look up target user
  const target = await prisma.user.findUnique({
    where: { id },
    select: { familyId: true },
  });

  // Check if target exists and is in the same family
  if (!target || target.familyId !== user.familyId) {
    return NextResponse.json(
      { error: "Not in your family" },
      { status: 403 }
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { familyId: null } });
    await tx.invitation.deleteMany({ where: { familyId: user.familyId, inviteeId: id } });

    const remainingMemberCount = await tx.user.count({ where: { familyId: user.familyId } });
    if (remainingMemberCount === 0) {
      await tx.family.delete({ where: { id: user.familyId } });
    }
  });

  return NextResponse.json({ ok: true });
}
