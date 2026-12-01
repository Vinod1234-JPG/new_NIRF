"use client";

import { useId, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import styles from "./landing.module.css";
import { moduleStyle, type LandingModule } from "./module-meta";

const SIZE = 260;
const C = SIZE / 2;
const R = 96;
const STROKE = 24;
const GAP_DEG = 1.6;

function polar(angleDeg: number, radius: number) {
  const a = ((angleDeg - 90) * Math.PI) / 180;
  // Round so server and client serialise identical attribute strings (avoids hydration mismatch).
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return { x: round(C + radius * Math.cos(a)), y: round(C + radius * Math.sin(a)) };
}

function arcPath(startDeg: number, endDeg: number, radius: number) {
  const s = polar(startDeg, radius);
  const e = polar(endDeg, radius);
  const large = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${s.x} ${s.y} A ${radius} ${radius} 0 ${large} 1 ${e.x} ${e.y}`;
}

export function WeightageRing({ modules }: { modules: LandingModule[] }) {
  const router = useRouter();
  const titleId = useId();
  const descId = useId();
  const [active, setActive] = useState<string | null>(null);

  const total = modules.reduce((sum, m) => sum + m.weight, 0) || 1;
  let cursor = 0;
  const segments = modules.map((m, i) => {
    const sweep = (m.weight / total) * 360;
    const start = cursor + GAP_DEG / 2;
    const end = cursor + sweep - GAP_DEG / 2;
    cursor += sweep;
    return { ...m, d: arcPath(start, end, R), delay: 120 + i * 140 };
  });

  const activeModule = modules.find((m) => m.code === active) ?? null;

  const open = (code: string) => router.push(`/workbooks/${code}`);
  const onKey = (e: KeyboardEvent<SVGPathElement>, code: string) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open(code);
    }
  };

  return (
    <figure className="flex flex-col items-center gap-5 w-full">
      <div className="relative w-full max-w-[300px] aspect-square">
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="w-full h-full overflow-visible"
          role="group"
          aria-labelledby={titleId}
          aria-describedby={descId}
        >
          <title id={titleId}>NIRF Engineering weightage by module</title>
          <desc id={descId}>
            {modules
              .map((m) => `${m.code} ${m.name}: ${m.weight} percent, ${m.count} worksheets`)
              .join("; ")}
          </desc>

          {/* Instrument ticks */}
          <g className={styles.ringSpin} aria-hidden="true">
            {Array.from({ length: 60 }, (_, i) => {
              const major = i % 5 === 0;
              const a = polar(i * 6, R + STROKE / 2 + 8);
              const b = polar(i * 6, R + STROKE / 2 + (major ? 16 : 12));
              return (
                <line
                  key={i}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  className={styles.ringTick}
                />
              );
            })}
          </g>

          <circle cx={C} cy={C} r={R} className={styles.ringTrack} strokeWidth={STROKE} aria-hidden="true" />
          <circle
            cx={C}
            cy={C}
            r={R - STROKE / 2 - 10}
            fill="none"
            className={styles.ringTick}
            strokeDasharray="2 4"
            aria-hidden="true"
          />

          {segments.map((s) => (
            <path
              key={s.code}
              d={s.d}
              pathLength={100}
              strokeWidth={STROKE}
              style={{ ...moduleStyle(s.code), animationDelay: `${s.delay}ms` }}
              className={cn(
                styles.ringSeg,
                active && active !== s.code && styles.ringDim,
                active === s.code && styles.ringActive
              )}
              tabIndex={0}
              role="link"
              aria-label={`${s.code} — ${s.name}: ${s.weight}% weightage, ${s.count} worksheets. Open workbook.`}
              onMouseEnter={() => setActive(s.code)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(s.code)}
              onBlur={() => setActive(null)}
              onClick={() => open(s.code)}
              onKeyDown={(e) => onKey(e, s.code)}
            />
          ))}
        </svg>

        {/* Centre read-out */}
        <div
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-[22%]"
          aria-hidden="true"
        >
          {activeModule ? (
            <>
              <span className={styles.codeBadge} style={moduleStyle(activeModule.code)}>
                {activeModule.code}
              </span>
              <span className={cn(styles.mono, styles.ink, "mt-2 text-4xl font-medium leading-none")}>
                {activeModule.weight}%
              </span>
              <span className={cn(styles.ink2, "mt-2 text-[12px] leading-snug font-medium")}>
                {activeModule.name}
              </span>
              <span className={cn(styles.mono, styles.muted, "mt-1 text-[11px]")}>
                {activeModule.count} worksheets
              </span>
            </>
          ) : (
            <>
              <span className={styles.eyebrow}>Weightage</span>
              <span className={cn(styles.display, styles.ink, "mt-1 text-5xl leading-none")}>100</span>
              <span className={cn(styles.mono, styles.muted, "mt-2 text-[11px]")}>
                5 modules
              </span>
            </>
          )}
        </div>
      </div>

      <figcaption className="w-full">
        <ul className="grid grid-cols-5 gap-1.5" aria-label="Open a module workbook">
          {modules.map((m) => (
            <li key={m.code}>
              <Link
                href={`/workbooks/${m.code}`}
                onMouseEnter={() => setActive(m.code)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(m.code)}
                onBlur={() => setActive(null)}
                style={moduleStyle(m.code)}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-lg py-1.5 transition-opacity",
                  active && active !== m.code ? "opacity-50" : "opacity-100"
                )}
                aria-label={`${m.code} ${m.name}, ${m.weight}%`}
              >
                <span className="h-1 w-6 rounded-full" style={{ background: "var(--mod)" }} aria-hidden="true" />
                <span className={cn(styles.mono, styles.ink, "text-[11px] font-semibold")}>{m.code}</span>
                <span className={cn(styles.mono, styles.muted, "text-[10px]")}>{m.weight}%</span>
              </Link>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}
