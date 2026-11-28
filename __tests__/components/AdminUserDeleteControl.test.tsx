import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${values.count ?? values.reasons})` : key,
}));

import { AdminUserDeleteControl } from "@/components/AdminUserDeleteControl";

const base = {
  favoriteCount: 0,
  noteCount: 0,
  recipeCount: 0,
  mealPlanCount: 0,
  sentInvitationCount: 0,
  deletable: true,
};

describe("AdminUserDeleteControl", () => {
  it("löschbarer Nutzer: Dialog bietet den Löschknopf", () => {
    const onDelete = vi.fn();
    render(<AdminUserDeleteControl user={base} busy={false} onDelete={onDelete} />);
    fireEvent.click(screen.getByRole("button", { name: "adminDelete" }));
    fireEvent.click(screen.getByRole("button", { name: "adminDeleteYes" }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("nicht löschbarer Nutzer: Dialog zeigt den Grund, keinen Löschknopf", () => {
    const onDelete = vi.fn();
    render(
      <AdminUserDeleteControl
        user={{ ...base, deletable: false, recipeCount: 12, sentInvitationCount: 1 }}
        busy={false}
        onDelete={onDelete}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "adminDelete" }));
    expect(screen.queryByRole("button", { name: "adminDeleteYes" })).toBeNull();
    const text = document.body.textContent ?? "";
    expect(text).toContain("adminBlockedRecipes");
    expect(text).toContain("adminBlockedRecipes(12)");
    expect(text).toContain("adminBlockedInvitations");
    expect(text).not.toContain("adminBlockedMealPlans");
    expect(onDelete).not.toHaveBeenCalled();
  });
});
