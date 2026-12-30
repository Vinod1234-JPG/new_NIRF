"use client";

import React, { useCallback, useEffect, useState } from "react";
import { NirfModal } from "@/components/ui/nirf-ui";
import { formatDateTime } from "@/lib/format-date";

interface RemovedModule {
  auditId: number;
  code: string;
  name: string;
  worksheets: number;
  records: number;
  removedAt: string;
  blockedReason: string | null;
}

async function postModules(payload: Record<string, unknown>) {
  const res = await fetch("/api/portal/modules", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || "The request failed. Try again.");
  return json;
}

/** Lists Excel modules that were removed (archived) and brings one back with its records. */
export function RemovedModulesModal({
  open,
  onClose,
  onRestored,
}: {
  open: boolean;
  onClose: () => void;
  onRestored: (message: string) => void;
}) {
  const [items, setItems] = useState<RemovedModule[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);

  const load = useCallback(async () => {
    setItems(null);
    setError(null);
    try {
      setItems((await postModules({ action: "list-removed" })).removed || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Removed modules could not be loaded.");
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const restore = async (item: RemovedModule) => {
    setRestoring(item.code);
    setError(null);
    try {
      const json = await postModules({ action: "restore", auditId: item.auditId, moduleCode: item.code });
      onRestored(
        `Restored module ${item.code} with ${Number(json.restoredRecords ?? 0).toLocaleString()} record(s). Approval stages are unchanged.`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The module could not be restored.");
    } finally {
      setRestoring(null);
    }
  };

  return (
    <NirfModal
      open={open}
      title="Removed Modules"
      subtitle="Bring back an Excel module with its worksheets, records and documents"
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-3 text-xs" aria-busy={items === null && !error}>
        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-semantic-error font-semibold">
            <span>{error}</span>
            {items === null && (
              <button type="button" onClick={() => void load()} className="nirf-btn nirf-btn-ghost text-xs">
                Try again
              </button>
            )}
          </div>
        )}
        {items === null && !error && <p className="text-text-muted py-6 text-center">Loading removed modules...</p>}
        {items?.length === 0 && (
          <p className="text-text-muted py-6 text-center">No removed modules to restore.</p>
        )}
        {items && items.length > 0 && (
          <ul className="max-h-96 overflow-y-auto divide-y divide-border rounded-[var(--r-sm)] border border-border">
            {items.map((m) => (
              <li key={`${m.auditId}-${m.code}`} className="flex items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <p className="font-bold text-text-primary break-words">
                    {m.code} — {m.name}
                  </p>
                  <p className="text-text-muted">
                    {m.records.toLocaleString()} record(s) · {m.worksheets} worksheet(s) · removed{" "}
                    {formatDateTime(m.removedAt)}
                  </p>
                  {m.blockedReason && <p className="mt-1 text-text-primary">{m.blockedReason}</p>}
                </div>
                <button
                  type="button"
                  disabled={Boolean(m.blockedReason) || restoring !== null}
                  onClick={() => void restore(m)}
                  aria-label={`Restore module ${m.code}`}
                  className="nirf-btn nirf-btn-primary text-xs shrink-0"
                >
                  {restoring === m.code ? "Restoring..." : "Restore"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </NirfModal>
  );
}
