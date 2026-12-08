"use client";

import React, { useMemo, useRef, useState } from "react";
import { usePlatform } from "@/context/platform-context";
import { buildTemplateGroups } from "@/features/portal/template-groups";
import { NirfModal } from "@/components/ui/nirf-ui";
import { PortalIcon } from "@/components/landing/portal-theme";
import { buildZip } from "@/lib/zip-store";

function saveBlobAs(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function fileNameFrom(res: Response, fallback: string) {
  const m = (res.headers.get("Content-Disposition") || "").match(/filename="([^"]+)"/);
  return m ? m[1] : fallback;
}

/**
 * Dean / Super Admin: one Excel per chosen template with every department's rows in the same
 * sheets (college-wide consolidated data). Several templates download as one ZIP.
 */
export function ConsolidatedExportButton() {
  const { allModules, allCategories, activeCycleId, cycles, departments } = usePlatform();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** Per template: departments left out (none = every department). */
  const [excluded, setExcluded] = useState<Record<string, Set<string>>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const cancelRef = useRef(false);

  const groups = useMemo(() => buildTemplateGroups(allModules, allCategories), [allModules, allCategories]);
  /** Departments of a template in department order, each with the upload(s) it came from. */
  const groupDepartments = (g: (typeof groups)[number]) =>
    departments
      .filter((d) => g.departmentIds.includes(d.id))
      .map((d) => ({
        ...d,
        uploads: allModules
          .filter((m) => g.moduleCodes.includes(m.code) && (m.departmentIds || []).includes(d.id))
          .map((m) => m.code),
      }));
  const includedIds = (g: (typeof groups)[number]) =>
    groupDepartments(g)
      .map((d) => d.id)
      .filter((id) => !excluded[g.key]?.has(id));
  const toggleDept = (g: (typeof groups)[number], id: string) =>
    setExcluded((prev) => {
      const next = new Set(prev[g.key] || []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { ...prev, [g.key]: next };
    });
  const toggleExpanded = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const cycleName = cycles.find((c) => c.id === activeCycleId)?.name || "All_Cycles";

  if (groups.length === 0) return null;

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const close = () => {
    if (busy) cancelRef.current = true;
    setOpen(false);
  };

  const run = async () => {
    const chosen = groups.filter((g) => selected.has(g.key));
    if (chosen.length === 0) return;
    const empty = chosen.find((g) => includedIds(g).length === 0);
    if (empty) {
      setMessage({ tone: "error", text: `${empty.code}: tick at least one department.` });
      return;
    }
    setBusy(true);
    setMessage(null);
    cancelRef.current = false;
    setProgress({ done: 0, total: chosen.length });
    const files: Array<{ name: string; data: Uint8Array; blob: Blob }> = [];
    const failures: string[] = [];
    let done = 0;
    let next = 0;
    const worker = async () => {
      while (next < chosen.length && !cancelRef.current) {
        const idx = next++;
        const g = chosen[idx];
        const excelNo = groups.indexOf(g) + 1;
        try {
          const body = new FormData();
          body.set("operation", "export-consolidated");
          body.set("module", g.baseModuleCode);
          if (activeCycleId) body.set("cycle", activeCycleId);
          if (excluded[g.key]?.size) body.set("departments", includedIds(g).join(","));
          const res = await fetch("/api/portal/workbook", { method: "POST", body });
          if (!res.ok) {
            const j = await res.json().catch(() => ({}));
            throw new Error(j.error || `HTTP ${res.status}`);
          }
          const blob = await res.blob();
          files.push({
            name: `Excel_${String(excelNo).padStart(2, "0")}_${fileNameFrom(res, `College_Consolidated_${g.code}.xlsx`)}`,
            data: new Uint8Array(await blob.arrayBuffer()),
            blob,
          });
        } catch (err) {
          failures.push(`${g.code} — ${g.label}: ${err instanceof Error ? err.message : "Export failed."}`);
        }
        done++;
        setProgress({ done, total: chosen.length });
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(3, chosen.length) }, () => worker()));
      if (cancelRef.current) {
        setMessage({ tone: "error", text: "Export cancelled. Nothing was saved." });
        return;
      }
      if (files.length === 0) {
        setMessage({ tone: "error", text: failures[0] || "Export failed." });
        return;
      }
      if (files.length === 1 && failures.length === 0) {
        saveBlobAs(files[0].blob, files[0].name.replace(/^Excel_\d+_/, ""));
      } else {
        files.sort((a, b) => a.name.localeCompare(b.name));
        const entries = files.map((f) => ({ name: f.name, data: f.data }));
        if (failures.length) {
          entries.push({
            name: "_files_not_generated.txt",
            data: new TextEncoder().encode(failures.join("\r\n") + "\r\n"),
          });
        }
        const zip = buildZip(entries);
        saveBlobAs(
          new Blob([zip as BlobPart], { type: "application/zip" }),
          `College_Consolidated_NIRF_Excel_${cycleName.replace(/[^A-Za-z0-9_-]+/g, "_")}.zip`
        );
      }
      setMessage(
        failures.length
          ? { tone: "error", text: `Saved ${files.length} of ${chosen.length}. Not generated: ${failures.join("; ")}` }
          : { tone: "success", text: `Saved ${files.length} consolidated Excel file${files.length === 1 ? "" : "s"}.` }
      );
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const allSelected = selected.size === groups.length;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setMessage(null);
          setOpen(true);
        }}
        className="nirf-btn nirf-btn-secondary text-xs"
      >
        <PortalIcon name="dl" />
        <span>Consolidated Data Export</span>
      </button>

      <NirfModal
        open={open}
        onClose={close}
        title="College Consolidated Data Export"
        subtitle="One Excel per template with every department's data in the same sheets"
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-3 text-xs">
          <p className="text-text-muted">
            Choose the Excel templates. Each file keeps the original template sheets; rows from all
            departments are listed one after another, department by department, with Sl. No. running
            across the college. Archived (deleted) records are left out.
          </p>
          <label className="flex items-center gap-2 font-bold text-text-primary">
            <input
              type="checkbox"
              checked={allSelected}
              disabled={busy}
              onChange={() => setSelected(allSelected ? new Set() : new Set(groups.map((g) => g.key)))}
            />
            Select all ({groups.length} templates)
          </label>
          <div className="max-h-[45vh] overflow-y-auto space-y-2 pr-1" role="group" aria-label="Excel templates">
            {groups.map((g, i) => {
              const gDepts = groupDepartments(g);
              const nIncluded = includedIds(g).length;
              const isOpen = expanded.has(g.key);
              return (
                <div key={g.key} className="p-2.5 rounded-[var(--r-sm)] border border-border bg-panel-2">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={selected.has(g.key)}
                      disabled={busy}
                      onChange={() => toggle(g.key)}
                      aria-label={`Excel ${i + 1}: ${g.code} ${g.label}`}
                    />
                    <span>
                      <strong className="text-text-primary">
                        Excel {i + 1} · {g.code}
                      </strong>{" "}
                      — {g.label}
                    </span>
                  </label>
                  <button
                    type="button"
                    className="ml-6 mt-1 text-text-muted underline decoration-dotted hover:text-text-primary"
                    aria-expanded={isOpen}
                    onClick={() => toggleExpanded(g.key)}
                  >
                    {nIncluded === gDepts.length
                      ? `${gDepts.length} department${gDepts.length === 1 ? "" : "s"}`
                      : `${nIncluded} of ${gDepts.length} departments`}{" "}
                    · {g.moduleCodes.length} upload{g.moduleCodes.length === 1 ? "" : "s"} {isOpen ? "▲" : "▼"}
                  </button>
                  {isOpen && (
                    <div className="ml-6 mt-2 space-y-1" role="group" aria-label={`Departments in ${g.code}`}>
                      <div className="flex gap-3 pb-1">
                        <button
                          type="button"
                          className="font-semibold text-text-primary underline"
                          disabled={busy}
                          onClick={() => setExcluded((prev) => ({ ...prev, [g.key]: new Set() }))}
                        >
                          All
                        </button>
                        <button
                          type="button"
                          className="font-semibold text-text-primary underline"
                          disabled={busy}
                          onClick={() =>
                            setExcluded((prev) => ({ ...prev, [g.key]: new Set(gDepts.map((d) => d.id)) }))
                          }
                        >
                          None
                        </button>
                      </div>
                      {gDepts.map((d) => (
                        <label key={d.id} className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!excluded[g.key]?.has(d.id)}
                            disabled={busy}
                            onChange={() => toggleDept(g, d.id)}
                          />
                          <span className="text-text-primary">
                            {d.code} — {d.name}
                          </span>
                          <span className="text-text-muted">({d.uploads.join(", ")})</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {progress && (
            <p className="font-semibold text-text-primary" role="status">
              Preparing {Math.min(progress.done + 1, progress.total)} of {progress.total}…
            </p>
          )}
          {message && (
            <div
              role={message.tone === "error" ? "alert" : "status"}
              className={`p-2.5 rounded-[var(--r-sm)] border font-semibold ${
                message.tone === "error"
                  ? "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
                  : "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
              }`}
            >
              {message.text}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="nirf-btn nirf-btn-secondary text-xs" onClick={close}>
              {busy ? "Cancel" : "Close"}
            </button>
            <button
              type="button"
              className="nirf-btn nirf-btn-primary text-xs"
              disabled={busy || selected.size === 0}
              onClick={() => void run()}
            >
              {busy ? "Exporting…" : `Export ${selected.size || ""} selected`.replace("  ", " ")}
            </button>
          </div>
        </div>
      </NirfModal>
    </>
  );
}
