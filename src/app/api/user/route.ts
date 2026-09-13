import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, unauthorized, badRequest } from "@/lib/auth-helpers";
import { z } from "zod";

const updateUserSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  email: z.string().email().optional(),
});

export async function PUT(request: NextRequest) {
  const user = await requireAuth();
  if (!user) return unauthorized();

  const body = await request.json();
  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(JSON.stringify(parsed.error.flatten().fieldErrors));
  }

  const data: Record<string, string | null> = {};
  if (parsed.data.name !== undefined) data.name = parsed.data.name;
  if (parsed.data.email !== undefined) {
    const newEmail = parsed.data.email.toLowerCase();

    // ADMIN_EMAILS grants the admin role to whoever is signed in under one of
    // these addresses (see auth.ts jwt callback) — self-service email changes
    // are never verified against actual ownership of the new address, so
    // without this check anyone could set their email to an admin address
    // and have the next session refresh silently promote them to admin.
    const adminEmails = (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    if (adminEmails.includes(newEmail)) {
      return badRequest("This email address cannot be used");
    }

    // Check uniqueness
    const existing = await prisma.user.findUnique({
      where: { email: newEmail },
    });
    if (existing && existing.id !== user.id) {
      return badRequest("Email already in use");
    }
    data.email = newEmail;
    // The new address hasn't been verified by actually signing in with it —
    // clear the flag rather than carrying over verification of the old one.
    data.emailVerified = null;
  }

  if (Object.keys(data).length === 0) {
    return badRequest("No valid fields to update");
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    select: { id: true, name: true, email: true },
    data,
  });

  return NextResponse.json(updated);
}
