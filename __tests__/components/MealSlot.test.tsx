import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock("next/link", () => ({
  default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));

import { MealSlot } from "@/components/MealSlot";

function meal(servings: number) {
  return {
    id: "m1",
    mealType: "dinner" as const,
    servings,
    recipe: { id: "r1", title: "Pfannkuchen", imageUrl: null },
  };
}

function renderSlot(servings: number) {
  const onServingsChange = vi.fn();
  render(
    <MealSlot mealType="dinner" meal={meal(servings)} onAdd={vi.fn()} onRemove={vi.fn()} onServingsChange={onServingsChange} />
  );
  return onServingsChange;
}

describe("MealSlot servings (#150)", () => {
  it("shows the planned servings", () => {
    renderSlot(4);
    expect(screen.getByLabelText("4 servings")).toHaveTextContent("4");
  });

  it("asks for one serving more or less", () => {
    const onServingsChange = renderSlot(4);
    fireEvent.click(screen.getByRole("button", { name: "moreServings" }));
    fireEvent.click(screen.getByRole("button", { name: "fewerServings" }));
    expect(onServingsChange.mock.calls).toEqual([["m1", 5], ["m1", 3]]);
  });

  it("stops at 1", () => {
    renderSlot(1);
    expect(screen.getByRole("button", { name: "fewerServings" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "moreServings" })).toBeEnabled();
  });

  it("stops at 20", () => {
    renderSlot(20);
    expect(screen.getByRole("button", { name: "moreServings" })).toBeDisabled();
  });

  it("jumps from above the limit straight to 20 on minus and keeps plus disabled", () => {
    const onServingsChange = renderSlot(24);
    expect(screen.getByRole("button", { name: "moreServings" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "fewerServings" }));
    expect(onServingsChange.mock.calls).toEqual([["m1", 20]]);
  });

  it("shows no stepper on an empty slot", () => {
    render(<MealSlot mealType="dinner" onAdd={vi.fn()} onRemove={vi.fn()} onServingsChange={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "moreServings" })).toBeNull();
  });
});
