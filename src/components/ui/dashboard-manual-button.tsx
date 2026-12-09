"use client";

import React, { useMemo, useState } from "react";
import { BookOpen } from "lucide-react";
import { NirfModal } from "@/components/ui/nirf-ui";
import {
  DASHBOARD_MANUALS,
  type DashboardManualKey,
} from "@/features/manual/dashboard-manuals";

interface DashboardManualButtonProps {
  manualKey: DashboardManualKey;
  label?: string;
}

/**
 * Renders a compact header trigger that opens ONLY this specific dashboard's
 * section-by-section & button-by-button user manual inside an accessible modal.
 */
export function DashboardManualButton({
  manualKey,
  label = "User Manual",
}: DashboardManualButtonProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const manual = DASHBOARD_MANUALS[manualKey];

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return manual.sections;
    return manual.sections
      .map((sec) => {
        const titleHit =
          sec.title.toLowerCase().includes(q) ||
          (sec.summary || "").toLowerCase().includes(q);
        const matchingItems = titleHit
          ? sec.items
          : sec.items.filter(
              (item) =>
                item.label.toLowerCase().includes(q) ||
                item.description.toLowerCase().includes(q)
            );
        return { ...sec, items: matchingItems };
      })
      .filter((sec) => sec.items.length > 0);
  }, [manual.sections, query]);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setQuery("");
          setOpen(true);
        }}
        className="nirf-btn nirf-btn-secondary text-xs shrink-0"
      >
        <BookOpen className="h-4 w-4 text-accent-text" aria-hidden="true" />
        <span>{label}</span>
      </button>

      <NirfModal
        open={open}
        onClose={() => setOpen(false)}
        title={manual.title}
        subtitle={`For: ${manual.audience}`}
        maxWidthClass="max-w-3xl"
      >
        <div className="space-y-4 text-xs">
          <div className="rounded-[var(--r-sm)] border border-border-strong bg-panel-2 p-3.5 text-text-primary leading-relaxed">
            {manual.overview}
          </div>

          <div>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search sections or buttons in this manual..."
              aria-label={`Search ${manual.title}`}
              className="nirf-input min-h-[38px] text-xs"
            />
          </div>

          <div className="space-y-4 max-h-[58vh] overflow-y-auto pr-1">
            {filteredSections.length === 0 ? (
              <div className="rounded-[var(--r-sm)] border border-border bg-bg-2 p-6 text-center text-text-muted">
                No matching sections or buttons found for &ldquo;{query}&rdquo;.
              </div>
            ) : (
              filteredSections.map((section) => (
                <section
                  key={section.title}
                  className="rounded-[var(--r-md)] border border-border bg-panel-2 p-4 space-y-2.5"
                >
                  <h3 className="font-display text-sm font-semibold text-accent-text border-b border-border pb-1.5">
                    {section.title}
                  </h3>
                  {section.summary && (
                    <p className="text-text-muted leading-relaxed">{section.summary}</p>
                  )}
                  <ul className="space-y-2">
                    {section.items.map((item) => (
                      <li
                        key={`${section.title}:${item.label}`}
                        className="rounded-[var(--r-sm)] border border-border bg-panel p-2.5 space-y-1"
                      >
                        <p className="font-bold text-text-primary">{item.label}</p>
                        <p className="text-text-muted leading-relaxed">
                          {item.description}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              ))
            )}
          </div>

          <div className="flex justify-end pt-2 border-t border-border">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="nirf-btn nirf-btn-primary text-xs"
            >
              Close Manual
            </button>
          </div>
        </div>
      </NirfModal>
    </>
  );
}
