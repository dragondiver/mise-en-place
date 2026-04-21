import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/de" }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

import { NavBar } from "@/components/NavBar";

describe("NavBar", () => {
  it("renders all five nav items", () => {
    render(<NavBar />);
    expect(screen.getByText("recipes")).toBeInTheDocument();
    expect(screen.getByText("calendar")).toBeInTheDocument();
    expect(screen.getByText("shopping")).toBeInTheDocument();
    expect(screen.getByText("pantry")).toBeInTheDocument();
    expect(screen.getByText("suggestions")).toBeInTheDocument();
  });

  it("renders the brand mark with letter M", () => {
    render(<NavBar />);
    expect(screen.getByText("M")).toBeInTheDocument();
  });

  it("renders the add recipe button", () => {
    render(<NavBar />);
    expect(screen.getByText("+ Rezept")).toBeInTheDocument();
  });
});
