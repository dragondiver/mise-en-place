import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, unauthorized } from "@/lib/auth-helpers";
import { apiError } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

export async function GET() {
  const user = await requireAdmin();
  if (!user) return unauthorized();

  const invites = await prisma.siteInvite.findMany({
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json(invites);
}

const schema = z.object({ email: z.string().email() });

export async function POST(req: NextRequest) {
  const user = await requireAdmin();
  if (!user) return unauthorized();

  const body = await req.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) return apiError("invalid_email", 400);

  const email = parsed.data.email.toLowerCase();

  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) return apiError("user_exists", 400);

  const invite = await prisma.siteInvite.upsert({
    where: { email },
    create: { email },
    update: { usedAt: null, createdAt: new Date() },
  });
  return NextResponse.json(invite, { status: 201 });
}
