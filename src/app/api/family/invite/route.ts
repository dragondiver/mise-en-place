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

  // Find user to invite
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

  if (invitee.familyId !== null) {
    return badRequest("User is already a member of a family");
  }

  // Add to family
  await prisma.user.update({
    where: { id: invitee.id },
    data: { familyId: user.familyId },
  });

  return NextResponse.json({ ok: true });
}
