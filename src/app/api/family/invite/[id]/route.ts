import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { id } = await params;

  const invitation = await prisma.invitation.findUnique({
    where: { id },
    select: { inviterId: true, status: true },
  });

  if (!invitation || invitation.inviterId !== user.id || invitation.status !== "pending") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await prisma.invitation.delete({ where: { id } });

  return NextResponse.json({ ok: true });
}
