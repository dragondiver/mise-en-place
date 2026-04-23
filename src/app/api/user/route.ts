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

  const data: Record<string, string> = {};
  if (parsed.data.name !== undefined) data.name = parsed.data.name;
  if (parsed.data.email !== undefined) {
    // Check uniqueness
    const existing = await prisma.user.findUnique({
      where: { email: parsed.data.email },
    });
    if (existing && existing.id !== user.id) {
      return badRequest("Email already in use");
    }
    data.email = parsed.data.email;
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
