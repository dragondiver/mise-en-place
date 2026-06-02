import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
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

  const ingredient = await prisma.ingredient.upsert({
    where: { name: parsed.data.name },
    update: {},
    create: { name: parsed.data.name, category: parsed.data.category },
  });

  const item = await prisma.shoppingItem.create({
    data: {
      shoppingListId: list.id,
      ingredientId: ingredient.id,
      amount: parsed.data.amount,
      unit: parsed.data.unit,
      isManual: true,
    },
    include: { ingredient: true },
  });

  return NextResponse.json({
    id: item.id,
    name: item.ingredient.name,
    amount: String(item.amount),
    unit: item.unit,
    listId: list.id,
    listName: list.name,
  }, { status: 201 });
}
