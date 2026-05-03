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

  // Remove user from family
  await prisma.user.update({
    where: { id },
    data: { familyId: null },
  });

  // Delete any pending invitations for this user
  await prisma.invitation.deleteMany({
    where: {
      familyId: user.familyId,
      inviteeId: id,
    },
  });

  // Check if family is now empty
  const remainingMemberCount = await prisma.user.count({
    where: { familyId: user.familyId },
  });

  // If family is empty, delete it
  if (remainingMemberCount === 0) {
    await prisma.family.delete({
      where: { id: user.familyId },
    });
  }

  return NextResponse.json({ ok: true });
}
