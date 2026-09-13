import { NextRequest, NextResponse } from "next/server";
import { createRecipeSchema } from "@/lib/validators";
import { requireAgentAuth } from "@/lib/agent-auth";
import { createRecipe } from "@/lib/recipes";

export async function POST(request: NextRequest) {
  const agent = await requireAgentAuth();
  if (!agent) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const parsed = createRecipeSchema.safeParse(body);
  if (!parsed.success) {
    console.error("[POST /api/agent/recipes] Validation failed:", JSON.stringify(parsed.error.flatten().fieldErrors, null, 2));
    return NextResponse.json(
      { error: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const recipe = await createRecipe(parsed.data, agent);

  return NextResponse.json(
    {
      id: recipe.id,
      title: recipe.title,
    },
    { status: 201 },
  );
}
