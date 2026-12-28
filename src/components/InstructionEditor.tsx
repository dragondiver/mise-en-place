"use client";

import { useTranslations } from "next-intl";

export function InstructionEditor({
  steps,
  onChange,
}: {
  steps: string[];
  onChange: (steps: string[]) => void;
}) {
  const t = useTranslations("recipe");

  function updateStep(index: number, value: string) {
    const updated = [...steps];
    updated[index] = value;
    onChange(updated);
  }

  function addStep() {
    onChange([...steps, ""]);
  }

  function removeStep(index: number) {
    onChange(steps.filter((_, i) => i !== index));
  }

  function moveStep(index: number, direction: -1 | 1) {
    const newIndex = index + direction;
    if (newIndex < 0 || newIndex >= steps.length) return;
    const updated = [...steps];
    [updated[index], updated[newIndex]] = [updated[newIndex], updated[index]];
    onChange(updated);
  }

  return (
    <div className="space-y-2">
      {steps.map((step, i) => (
        <div key={`${i}-${step.slice(0, 20)}`} className="flex gap-2 items-start">
          <span className="text-sm text-stone-400 pt-2 w-16 flex-shrink-0">
            {t("step")} {i + 1}
          </span>
          <textarea
            value={step}
            onChange={(e) => updateStep(i, e.target.value)}
            rows={2}
            className="flex-1 border rounded px-3 py-1.5 text-sm resize-y"
          />
          <div className="flex flex-col gap-1 flex-shrink-0">
            <button
              type="button"
              onClick={() => moveStep(i, -1)}
              disabled={i === 0}
              className="text-stone-400 hover:text-stone-600 text-xs disabled:opacity-30"
              aria-label={t("moveStepUp")}
            >
              ▲
            </button>
            <button
              type="button"
              onClick={() => moveStep(i, 1)}
              disabled={i === steps.length - 1}
              className="text-stone-400 hover:text-stone-600 text-xs disabled:opacity-30"
              aria-label={t("moveStepDown")}
            >
              ▼
            </button>
            <button
              type="button"
              onClick={() => removeStep(i)}
              className="text-red-400 hover:text-red-600 text-xs"
              aria-label={t("removeStep")}
            >
              ✕
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={addStep}
        className="text-sm text-stone-500 hover:text-stone-700"
      >
        + {t("addStep")}
      </button>
    </div>
  );
}
