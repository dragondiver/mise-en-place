export type IngredientItem = {
  ingredientId: string;
  name: string;
  amount: number;
  unit: string;
  category: string;
};

export function aggregateIngredients(items: IngredientItem[]): IngredientItem[] {
  const map = new Map<string, IngredientItem>();
  for (const item of items) {
    const key = `${item.ingredientId}-${item.unit}`;
    const existing = map.get(key);
    if (existing) {
      existing.amount += item.amount;
    } else {
      map.set(key, { ...item });
    }
  }
  return [...map.values()];
}

export function subtractPantry(
  items: IngredientItem[],
  pantry: { ingredientId: string }[]
): IngredientItem[] {
  const pantryIds = new Set(pantry.map((p) => p.ingredientId));
  return items.filter((item) => !pantryIds.has(item.ingredientId));
}
