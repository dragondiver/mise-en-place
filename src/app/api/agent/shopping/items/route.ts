import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAgentAuth } from "@/lib/agent-auth";
import { isSameIngredientName } from "@/lib/ingredient-match";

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

  const respond = (item: { id: string; amount: unknown; unit: string; ingredient: { name: string } }) =>
    NextResponse.json({
      id: item.id,
      name: item.ingredient.name,
      amount: String(item.amount),
      unit: item.unit,
      listId: list.id,
      listName: list.name,
    }, { status: 201 });

  // Sprachmodelle schicken "Tomaten", der Wochenplan legt "Tomate" an. Steht die
  // Zutat in Singular oder Plural schon offen auf der Liste, wird zusammengeführt.
  // Abgehakte Zeilen bleiben außen vor (noch nicht entschieden, siehe #133).
  const openItems = await prisma.shoppingItem.findMany({
    where: { shoppingListId: list.id, checked: false },
    include: { ingredient: true },
    orderBy: { createdAt: "asc" },
  });
  const matches = openItems
    .filter((i) => isSameIngredientName(i.ingredient.name, parsed.data.name))
    .sort((a, b) => Number(b.ingredient.name === parsed.data.name) - Number(a.ingredient.name === parsed.data.name));

  // Gleiche Einheit: Menge addieren. Andere Einheit: eigene Zeile, keine Umrechnung.
  const sameUnit = matches.find((i) => i.unit === parsed.data.unit);
  if (sameUnit) {
    const merged = await prisma.shoppingItem.update({
      where: { id: sameUnit.id },
      data: { amount: { increment: parsed.data.amount } },
      include: { ingredient: true },
    });
    return respond(merged);
  }

  const ingredient = matches[0]?.ingredient ?? await prisma.ingredient.upsert({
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

  return respond(item);
}
