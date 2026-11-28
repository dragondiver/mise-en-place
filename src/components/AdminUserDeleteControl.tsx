"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

export type AdminDeleteInfo = {
  favoriteCount: number;
  noteCount: number;
  recipeCount: number;
  mealPlanCount: number;
  sentInvitationCount: number;
  deletable: boolean;
};

export function AdminUserDeleteControl({
  user,
  busy,
  onDelete,
}: {
  user: AdminDeleteInfo;
  busy: boolean;
  onDelete: () => void;
}) {
  const t = useTranslations("settings");
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        disabled={busy}
        className="text-xs text-stone-300 hover:text-red-500 transition-colors flex-shrink-0 disabled:opacity-50"
      >
        {t("adminDelete")}
      </button>
    );
  }

  if (!user.deletable) {
    const reasons = [
      user.recipeCount > 0 && t("adminBlockedRecipes", { count: user.recipeCount }),
      user.mealPlanCount > 0 && t("adminBlockedMealPlans", { count: user.mealPlanCount }),
      user.sentInvitationCount > 0 && t("adminBlockedInvitations", { count: user.sentInvitationCount }),
    ].filter(Boolean);
    return (
      <div className="flex items-center gap-1 flex-shrink-0">
        <span className="text-xs text-stone-500">
          {t("adminBlocked", { reasons: reasons.join(", ") })}
        </span>
        <button
          onClick={() => setOpen(false)}
          className="px-2 py-0.5 text-xs text-stone-400 hover:text-stone-700 transition-colors"
        >
          {t("adminClose")}
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1 flex-shrink-0">
      <span className="text-xs text-stone-500">
        {t("adminDeleteConfirm")}
        {user.favoriteCount > 0 && ` ${t("adminDeleteFavorites", { count: user.favoriteCount })}`}
        {user.noteCount > 0 && ` ${t("adminDeleteNotes", { count: user.noteCount })}`}
      </span>
      <button
        onClick={() => { setOpen(false); onDelete(); }}
        disabled={busy}
        className="px-2 py-0.5 text-xs font-medium bg-red-500 text-white rounded-md hover:bg-red-600 disabled:opacity-50 transition-colors"
      >
        {t("adminDeleteYes")}
      </button>
      <button
        onClick={() => setOpen(false)}
        className="px-2 py-0.5 text-xs text-stone-400 hover:text-stone-700 transition-colors"
      >
        {t("adminDeleteNo")}
      </button>
    </div>
  );
}
