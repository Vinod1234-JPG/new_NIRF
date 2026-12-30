"use client";

import React, { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { isCalculationSheet } from "@/features/portal/calculation-sheets";
import { usePlatform } from "@/context/platform-context";
import {
  approvalStageBadgeMeta,
  describePipelineFlowForUploader,
} from "@/features/portal/pipeline";

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx";

/**
 * Upload a supporting document for one sheet. It enters the same approval chain as
 * sheet data: Faculty -> Coordinator -> HOD -> Dean -> Super Admin.
 */
export function DocumentUploadForm() {
  const {
    member,
    categories,
    cycles,
    activeCycleId,
    departments,
    activeDepartmentId,
    pipelineSettings,
    refreshWorkspace,
  } = usePlatform();
  const queryClient = useQueryClient();

  const [categoryId, setCategoryId] = useState("");
  const [cycleId, setCycleId] = useState(activeCycleId || "");
  const [departmentId, setDepartmentId] = useState(activeDepartmentId || "");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [inputKey, setInputKey] = useState(0);

  const role = member?.role;
  const isDeptRole = role === "faculty" || role === "coordinator" || role === "department_admin";
  const writableCategories = useMemo(
    () =>
      categories.filter(
        (c) => !["guidance", "analytics"].includes(c.view) && !(role === "faculty" && isCalculationSheet(c))
      ),
    [categories, role]
  );

  if (!member || role === "developer") return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setBanner(null);
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("category", categoryId);
      fd.set("cycle", cycleId || activeCycleId);
      if (note.trim()) fd.set("note", note.trim());
      if (!isDeptRole && departmentId) fd.set("department", departmentId);
      const res = await fetch("/api/portal/documents", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Upload failed.");
      setBanner({
        tone: "success",
        text: `Uploaded "${file.name}". Status: ${approvalStageBadgeMeta(json.approvalStage).label}.`,
      });
      setFile(null);
      setNote("");
      setInputKey((k) => k + 1);
      await queryClient.invalidateQueries({ queryKey: ["portal"] });
      await refreshWorkspace({ silent: true });
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : "Upload failed." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="nirf-card p-6 space-y-4" aria-labelledby="doc-upload-title">
      <div className="space-y-1">
        <h2 id="doc-upload-title" className="font-display text-lg font-semibold text-text-primary">
          Upload a supporting document
        </h2>
        <p className="text-xs text-text-muted">
          PDF, Word, Excel, PNG or JPEG, up to 10 MB. Route for your uploads:{" "}
          <strong>{describePipelineFlowForUploader(member.role, pipelineSettings)}</strong>.
        </p>
      </div>

      {banner && (
        <div
          role="status"
          className={`p-3 rounded-[var(--r-md)] border text-xs font-medium ${
            banner.tone === "success"
              ? "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
              : "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
          }`}
        >
          {banner.text}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <label className="space-y-1.5">
          <span className="font-bold text-text-secondary">Sheet this document supports</span>
          <select
            required
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="nirf-input"
          >
            <option value="">Choose a sheet…</option>
            {writableCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.module} · {c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1.5">
          <span className="font-bold text-text-secondary">Assessment cycle</span>
          <select
            required
            value={cycleId || activeCycleId}
            onChange={(e) => setCycleId(e.target.value)}
            className="nirf-input"
          >
            <option value="">Choose a cycle…</option>
            {cycles.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        {!isDeptRole && (
          <label className="space-y-1.5">
            <span className="font-bold text-text-secondary">Department (leave blank for institutional)</span>
            <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className="nirf-input">
              <option value="">Institutional</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} · {d.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="space-y-1.5">
          <span className="font-bold text-text-secondary">File</span>
          <input
            key={inputKey}
            required
            type="file"
            accept={ACCEPT}
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="nirf-input"
          />
        </label>

        <label className="space-y-1.5 md:col-span-2">
          <span className="font-bold text-text-secondary">Note (optional)</span>
          <input
            type="text"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Appointment letters for 2025-26 faculty"
            className="nirf-input"
          />
        </label>
      </div>

      <div className="flex justify-end">
        <button type="submit" disabled={busy || !file || !categoryId} className="nirf-btn nirf-btn-primary text-xs">
          <Upload className="h-4 w-4" aria-hidden="true" />
          <span>{busy ? "Uploading..." : "Upload & send for approval"}</span>
        </button>
      </div>
    </form>
  );
}
