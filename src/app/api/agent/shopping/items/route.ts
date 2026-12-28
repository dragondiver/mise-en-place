import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAgentAuth } from "@/lib/agent-auth";
import { readJsonBody } from "@/lib/json-body";
import { addOrMergeItem } from "@/lib/shopping-merge";
import { UNITS } from "@/lib/units";
import { RECIPE_LIMITS, ingredientCategorySchema } from "@/lib/validators";

const addItemSchema = z.object({
  name: z.string().trim().min(1).max(RECIPE_LIMITS.ingredientNameMax),
  amount: z.number().nonnegative().default(1),
  unit: z.enum(UNITS).default("stueck"),
  category: ingredientCategorySchema,
});

export async function POST(request: NextRequest) {
  const agent = await requireAgentAuth();
  if (!agent) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const json = await readJsonBody(request);
  if (!json.ok) return json.response;
  const parsed = addItemSchema.safeParse(json.body);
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
