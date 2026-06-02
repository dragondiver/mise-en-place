import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { headers } from "next/headers";

const AGENT_SECRET = process.env.AGENT_SECRET;
const FAMILY_EMAIL = process.env.AGENT_FAMILY_EMAIL;

async function requireAgentAuth(): Promise<{ familyId: string } | null> {
  const headersList = await headers();
  const auth = headersList.get("authorization");
  if (!auth || !AGENT_SECRET || auth !== `Bearer ${AGENT_SECRET}`) return null;
  if (!FAMILY_EMAIL) return null;

  const user = await prisma.user.findUnique({
    where: { email: FAMILY_EMAIL },
    select: { familyId: true },
  });
  if (!user?.familyId) return null;
  return { familyId: user.familyId };
}

export async function GET() {
  const agent = await requireAgentAuth();
  if (!agent) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const list = await prisma.shoppingList.findFirst({
    where: { familyId: agent.familyId },
    orderBy: { createdAt: "desc" },
    include: {
      items: {
        include: { ingredient: true },
        orderBy: { ingredient: { category: "asc" } },
      },
    },
  });

  if (!list) return NextResponse.json({ error: "No active list" }, { status: 404 });

  return NextResponse.json({
    id: list.id,
    name: list.name,
    items: list.items.map((item) => ({
      id: item.id,
      name: item.ingredient.name,
      amount: String(item.amount),
      unit: item.unit,
      checked: item.checked,
    })),
  });
}
