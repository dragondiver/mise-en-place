import { checkRateLimit } from "./rate-limit";

/**
 * Budget for the AI calls that run as a side effect of an ordinary write:
 * nutrition estimate, main-ingredient judgement (#169), cuisine/diet/season
 * profile (#157), step-ingredient extraction (#221) and component
 * classification in recipes.ts, plus categorisation and ingredient-name
 * normalisation in shopping.ts (issue #114). That is seven call types; a new
 * recipe can use up to five of the budget (the recipes.ts ones).
 * The routes that call the AI directly (ai/generate, ai/scan, imports,
 * shopping/scan) have limits of their own.
 *
 * One counter per family across all of them, because the risk is a runaway loop
 * (telefon-ai, an MCP client) creating recipes, not a single expensive call.
 * Over budget, callers skip only the AI step — the recipe or list is still
 * saved, and /api/agent/* answers exactly as before.
 */
export const AI_ENRICHMENT_MAX = 100;
export const AI_ENRICHMENT_WINDOW_MS = 60 * 60_000;
const ACTION = "ai_enrichment";

export async function allowAiEnrichment(familyId: string, what: string): Promise<boolean> {
  const allowed = await checkRateLimit(
    `family:${familyId}`,
    ACTION,
    AI_ENRICHMENT_WINDOW_MS,
    AI_ENRICHMENT_MAX,
  );
  if (!allowed) {
    // Skipping is deliberate, but never silent: without this line a missing
    // nutrition value would look like a failed AI call, or like nothing at all.
    console.warn(
      `[ai-budget] ${what} uebersprungen: Familie ${familyId} hat ${AI_ENRICHMENT_MAX} KI-Aufrufe pro Stunde erreicht`,
    );
  }
  return allowed;
}
