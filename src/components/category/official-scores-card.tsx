"use client";

import React, { useState } from "react";
import { parseOfficialValue, type OfficialInputState } from "@/features/portal/official-scores";
import { approvalStageBadgeMeta } from "@/features/portal/pipeline";

const keyOf = (i: OfficialInputState) => `${i.categoryId}:${i.cell}`;

/** Boxes for the scores that NIRF or the central office gives; the portal adds them to the total. */
export function OfficialScoresCard({
  inputs,
  cycleId,
  departmentId,
  onSaved,
}: {
  inputs: OfficialInputState[];
  cycleId: string;
  departmentId: string | null;
  onSaved: () => Promise<unknown>;
}) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const shown = (i: OfficialInputState) => typed[keyOf(i)] ?? (i.value === null ? "" : String(i.value));
  const changed = inputs.filter(
    (i) => i.editable && typed[keyOf(i)] !== undefined && typed[keyOf(i)].trim() !== (i.value === null ? "" : String(i.value))
  );

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || changed.length === 0) return;
    setMessage(null);
    const wrong = changed.map((i) => parseOfficialValue(i, typed[keyOf(i)]).error).find(Boolean);
    if (wrong) {
      setMessage({ tone: "error", text: wrong });
      return;
    }
    setBusy(true);
    const saved: string[] = [];
    let stage = "approved";
    let problem = "";
    for (const input of changed) {
      try {
        const res = await fetch("/api/portal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "official_score",
            category: input.categoryId,
            cell: input.cell,
            cycle: cycleId,
            department: departmentId,
            value: typed[keyOf(input)].trim(),
            revision: input.revision,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || `${input.label} could not be saved.`);
        saved.push(keyOf(input));
        stage = json.approvalStage || stage;
      } catch (err) {
        problem = err instanceof Error ? err.message : `${input.label} could not be saved.`;
        break;
      }
    }
    if (saved.length > 0) {
      await onSaved().catch(() => undefined);
      setTyped((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !saved.includes(k))));
    }
    setBusy(false);
    const done = saved.length === 0 ? "" : stage === "approved" ? "Saved." : `Saved. ${approvalStageBadgeMeta(stage).label}.`;
    setMessage({ tone: problem ? "error" : "success", text: [done, problem].filter(Boolean).join(" ") });
  };

  return (
    <section className="nirf-card p-6 space-y-4" aria-labelledby="official-scores-title">
      <div>
        <h3 id="official-scores-title" className="font-display text-lg font-semibold text-text-primary">
          Official NIRF Scores
        </h3>
        <p className="text-xs text-text-muted">
          Enter only values verified centrally. The portal cannot calculate them and adds them to the total.
        </p>
      </div>
      {!departmentId ? (
        <p className="text-xs text-text-muted">Choose one department at the top of the page to enter its scores.</p>
      ) : (
        <form onSubmit={save} className="space-y-4" noValidate>
          <ul className="divide-y divide-border rounded-[var(--r-md)] border border-border">
            {inputs.map((input) => {
              const id = `official-${input.categoryId}-${input.cell}`;
              const badge = input.stage && input.stage !== "approved" ? approvalStageBadgeMeta(input.stage) : null;
              return (
                <li key={keyOf(input)} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
                  <label htmlFor={id} className="min-w-[200px] flex-1 text-sm font-semibold text-text-primary">
                    {input.label}
                    {badge && (
                      <span className={`ml-2 inline-flex rounded-full border px-2 py-0.5 text-xs font-bold ${badge.toneClass}`}>
                        {badge.shortLabel}
                      </span>
                    )}
                  </label>
                  {input.hidden ? (
                    <span className="text-xs text-text-muted">Entered, not approved up to you yet</span>
                  ) : (
                    <span className="flex items-center gap-2">
                      <input
                        id={id}
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={shown(input)}
                        disabled={!input.editable || busy}
                        placeholder="Not entered"
                        onChange={(e) => {
                          const text = e.target.value;
                          setMessage(null);
                          setTyped((prev) => ({ ...prev, [keyOf(input)]: text }));
                        }}
                        className="nirf-input min-h-[38px] w-32 text-right text-sm tabular-nums"
                      />
                      <span className="w-16 text-xs text-text-muted">{input.whole ? "faculty" : `out of ${input.max}`}</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            {inputs.some((i) => i.editable) && (
              <button type="submit" disabled={busy || changed.length === 0} className="nirf-btn nirf-btn-primary min-h-[38px] px-4 text-xs">
                {busy ? "Saving..." : "Save Scores"}
              </button>
            )}
            {message && (
              <p
                role={message.tone === "error" ? "alert" : "status"}
                className={`text-xs font-semibold ${message.tone === "error" ? "text-semantic-error" : "text-text-primary"}`}
              >
                {message.text}
              </p>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
