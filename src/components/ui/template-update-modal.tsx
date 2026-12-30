"use client";

import React, { useEffect, useState } from "react";
import { NirfModal } from "./nirf-ui";
import { PortalIcon } from "@/components/landing/portal-theme";
import { usePlatform } from "@/context/platform-context";
import { approvalStageBadgeMeta, isPendingStage } from "@/features/portal/pipeline";
import {
  parseUploadJsonResponse,
  postFormDataWithRetry,
  snapshotExcelFileAsBlob,
} from "@/lib/excel/upload-helper";

export interface TemplateUpdateTarget {
  code: string;
  name: string;
  filename: string;
  weight?: number;
  departmentIds?: string[];
}

interface TemplateUpdateModalProps {
  target: TemplateUpdateTarget | null;
  onClose: () => void;
  onUpdated: (message: string) => void;
  cycleId?: string;
}

/**
 * Shared modal allowing Super Admin, Dean, or an authorized Department HOD
 * to replace an existing Excel module's template workbook in place,
 * preserving module order, department scope, and compatible coordinator assignments.
 */
export function TemplateUpdateModal({
  target,
  onClose,
  onUpdated,
  cycleId = "",
}: TemplateUpdateModalProps) {
  const { cycles, activeCycleId } = usePlatform();
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [importRows, setImportRows] = useState(true);
  const [syncReplaceRows, setSyncReplaceRows] = useState(true);
  const [selectedCycleId, setSelectedCycleId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitLockRef = React.useRef(false);

  useEffect(() => {
    if (target) {
      setSelectedCycleId(cycleId || activeCycleId || cycles[0]?.id || "");
    }
  }, [target, cycleId, activeCycleId, cycles]);

  const handleClose = () => {
    if (busy || submitLockRef.current) return;
    setFile(null);
    setName("");
    setImportRows(true);
    setSyncReplaceRows(true);
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || busy) return;
    if (!target || !file) {
      setError("Choose the updated .xlsx template file first.");
      return;
    }
    submitLockRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const targetCycle = selectedCycleId || cycleId || activeCycleId || "";
      if (importRows && !targetCycle) {
        throw new Error("Select a Target Assessment Cycle before syncing worksheet rows.");
      }
      const buffered = await snapshotExcelFileAsBlob(file);
      const buildForm = () => {
        const form = new FormData();
        form.set("file", buffered.blob, buffered.name);
        form.set("code", target.code);
        form.set("updateTargetCode", target.code);
        form.set("replaceExisting", "true");
        form.set("name", name.trim() || target.name);
        form.set("weight", String(target.weight || 0));
        form.set("importRows", String(importRows));
        form.set("syncReplaceRows", String(importRows && syncReplaceRows));
        if (targetCycle) form.set("cycleId", targetCycle);
        if (target.departmentIds && target.departmentIds.length > 0) {
          form.set("departmentIds", JSON.stringify(target.departmentIds));
        }
        return form;
      };

      const res = await postFormDataWithRetry("/api/portal/modules", buildForm, {
        timeoutMs: 60000,
        maxRetries: 1,
      });
      const parsedRes = await parseUploadJsonResponse(res, "Template update failed");
      if (!parsedRes.ok) {
        throw new Error(parsedRes.errorMessage || `Template update failed (HTTP ${res.status})`);
      }
      const json = parsedRes.data;

      const sheetCount = Array.isArray(json.categories) ? json.categories.length : 0;
      const skipped = Number(json.skippedDuplicates || 0);
      const cleaned = Number(json.cleanedDuplicates || 0);
      const replaced = Number(json.replacedCount || 0);
      const rowNotes = [
        replaced > 0 ? `${replaced} previous row(s) replaced` : "",
        json.importedCount ? `${json.importedCount} row(s) synced from Excel` : "",
        skipped > 0 ? `${skipped} duplicate row(s) skipped` : "",
        cleaned > 0 ? `${cleaned} pre-existing duplicate(s) removed` : "",
      ].filter(Boolean);
      const msg = json.importWarning
        ? `Updated template for ${target.code} (${sheetCount} sheets). ${json.importWarning}`
        : `Updated template for ${target.code} (${sheetCount} worksheets${
            rowNotes.length > 0 ? `, ${rowNotes.join(", ")}` : ""
          }). ${
            json.importedCount && isPendingStage(json.approvalStage)
              ? `Rows are waiting: ${approvalStageBadgeMeta(json.approvalStage).label}.`
              : "Now synced across all authorized dashboards."
          }`;
      setFile(null);
      setName("");
      setImportRows(true);
      setSyncReplaceRows(true);
      onUpdated(msg);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update Excel template.");
    } finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  };

  return (
    <NirfModal
      open={Boolean(target)}
      onClose={handleClose}
      title={`Update Template · ${target?.code || ""}`}
      subtitle={`Replaces ${target?.filename || "module template"} in place without losing order or allocations`}
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {error && (
          <div
            role="alert"
            className="p-3 rounded-[var(--r-sm)] border border-semantic-error-border bg-semantic-error-bg text-semantic-error font-semibold"
          >
            {error}
          </div>
        )}

        <div className="p-3 rounded-[var(--r-sm)] border border-border bg-bg-2 space-y-1">
          <p className="font-bold text-text-primary">
            Target Module: <span className="font-mono text-accent-text">{target?.code}</span> —{" "}
            {target?.name}
          </p>
          <p className="text-text-muted">
            Current file: <span className="font-mono">{target?.filename}</span>. Updated columns and Excel formulas apply automatically across dashboards; Coordinators continue to export blank templates of their assigned sheets only.
          </p>
        </div>

        <label className="block space-y-1.5">
          <span className="font-bold text-text-muted">Updated Workbook File (.xlsx / .xls)</span>
          <input
            type="file"
            accept=".xlsx,.xls,.xlsm"
            onChange={(e) => {
              setError(null);
              setFile(e.target.files?.[0] || null);
            }}
            className="block w-full text-xs text-text-primary file:mr-3 file:py-2 file:px-3 file:rounded-[var(--r-sm)] file:border file:border-border file:bg-panel-2 file:text-text-primary file:font-semibold hover:file:border-border-strong"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="font-bold text-text-muted">Display Name (optional)</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={target?.name || "Keep existing display name"}
            className="nirf-input"
          />
        </label>

        <label className="flex items-center gap-2 cursor-pointer text-text-primary font-semibold">
          <input
            type="checkbox"
            checked={importRows}
            onChange={(e) => setImportRows(e.target.checked)}
            className="accent-accent"
          />
          <span>Sync worksheet data rows from this updated workbook across all dashboards</span>
        </label>

        {importRows && (
          <div className="space-y-3 pl-5">
            <label className="flex items-center gap-2 cursor-pointer text-text-muted font-medium">
              <input
                type="checkbox"
                checked={syncReplaceRows}
                onChange={(e) => setSyncReplaceRows(e.target.checked)}
                className="accent-accent"
              />
              <span>Replace previous portal rows so dashboards show exact Excel data as-it-is</span>
            </label>
            <div>
              <label className="block font-bold mb-1 text-text-primary">
                Target Assessment Cycle
              </label>
              <select
                value={selectedCycleId}
                onChange={(e) => setSelectedCycleId(e.target.value)}
                className="nirf-input min-h-[38px]"
              >
                <option value="">Select assessment cycle</option>
                {cycles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <button
            type="button"
            disabled={busy}
            onClick={handleClose}
            className="nirf-btn nirf-btn-ghost text-xs"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !file}
            className="nirf-btn nirf-btn-primary text-xs"
          >
            <PortalIcon name="xl" />
            <span>{busy ? "Updating Template..." : "Save Updated Template"}</span>
          </button>
        </div>
      </form>
    </NirfModal>
  );
}
