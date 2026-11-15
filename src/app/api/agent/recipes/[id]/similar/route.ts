import { NextRequest, NextResponse } from "next/server";
import { requireAgentAuth } from "@/lib/agent-auth";
import { findSimilarRecipes } from "@/lib/recipes";
import { recipeSummaries } from "@/lib/kochbuch";

/**
 * GET /api/agent/recipes/[id]/similar — „Was ist ähnlich wie …?“ für die
 * Sprachgeräte (#159). Dieselbe Ähnlichkeit wie /api/recipes/[id]/similar
 * (#158), jedes Rezept in der Kurzform der Suche plus den gemeinsamen
 * Hauptzutaten. Vertrag: docs/agent-api.md.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const agent = await requireAgentAuth();
  if (!agent) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;

  const similar = await findSimilarRecipes(id, agent.familyId);
  if (!similar) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const summaries = await recipeSummaries(agent.familyId, similar.map((s) => s.id));
  const shared = new Map(similar.map((s) => [s.id, s.shared]));
  return NextResponse.json({
    recipes: summaries.map((r) => ({ ...r, shared: shared.get(r.id) ?? [] })),
  });
}
