import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAgentAuth } from "@/lib/agent-auth";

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
