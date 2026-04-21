import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/de/calendar" }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock("next/link", () => ({
  default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));

import { BottomNav } from "@/components/BottomNav";

describe("BottomNav", () => {
  it("renders all five tab labels", () => {
    render(<BottomNav />);
    expect(screen.getByText("recipes")).toBeInTheDocument();
    expect(screen.getByText("calendar")).toBeInTheDocument();
    expect(screen.getByText("shopping")).toBeInTheDocument();
    expect(screen.getByText("pantry")).toBeInTheDocument();
    expect(screen.getByText("suggestions")).toBeInTheDocument();
  });

  it("applies active classes to the calendar tab when on /calendar", () => {
    render(<BottomNav />);
    const calendarLink = screen.getByText("calendar").closest("a");
    expect(calendarLink?.className).toContain("bg-amber-100");
    expect(calendarLink?.className).toContain("text-amber-800");
  });

  it("does not apply active classes to inactive tabs", () => {
    render(<BottomNav />);
    const recipesLink = screen.getByText("recipes").closest("a");
    expect(recipesLink?.className).not.toContain("bg-amber-100");
  });
});
