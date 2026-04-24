import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, unauthorized } from "@/lib/auth-helpers";

export async function GET() {
  const user = await requireAuth();
  if (!user) return unauthorized();

  const invitations = await prisma.invitation.findMany({
    where: { inviteeId: user.id, status: "pending" },
    include: {
      family: { select: { name: true } },
      inviter: { select: { name: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(
    invitations.map((inv) => ({
      id: inv.id,
      familyName: inv.family.name,
      inviterName: inv.inviter.name,
      inviterEmail: inv.inviter.email,
      createdAt: inv.createdAt,
    }))
  );
}
