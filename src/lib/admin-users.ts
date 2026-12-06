/**
 * Was einen Nutzer unlöschbar macht: Rezepte, Wochenplan-Einträge und verschickte
 * Einladungen verweisen ohne `onDelete: Cascade` auf ihn (siehe prisma/schema.prisma).
 * Die Nutzerliste und DELETE /api/admin/users/[id] benutzen dieselbe Prüfung.
 */
export const USER_DELETE_BLOCKER_SELECT = {
  recipes: true,
  mealPlans: true,
  sentInvitations: true,
} as const;

export type UserDeleteBlockers = {
  recipeCount: number;
  mealPlanCount: number;
  sentInvitationCount: number;
  deletable: boolean;
};

export function userDeleteBlockers(count: {
  recipes: number;
  mealPlans: number;
  sentInvitations: number;
}): UserDeleteBlockers {
  return {
    recipeCount: count.recipes,
    mealPlanCount: count.mealPlans,
    sentInvitationCount: count.sentInvitations,
    deletable: count.recipes + count.mealPlans + count.sentInvitations === 0,
  };
}
