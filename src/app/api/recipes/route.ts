import { NextRequest, NextResponse } from "next/server";
import { readWebJsonBody } from "@/lib/json-body";
import { prisma } from "@/lib/prisma";
import { requireFamily, unauthorized } from "@/lib/auth-helpers";
import { invalidInput } from "@/lib/api-errors";
import { createRecipeSchema } from "@/lib/validators";
import { createRecipe, fuzzyRecipeIds } from "@/lib/recipes";

const VALID_SOURCES = ["manual", "ai_generated", "scanned", "imported"] as const;
type ValidSource = typeof VALID_SOURCES[number];
const isValidSource = (s: string | null): s is ValidSource =>
  s !== null && (VALID_SOURCES as readonly string[]).includes(s);

export async function GET(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search") || "";
  const tag = searchParams.get("tag");
  const favoritesOnly = searchParams.get("favorites") === "true";
  const source = searchParams.get("source");

  // Wörtliche Treffer plus Tippfehler-Treffer (#158); alle übrigen Filter gelten für beide.
  const fuzzyIds = search ? await fuzzyRecipeIds(search, user.familyId) : [];

  const recipes = await prisma.recipe.findMany({
    where: {
      familyId: user.familyId,
      ...(search && {
        OR: [
          { title: { contains: search, mode: "insensitive" } },
          { description: { contains: search, mode: "insensitive" } },
          { id: { in: fuzzyIds } },
        ],
      }),
      ...(tag && { tags: { some: { tag: { name: tag } } } }),
      ...(favoritesOnly && {
        favorites: { some: { userId: user.id } },
      }),
      ...(isValidSource(source) && { source }),
    },
    include: {
      tags: { include: { tag: true } },
      favorites: { where: { userId: user.id } },
      createdBy: { select: { name: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  return NextResponse.json(recipes);
}

export async function POST(request: NextRequest) {
  const user = await requireFamily();
  if (!user) return unauthorized();

  const parsedBody = await readWebJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;
  const parsed = createRecipeSchema.safeParse(body);
  if (!parsed.success) {
    console.error("[POST /api/recipes] Validation failed:", JSON.stringify(parsed.error.flatten().fieldErrors, null, 2));
    console.error("[POST /api/recipes] Raw body:", JSON.stringify(body, null, 2));
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  // autoClassifyComponents nur hier: mehrteilige Gerichte in Komponenten zu
  // zerlegen kostet einen KI-Aufruf. Am Telefon und ueber MCP wartet jemand,
  // dort schickt der Aufrufer Komponenten mit oder eben nicht.
  const created = await createRecipe(parsed.data, { userId: user.id, familyId: user.familyId }, {
    autoClassifyComponents: true,
  });

  return NextResponse.json(created, { status: 201 });
}
