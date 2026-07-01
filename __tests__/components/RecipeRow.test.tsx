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
vi.mock("next/image", () => ({
  // Stubs the real next/image component for jsdom — using <Image> here would be circular.
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));

import { RecipeRow } from "@/components/RecipeRow";

const baseRecipe = {
  id: "r1",
  title: "Spaghetti Bolognese",
  description: "Classic Italian",
  imageUrl: null,
  prepTime: 20,
  cookTime: 25,
  tags: [{ tag: { name: "Pasta" } }],
  favorites: [],
  caloriesPerServing: null,
  proteinPerServing: null,
};

describe("RecipeRow", () => {
  it("renders the recipe title", () => {
    render(<RecipeRow recipe={baseRecipe} onToggleFavorite={vi.fn()} />);
    expect(screen.getByText("Spaghetti Bolognese")).toBeInTheDocument();
  });

  it("renders total time (prepTime + cookTime)", () => {
    render(<RecipeRow recipe={baseRecipe} onToggleFavorite={vi.fn()} />);
    expect(screen.getByText(/45/)).toBeInTheDocument();
  });

  it("renders the first tag", () => {
    render(<RecipeRow recipe={baseRecipe} onToggleFavorite={vi.fn()} />);
    expect(screen.getByText("Pasta")).toBeInTheDocument();
  });

  it("shows gradient placeholder when imageUrl is null", () => {
    const { container } = render(
      <RecipeRow recipe={baseRecipe} onToggleFavorite={vi.fn()} />
    );
    const placeholder = container.querySelector(".from-amber-100");
    expect(placeholder).toBeTruthy();
  });

  it("shows image when imageUrl is set", () => {
    const recipe = { ...baseRecipe, imageUrl: "/photo.jpg" };
    render(<RecipeRow recipe={recipe} onToggleFavorite={vi.fn()} />);
    expect(screen.getByAltText("Spaghetti Bolognese")).toBeInTheDocument();
  });

  it("calls onToggleFavorite with correct args when star is clicked", () => {
    const onToggle = vi.fn();
    render(
      <RecipeRow
        recipe={{ ...baseRecipe, favorites: [{ userId: "u1" }] }}
        onToggleFavorite={onToggle}
      />
    );
    const star = screen.getByRole("button");
    fireEvent.click(star);
    expect(onToggle).toHaveBeenCalledWith("r1", true);
  });
});
