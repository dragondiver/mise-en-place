import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized, badRequest } from "@/lib/auth-helpers";
import { z } from "zod";

const inviteSchema = z.object({ email: z.string().email() });

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const body = await request.json();
  const parsed = inviteSchema.safeParse(body);
  if (!parsed.success) return badRequest("Valid email required");

  const invitee = await prisma.user.findUnique({
    where: { email: parsed.data.email },
  });

  if (!invitee) {
    return NextResponse.json(
      { error: "User not found. They need to register first." },
      { status: 404 }
    );
  }

  if (invitee.id === user.id) {
    return badRequest("You cannot invite yourself");
  }

  if (invitee.familyId === user.familyId) {
    return badRequest("User is already in your family");
  }

  // Check for existing pending invitation
  const existing = await prisma.invitation.findUnique({
    where: {
      familyId_inviteeId_status: {
        familyId: user.familyId,
        inviteeId: invitee.id,
        status: "pending",
      },
    },
  });

  if (existing) {
    return badRequest("Invitation already sent");
  }

  await prisma.invitation.create({
    data: {
      familyId: user.familyId,
      inviterId: user.id,
      inviteeId: invitee.id,
    },
  });

  return NextResponse.json({ ok: true });
}
