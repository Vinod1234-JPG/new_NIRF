"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { usePlatform } from "@/context/platform-context";
import { PortalIcon } from "@/components/landing/portal-theme";
import type { Category, Membership } from "@/features/portal/model";
import {
  buildRecordCountByCategoryMap,
  getCategoryUpdateStatus,
  getCoordinatorUpdateStatus,
  isWritableWorksheetCategory,
  updateStatusText,
} from "@/features/portal/update-status";
import {
  UpdateStatusBadge,
  UpdateStatusLegend,
  updatePillClass,
} from "@/components/ui/update-status-badge";

/**
 * HOD view of the department's Coordinators (owner decision 2026-12-30):
 * list every Coordinator, then click one to see their Excel modules with a completion chart,
 * each sheet's Updated / Not Updated status, and the Faculty that Coordinator created with
 * the sheets each Faculty was given.
 */
export function HodCoordinatorsPanel() {
  const { member, members, assignments, categories, modules, overview, cycles, activeCycleId } =
    usePlatform();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const deptId = member?.department_id || null;
  const activeCycleName = cycles.find((c) => c.id === activeCycleId)?.name;

  const coordinators = useMemo(
    () => members.filter((m) => m.role === "coordinator" && m.department_id === deptId),
    [members, deptId]
  );
  const faculty = useMemo(
    () => members.filter((m) => m.role === "faculty" && m.department_id === deptId),
    [members, deptId]
  );

  const countsByCategory = useMemo(
    () => buildRecordCountByCategoryMap(overview, deptId),
    [overview, deptId]
  );
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const moduleName = useMemo(() => new Map(modules.map((m) => [m.code, m.name])), [modules]);

  /** Writable sheets assigned to a user (guide / analytics sheets are not counted). */
  const sheetsOf = (userId: string): Category[] =>
    Array.from(new Set(assignments.filter((a) => a.user_id === userId).map((a) => a.category_id)))
      .map((id) => categoryMap.get(id))
      .filter((c): c is Category => Boolean(c) && isWritableWorksheetCategory(c!));

  /** Faculty created by this Coordinator. Before the created_by migration, falls back to sheet overlap. */
  const hasCreatedBy = faculty.some((f) => f.created_by);
  const facultyOf = (coordId: string): { list: Membership[]; matchedBySheets: boolean } => {
    if (hasCreatedBy) return { list: faculty.filter((f) => f.created_by === coordId), matchedBySheets: false };
    const coordSet = new Set(sheetsOf(coordId).map((c) => c.id));
    return {
      list: faculty.filter((f) => {
        const s = sheetsOf(f.user_id);
        return s.length > 0 && s.every((c) => coordSet.has(c.id));
      }),
      matchedBySheets: true,
    };
  };

  const modulesFor = (sheets: Category[]) => {
    const byModule = new Map<string, Category[]>();
    for (const c of sheets) byModule.set(c.module, [...(byModule.get(c.module) || []), c]);
    return Array.from(byModule.entries()).map(([code, cats]) => {
      const done = cats.filter((c) => getCategoryUpdateStatus(c, countsByCategory).isUpdated).length;
      return { code, name: moduleName.get(code) || code, cats, done, total: cats.length };
    });
  };

  const selected = coordinators.find((c) => c.user_id === selectedId) || null;

  return (
    <div className="nirf-card p-6 space-y-4">
      <div className="space-y-1.5">
        <h2 className="font-display text-lg font-semibold text-text-primary">
          Department Coordinators ({coordinators.length})
        </h2>
        <p className="text-xs text-text-muted">
          Every Coordinator in your department, the Excel modules you assigned to them, and how much is done.
          Click a Coordinator to see their modules, sheets and the Faculty they created.
        </p>
        <UpdateStatusLegend cycleName={activeCycleName} />
      </div>

      {coordinators.length === 0 ? (
        <div className="p-8 rounded-[var(--r-md)] border border-border bg-bg-2 text-center text-xs text-text-muted">
          No Coordinator accounts in your department yet.
        </div>
      ) : (
        <div className="table-scroll rounded-[var(--r-md)] border border-border">
          <table className="nirf-table">
            <thead>
              <tr>
                <th>Coordinator</th>
                <th>Assigned Excel Modules</th>
                <th>Sheets Done</th>
                <th>Faculty Created</th>
                <th>Account</th>
                <th className="text-right">Report</th>
              </tr>
            </thead>
            <tbody>
              {coordinators.map((co) => {
                const sheets = sheetsOf(co.user_id);
                const mods = modulesFor(sheets);
                const status = getCoordinatorUpdateStatus(
                  sheets.map((c) => c.id),
                  categoryMap,
                  countsByCategory
                );
                const isSel = selectedId === co.user_id;
                return (
                  <tr key={co.user_id} className={isSel ? "bg-row-selected" : undefined}>
                    <td className="font-bold text-text-primary">{co.full_name}</td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {mods.length === 0 ? (
                          <span className="text-xs text-semantic-error font-semibold">No modules assigned</span>
                        ) : (
                          mods.map((m) => (
                            <span
                              key={m.code}
                              className={`px-2 py-0.5 rounded border text-xs font-semibold ${updatePillClass(
                                m.done === m.total ? "updated" : "not_updated"
                              )}`}
                              title={m.name}
                            >
                              {m.code} ({m.done}/{m.total})
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                    <td>
                      <UpdateStatusBadge status={status} showCounts noun="sheets" unassignedLabel="No sheets" />
                    </td>
                    <td className="tabular-nums font-semibold">{facultyOf(co.user_id).list.length}</td>
                    <td>
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                          co.is_active
                            ? "bg-semantic-success-bg border-semantic-success-border text-semantic-success"
                            : "bg-semantic-error-bg border-semantic-error-border text-semantic-error"
                        }`}
                      >
                        {co.is_active ? "Active" : "Disabled"}
                      </span>
                    </td>
                    <td className="text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedId(isSel ? null : co.user_id)}
                        className="text-accent-text font-bold hover:underline inline-flex items-center gap-1"
                        aria-expanded={isSel}
                      >
                        <PortalIcon name="chart" />
                        <span>{isSel ? "Hide report" : "View report"}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <CoordinatorReport
          coordinator={selected}
          modules={modulesFor(sheetsOf(selected.user_id))}
          facultyInfo={facultyOf(selected.user_id)}
          sheetsOf={sheetsOf}
          countsByCategory={countsByCategory}
          moduleName={moduleName}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}

type ModuleRow = { code: string; name: string; cats: Category[]; done: number; total: number };

function CoordinatorReport({
  coordinator,
  modules,
  facultyInfo,
  sheetsOf,
  countsByCategory,
  moduleName,
  onClose,
}: {
  coordinator: Membership;
  modules: ModuleRow[];
  facultyInfo: { list: Membership[]; matchedBySheets: boolean };
  sheetsOf: (userId: string) => Category[];
  countsByCategory: Map<string, number>;
  moduleName: Map<string, string>;
  onClose: () => void;
}) {
  const totalSheets = modules.reduce((n, m) => n + m.total, 0);
  const doneSheets = modules.reduce((n, m) => n + m.done, 0);
  const doneModules = modules.filter((m) => m.total > 0 && m.done === m.total).length;

  return (
    <div className="rounded-[var(--r-md)] border border-border-strong bg-panel-2 p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="font-display text-lg font-semibold text-text-primary">
            {coordinator.full_name} — Coordinator Report
          </h3>
          <p className="text-xs text-text-muted">
            {doneModules} of {modules.length} module{modules.length === 1 ? "" : "s"} completed ·{" "}
            {doneSheets} of {totalSheets} sheets updated · {facultyInfo.list.length} faculty created
          </p>
        </div>
        <button type="button" onClick={onClose} className="nirf-btn nirf-btn-ghost text-xs">
          Close
        </button>
      </div>

      {/* Module completion chart */}
      <div className="space-y-2" role="img" aria-label="Module completion chart">
        <p className="text-xs font-bold text-text-secondary">Module completion</p>
        {modules.length === 0 ? (
          <p className="text-xs text-text-muted">No Excel modules are assigned to this Coordinator yet.</p>
        ) : (
          modules.map((m) => {
            const pct = m.total ? Math.round((m.done / m.total) * 100) : 0;
            const complete = m.done === m.total;
            return (
              <div key={m.code} className="grid grid-cols-[minmax(80px,140px)_1fr_auto] items-center gap-3 text-xs">
                <span className="font-mono font-bold truncate" title={m.name}>
                  {m.code}
                </span>
                <div className="h-4 rounded-full bg-bg-2 border border-border overflow-hidden">
                  <div
                    className="h-full"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: complete ? "var(--semantic-info, #2563eb)" : "var(--semantic-error, #dc2626)",
                    }}
                  />
                </div>
                <span className="tabular-nums font-semibold whitespace-nowrap">
                  {m.done}/{m.total} · {complete ? "Completed" : "Not completed"}
                </span>
              </div>
            );
          })
        )}
      </div>

      {/* Module -> sheets table */}
      {modules.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-bold text-text-secondary">Sheets in each module</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {modules.map((m) => (
              <div key={m.code} className="rounded-[var(--r-sm)] border border-border bg-panel p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-text-primary truncate" title={m.name}>
                    {m.code} — {m.name}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap ${updatePillClass(
                      m.done === m.total ? "updated" : "not_updated"
                    )}`}
                  >
                    {m.done === m.total ? "Completed" : "Not completed"}
                  </span>
                </div>
                {m.cats.map((c) => {
                  const st = getCategoryUpdateStatus(c, countsByCategory);
                  return (
                    <Link
                      key={c.id}
                      href={`/workbooks/${encodeURIComponent(m.code)}?category=${encodeURIComponent(c.id)}`}
                      className="flex items-center justify-between gap-2 px-2 py-1 rounded border border-border bg-bg-2 hover:border-accent text-xs"
                    >
                      <span className="truncate">{c.name}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap tabular-nums ${updatePillClass(
                          st.state
                        )}`}
                      >
                        {updateStatusText(st)}
                      </span>
                    </Link>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Faculty created by this Coordinator */}
      <div className="space-y-2">
        <p className="text-xs font-bold text-text-secondary">
          Faculty created by {coordinator.full_name} ({facultyInfo.list.length})
        </p>
        {facultyInfo.matchedBySheets && (
          <p className="text-[11px] text-semantic-warning">
            Who created each account is not recorded yet, so these Faculty are matched by their sheets. Run migration
            20261230000014_membership_created_by.sql in Supabase to show the exact creator.
          </p>
        )}
        {facultyInfo.list.length === 0 ? (
          <p className="text-xs text-text-muted">This Coordinator has not created any Faculty accounts yet.</p>
        ) : (
          <div className="table-scroll rounded-[var(--r-md)] border border-border">
            <table className="nirf-table">
              <thead>
                <tr>
                  <th>Faculty</th>
                  <th>Modules &amp; Sheets Given</th>
                  <th>Completed</th>
                </tr>
              </thead>
              <tbody>
                {facultyInfo.list.map((f) => {
                  const sheets = sheetsOf(f.user_id);
                  const done = sheets.filter((c) => getCategoryUpdateStatus(c, countsByCategory).isUpdated).length;
                  const mods = Array.from(new Set(sheets.map((c) => c.module)));
                  return (
                    <tr key={f.user_id}>
                      <td className="font-bold text-text-primary">
                        {f.full_name}
                        {!f.is_active && <span className="ml-1 text-[10px] text-semantic-error">(Disabled)</span>}
                      </td>
                      <td>
                        {sheets.length === 0 ? (
                          <span className="text-xs text-semantic-error font-semibold">No sheets unlocked</span>
                        ) : (
                          <div className="space-y-1">
                            {mods.map((code) => (
                              <div key={code} className="flex flex-wrap items-center gap-1">
                                <span className="font-mono text-[11px] font-bold" title={moduleName.get(code)}>
                                  {code}:
                                </span>
                                {sheets
                                  .filter((c) => c.module === code)
                                  .map((c) => {
                                    const st = getCategoryUpdateStatus(c, countsByCategory);
                                    return (
                                      <span
                                        key={c.id}
                                        className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${updatePillClass(
                                          st.state
                                        )}`}
                                      >
                                        {c.name}{st.missingSheets ? "" : ` (${st.recordCount})`}
                                      </span>
                                    );
                                  })}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="tabular-nums font-semibold whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded border text-xs font-bold ${updatePillClass(
                            sheets.length > 0 && done === sheets.length ? "updated" : "not_updated"
                          )}`}
                        >
                          {done}/{sheets.length} {sheets.length > 0 && done === sheets.length ? "Completed" : "Not completed"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
