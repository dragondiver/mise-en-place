import { NextRequest, NextResponse } from "next/server";
import { readWebJsonBody } from "@/lib/json-body";
import { prisma } from "@/lib/prisma";
import { requireAuth, unauthorized } from "@/lib/auth-helpers";
import { apiError, invalidInput } from "@/lib/api-errors";
import { z } from "zod";

const respondSchema = z.object({
  invitationId: z.string().uuid(),
  action: z.enum(["accept", "decline"]),
});

export async function POST(request: NextRequest) {
  const user = await requireAuth();
  if (!user) return unauthorized();

  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const parsed = respondSchema.safeParse(body);
  if (!parsed.success) return invalidInput(parsed.error.flatten().fieldErrors);

  const invitation = await prisma.invitation.findUnique({
    where: { id: parsed.data.invitationId },
  });

  if (!invitation || invitation.inviteeId !== user.id || invitation.status !== "pending") {
    return apiError("invitation_not_found", 400);
  }

  if (parsed.data.action === "decline") {
    await prisma.invitation.update({
      where: { id: invitation.id },
      data: { status: "declined" },
    });
    return NextResponse.json({ ok: true });
  }

  // Accept: move user to new family, clean up old family if empty
  const oldFamilyId = user.familyId;

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { familyId: invitation.familyId },
    });

    await tx.invitation.update({
      where: { id: invitation.id },
      data: { status: "accepted" },
    });

    // Decline any other pending invitations for this user
    await tx.invitation.updateMany({
      where: { inviteeId: user.id, status: "pending" },
      data: { status: "declined" },
    });
  });

  // Clean up old family if empty
  if (oldFamilyId) {
    const remaining = await prisma.user.count({ where: { familyId: oldFamilyId } });
    if (remaining === 0) {
      await prisma.family.delete({ where: { id: oldFamilyId } });
    }
  }

  return NextResponse.json({ ok: true });
}
