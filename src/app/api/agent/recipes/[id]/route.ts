import { NextRequest, NextResponse } from "next/server";
import { updateRecipeSchema } from "@/lib/validators";
import { requireAgentAuth } from "@/lib/agent-auth";
import { readJsonBody } from "@/lib/json-body";
import { getRecipe, updateRecipe } from "@/lib/recipes";

/**
 * GET /api/agent/recipes/[id] — Rezept lesen.
 *
 * Das KI-Telefon braucht das, um ein gespeichertes Rezept zu ändern, ohne
 * es im Gespräch komplett neu diktiert zu bekommen.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const agent = await requireAgentAuth();
  if (!agent) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;

  const recipe = await getRecipe(id, agent);
  if (!recipe) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json(recipe);
}

/**
 * PUT /api/agent/recipes/[id] — bestehendes Rezept überschreiben.
 *
 * Gedacht für den Fall „mach das nochmal, aber mit Hähnchen": das Telefon
 * hat das Rezept schon gespeichert und soll es ändern, statt eine zweite,
 * fast identische Fassung anzulegen.
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const agent = await requireAgentAuth();
  if (!agent) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;

  const json = await readJsonBody(request);
  if (!json.ok) return json.response;
  const body = json.body;
  const parsed = updateRecipeSchema.safeParse(body);
  if (!parsed.success) {
    console.error(
      "[PUT /api/agent/recipes/[id]] Validation failed:",
      JSON.stringify(parsed.error.flatten().fieldErrors, null, 2),
    );
    return NextResponse.json({ error: parsed.error.flatten().fieldErrors }, { status: 400 });
  }

  // Familien-Scope und Teil-Update-Semantik stecken in updateRecipe: nur was
  // der Aufrufer wirklich geschickt hat, wird geschrieben.
  const recipe = await updateRecipe(
    id,
    parsed.data,
    Object.keys(body as Record<string, unknown>),
    agent,
  );
  if (!recipe) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({ id: recipe.id, title: recipe.title });
}
