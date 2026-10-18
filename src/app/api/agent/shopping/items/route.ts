import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAgentAuth } from "@/lib/agent-auth";
import { addOrMergeItem } from "@/lib/shopping-merge";

const addItemSchema = z.object({
  name: z.string().min(1),
  amount: z.number().nonnegative().default(1),
  unit: z.enum(["g", "kg", "ml", "l", "stueck", "el", "tl", "prise", "bund", "dose", "packung"]).default("stueck"),
  category: z.string().default("Sonstiges"),
});

export async function POST(request: NextRequest) {
  const agent = await requireAgentAuth();
  if (!agent) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const parsed = addItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten().fieldErrors }, { status: 400 });
  }

  const list = await prisma.shoppingList.findFirst({
    where: { familyId: agent.familyId },
    orderBy: { createdAt: "desc" },
  });
  if (!list) return NextResponse.json({ error: "No active list" }, { status: 404 });

  const item = await addOrMergeItem(list.id, parsed.data);

  return NextResponse.json({
    id: item.id,
    name: item.ingredient.name,
    amount: String(item.amount),
    unit: item.unit,
    listId: list.id,
    listName: list.name,
  }, { status: 201 });
}
