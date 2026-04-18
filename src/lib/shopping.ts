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

type PantryEntry = { ingredientId: string; amount?: number | null; unit?: string | null };

export function subtractPantry(
  items: IngredientItem[],
  pantry: PantryEntry[]
): IngredientItem[] {
  const pantryMap = new Map<string, PantryEntry>(
    pantry.map((p) => [p.ingredientId, p])
  );

  return items
    .map((item) => {
      const pantryEntry = pantryMap.get(item.ingredientId);
      if (!pantryEntry) return item; // Not in pantry — keep as-is

      // If pantry has no amount recorded, assume sufficient — remove entirely
      if (pantryEntry.amount == null || pantryEntry.unit !== item.unit) {
        return null; // Different units or no amount — conservative: remove entirely
      }

      // Same unit — subtract
      const remaining = item.amount - Number(pantryEntry.amount);
      if (remaining <= 0) return null; // Pantry covers it entirely

      return { ...item, amount: remaining };
    })
    .filter((item): item is IngredientItem => item !== null);
}
