"use client";

import React, { useEffect, useMemo, useState } from "react";
import { usePlatform } from "@/context/platform-context";
import { NirfModal } from "@/components/ui/nirf-ui";
import type { Category, RecordData } from "@/features/portal/model";
import { summarizeRecordForQuery, type QueryPriority } from "@/features/queries/types";
import { usePortalQueries } from "@/features/queries/use-portal-queries";

export interface RaiseQueryTarget {
  category: Category;
  record?: RecordData | null;
  defaultFieldKey?: string | null;
}

export function RaiseQueryModal({
  target,
  onClose,
  onCreated,
}: {
  target: RaiseQueryTarget | null;
  onClose: () => void;
  onCreated?: (msg: string) => void;
}) {
  const {
    member,
    members,
    assignments,
    departments,
    cycles,
    activeCycleId,
    activeDepartmentId,
  } = usePlatform();
  const { createQuery } = usePortalQueries({ enabled: false });

  const [fieldKey, setFieldKey] = useState("");
  const [coordinatorId, setCoordinatorId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [priority, setPriority] = useState<QueryPriority>("normal");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveDeptId = useMemo(() => {
    if (!target) return "";
    if (member?.role === "department_admin") return member.department_id || "";
    if (target.record?.department_id) return target.record.department_id;
    return departmentId || activeDepartmentId || "";
  }, [target, member?.role, member?.department_id, departmentId, activeDepartmentId]);

  const deptCoordinators = useMemo(() => {
    if (!target) return [];
    const assignedIds = new Set(
      assignments
        .filter((a) => a.category_id === target.category.id)
        .map((a) => a.user_id)
    );
    return members
      .filter(
        (m) =>
          m.role === "coordinator" &&
          m.is_active &&
          (!effectiveDeptId || m.department_id === effectiveDeptId)
      )
      .map((m) => ({
        ...m,
        isAssignedToSheet: assignedIds.has(m.user_id),
      }))
      .sort((a, b) => Number(b.isAssignedToSheet) - Number(a.isAssignedToSheet));
  }, [target, members, assignments, effectiveDeptId]);

  useEffect(() => {
    if (!target) return;
    setFieldKey(target.defaultFieldKey || "");
    setPriority("normal");
    setMessage("");
    setError(null);
    const initialDept =
      member?.role === "department_admin"
        ? member.department_id || ""
        : target.record?.department_id || activeDepartmentId || "";
    setDepartmentId(initialDept);

    const assignedSet = new Set(
      assignments
        .filter((a) => a.category_id === target.category.id)
        .map((a) => a.user_id)
    );
    const matchingCoords = members.filter(
      (m) =>
        m.role === "coordinator" &&
        m.is_active &&
        (!initialDept || m.department_id === initialDept)
    );
    const preferred = matchingCoords.find((c) => assignedSet.has(c.user_id));
    setCoordinatorId(preferred?.user_id || matchingCoords[0]?.user_id || "");
  }, [target, member?.role, member?.department_id, activeDepartmentId, assignments, members]);

  if (!target) return null;

  const rowSummary = target.record
    ? summarizeRecordForQuery(target.record, target.category.fields)
    : `Sheet-level query for "${target.category.name}"`;

  const matchedField = target.category.fields.find((f) => f.key === fieldKey);
  const effectiveCycle = target.record?.cycle_id || activeCycleId || cycles[0]?.id || "";
  const needsDeptPicker =
    !target.record &&
    member?.role !== "department_admin" &&
    target.category.scope === "verified-department-and-category-assignment" &&
    !effectiveDeptId;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (message.trim().length < 3) {
      setError("Describe what is wrong or needs to be changed (at least 3 characters).");
      return;
    }
    if (needsDeptPicker) {
      setError("Select the target department before raising a sheet query.");
      return;
    }

    setBusy(true);
    try {
      await createQuery({
        categoryId: target.category.id,
        cycleId: effectiveCycle || null,
        departmentId: effectiveDeptId || null,
        recordId: target.record?.id || null,
        fieldKey: fieldKey || null,
        fieldLabel: matchedField?.label || null,
        assignedCoordinatorId: coordinatorId || null,
        priority,
        message: message.trim(),
      });
      const deptCode = departments.find((d) => d.id === effectiveDeptId)?.code;
      onCreated?.(
        `Query sent to ${deptCode ? `${deptCode} ` : ""}Coordinator for "${target.category.name}". It is now visible in their Coordinator dashboard.`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to raise query.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <NirfModal
      open={Boolean(target)}
      onClose={() => !busy && onClose()}
      title={`Raise Correction Query — ${target.category.name}`}
      subtitle="Sends an actionable query directly to the Coordinator dashboard with a 1-click redirect to this exact section."
      maxWidthClass="max-w-xl"
    >
      {error && (
        <div
          role="alert"
          className="mb-4 p-3 rounded-[var(--r-sm)] bg-semantic-error-bg border border-semantic-error-border text-xs text-semantic-error font-semibold"
        >
          {error}
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 text-xs">
        <div className="p-3 rounded-[var(--r-sm)] border border-border bg-panel-2 space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono font-bold text-accent-text">
              {target.category.module} · {target.category.name}
            </span>
            {effectiveDeptId && (
              <span className="px-2 py-0.5 rounded-full bg-badge-bg text-badge-fg font-bold">
                {departments.find((d) => d.id === effectiveDeptId)?.code || "Department"}
              </span>
            )}
          </div>
          <p className="text-text-primary font-semibold break-words">
            {rowSummary || "Selected row"}
          </p>
        </div>

        {!target.record && member?.role !== "department_admin" && (
          <div>
            <label className="block font-bold text-text-primary mb-1.5">
              Target Department {target.category.scope === "verified-department-and-category-assignment" ? "*" : "(Optional)"}
            </label>
            <select
              value={departmentId}
              onChange={(e) => {
                setDepartmentId(e.target.value);
                setCoordinatorId("");
              }}
              className="nirf-input"
            >
              <option value="">Select department...</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-text-primary mb-1.5">
              Column With Mistake (Optional)
            </label>
            <select
              value={fieldKey}
              onChange={(e) => setFieldKey(e.target.value)}
              className="nirf-input"
            >
              <option value="">Entire row / General</option>
              {target.category.fields
                .filter((f) => !f.computed)
                .map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block font-bold text-text-primary mb-1.5">
              Priority
            </label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as QueryPriority)}
              className="nirf-input"
            >
              <option value="normal">Normal (Review &amp; Fix)</option>
              <option value="urgent">Urgent (Immediate Fix Required)</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block font-bold text-text-primary mb-1.5">
            Target Coordinator
          </label>
          <select
            value={coordinatorId}
            onChange={(e) => setCoordinatorId(e.target.value)}
            className="nirf-input"
          >
            <option value="">
              {deptCoordinators.length > 0
                ? "Auto-route to all coordinators assigned to this sheet"
                : "No coordinator provisioned yet (routes once assigned)"}
            </option>
            {deptCoordinators.map((c) => {
              const dCode = departments.find((d) => d.id === c.department_id)?.code;
              return (
                <option key={c.user_id} value={c.user_id}>
                  {c.full_name}
                  {dCode ? ` (${dCode})` : ""}
                  {c.isAssignedToSheet ? " ✓ Assigned to this sheet" : ""}
                </option>
              );
            })}
          </select>
        </div>

        <div>
          <label className="block font-bold text-text-primary mb-1.5">
            What is wrong / What should be changed? *
          </label>
          <textarea
            rows={3}
            required
            minLength={3}
            maxLength={1500}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="e.g., Fix typo in Research Programme ('compter scienece' -> 'Computer Science and Engineering')"
            className="nirf-input w-full py-2"
          />
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-border">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="nirf-btn nirf-btn-ghost text-xs"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || message.trim().length < 3}
            className="nirf-btn nirf-btn-primary text-xs"
          >
            {busy ? "Sending Query..." : "Send Query to Coordinator"}
          </button>
        </div>
      </form>
    </NirfModal>
  );
}
