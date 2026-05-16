import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, unauthorized, badRequest } from "@/lib/auth-helpers";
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
  if (!parsed.success) return badRequest("Ungültige E-Mail");

  const email = parsed.data.email.toLowerCase();

  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) return badRequest("Nutzer existiert bereits");

  const invite = await prisma.siteInvite.upsert({
    where: { email },
    create: { email },
    update: { usedAt: null, createdAt: new Date() },
  });
  return NextResponse.json(invite, { status: 201 });
}
