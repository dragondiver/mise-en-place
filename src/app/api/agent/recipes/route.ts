import { NextRequest, NextResponse } from "next/server";
import { createRecipeSchema } from "@/lib/validators";
import { requireAgentAuth } from "@/lib/agent-auth";
import { readJsonBody } from "@/lib/json-body";
import { createRecipe } from "@/lib/recipes";
import { AGENT_RECIPE_FILTERS, searchKochbuchRecipes, type AgentRecipeFilter } from "@/lib/kochbuch";

const AGENT_SEARCH_DEFAULT_LIMIT = 5;
const AGENT_SEARCH_MAX_LIMIT = 20;
const AGENT_SEARCH_MAX_QUERY_LENGTH = 200;

type SearchParams = { q: string; filters: AgentRecipeFilter[]; limit: number };

/** Liest q, filter und limit. Ein Fehler kommt als Satz zurück, den das Gerät weitergeben kann. */
function parseSearchParams(params: URLSearchParams): SearchParams | { error: string } {
  const q = params.get("q") ?? "";
  if (q.length > AGENT_SEARCH_MAX_QUERY_LENGTH) {
    return { error: `q must be at most ${AGENT_SEARCH_MAX_QUERY_LENGTH} characters` };
  }

  // filter=proteinRich&filter=quick und filter=proteinRich,quick sind gleich.
  const filters: AgentRecipeFilter[] = [];
  for (const raw of params.getAll("filter").flatMap((f) => f.split(","))) {
    const name = raw.trim();
    if (!name) continue;
    if (!(AGENT_RECIPE_FILTERS as readonly string[]).includes(name)) {
      return { error: `unknown filter "${name}", allowed: ${AGENT_RECIPE_FILTERS.join(", ")}` };
    }
    if (!filters.includes(name as AgentRecipeFilter)) filters.push(name as AgentRecipeFilter);
  }

  const rawLimit = params.get("limit");
  let limit = AGENT_SEARCH_DEFAULT_LIMIT;
  if (rawLimit !== null) {
    limit = /^\d+$/.test(rawLimit) ? Number(rawLimit) : NaN;
    if (!(limit >= 1 && limit <= AGENT_SEARCH_MAX_LIMIT)) {
      return { error: `limit must be a whole number from 1 to ${AGENT_SEARCH_MAX_LIMIT}` };
    }
  }

  return { q, filters, limit };
}

/**
 * GET /api/agent/recipes?q=…&filter=…&limit=… — Rezeptsuche für Elektra,
 * Telefon und Küchen-Display (#159). Dieselben Treffer wie das Suchfeld der
 * Kochbuch-Seite, Antwort in Kurzform zum Vorlesen. Vertrag: docs/agent-api.md.
 */
export async function GET(request: NextRequest) {
  const agent = await requireAgentAuth();
  if (!agent) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = parseSearchParams(new URL(request.url).searchParams);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const result = await searchKochbuchRecipes(agent.familyId, parsed.q, parsed.filters, parsed.limit);
  return NextResponse.json(result);
}

export async function POST(request: NextRequest) {
  const agent = await requireAgentAuth();
  if (!agent) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const json = await readJsonBody(request);
  if (!json.ok) return json.response;
  const parsed = createRecipeSchema.safeParse(json.body);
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
