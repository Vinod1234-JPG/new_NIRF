"use client";

import React from "react";
import type { Category } from "@/features/portal/model";
import { isCalculationSheet, sheetsToFill } from "@/features/portal/calculation-sheets";

/** Tells the person that a dashboard or summary sheet fills itself, and which sheets to fill instead. */
export function CalculationSheetNotice({
  category,
  categories,
  onOpen,
}: {
  category: Category;
  categories: Category[];
  onOpen: (categoryId: string) => void;
}) {
  if (!isCalculationSheet(category)) return null;
  const sheets = sheetsToFill(category, categories);
  if (sheets.length === 0) return null;
  const locked = sheets.some((s) => !s.category);

  return (
    <div
      role="note"
      className="p-4 rounded-[var(--r-md)] border border-semantic-warning-border bg-semantic-warning-bg text-sm text-text-primary space-y-3"
    >
      <p className="font-semibold">
        Do not fill this sheet. It calculates by itself. Enter your data in these sheets:
      </p>
      <ul className="flex flex-wrap gap-2">
        {sheets.map((s) => (
          <li key={s.name}>
            {s.category ? (
              <button
                type="button"
                onClick={() => onOpen(s.category!.id)}
                className="px-3 py-1.5 rounded-[var(--r-sm)] border border-border-strong bg-panel text-xs font-bold text-accent-text hover:underline"
              >
                {s.name} →
              </button>
            ) : (
              <span className="inline-block px-3 py-1.5 rounded-[var(--r-sm)] border border-border bg-panel-2 text-xs font-semibold text-text-muted">
                {s.name} (not unlocked for you)
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="text-xs text-text-muted">
        The totals update when data is saved or approved. Boxes for official NIRF scores are filled only
        after they are verified centrally.
        {locked && " Other people in your department fill the sheets you cannot open."}
      </p>
    </div>
  );
}
