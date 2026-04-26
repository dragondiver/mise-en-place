"use client";

import { useState } from "react";

const DEFAULT_VISIBLE = 8;

export function TagFilter({
  tags,
  selected,
  onSelect,
}: {
  tags: string[];
  selected: string | null;
  onSelect: (tag: string | null) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const visibleTags = expanded ? tags : tags.slice(0, DEFAULT_VISIBLE);
  const hiddenCount = tags.length - DEFAULT_VISIBLE;

  return (
    <div role="group" aria-label="Filter by tag" className="flex flex-wrap gap-1">
      {visibleTags.map((tag) => (
        <button
          key={tag}
          onClick={() => onSelect(selected === tag ? null : tag)}
          className={`px-3 py-1 text-xs rounded-full transition-colors ${
            selected === tag
              ? "bg-indigo-600 text-white"
              : "bg-stone-100 text-stone-700 hover:bg-stone-200"
          }`}
        >
          {tag}
        </button>
      ))}
      {!expanded && hiddenCount > 0 && (
        <button
          onClick={() => setExpanded(true)}
          className="px-3 py-1 text-xs rounded-full bg-stone-200 text-stone-500 hover:bg-stone-300 transition-colors"
        >
          +{hiddenCount} weitere
        </button>
      )}
      {expanded && tags.length > DEFAULT_VISIBLE && (
        <button
          onClick={() => setExpanded(false)}
          className="px-3 py-1 text-xs rounded-full bg-stone-200 text-stone-500 hover:bg-stone-300 transition-colors"
        >
          weniger
        </button>
      )}
    </div>
  );
}
