import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, unauthorized } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin();
  if (!user) return unauthorized();

  const { id } = await params;
  await prisma.siteInvite.delete({ where: { id } }).catch(() => null);
  return new NextResponse(null, { status: 204 });
}
