import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";

export async function GET() {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const invitations = await prisma.invitation.findMany({
    where: { inviterId: user.id, status: "pending" },
    include: {
      invitee: { select: { name: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(
    invitations.map((inv) => ({
      id: inv.id,
      inviteeName: inv.invitee?.name ?? null,
      inviteeEmail: inv.invitee?.email ?? inv.inviteeEmail,
      createdAt: inv.createdAt,
    }))
  );
}
