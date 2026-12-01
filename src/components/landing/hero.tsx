import Link from "next/link";
import { ArrowRight, BarChart3, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import styles from "./landing.module.css";
import { CountUp } from "./count-up";
import { WeightageRing } from "./weightage-ring";
import type { LandingModule } from "./module-meta";

type HeroProps = {
  institutionName: string;
  academicYear: string;
  modules: LandingModule[];
};

const STATS = [
  { value: 5, label: "Workbooks", note: "TLR · RP · GO · OI · PR" },
  { value: 36, label: "Categories", note: "Exact source worksheets" },
  { value: 2282, label: "Formulas", note: "Audited calculation registry" },
];

export function Hero({ institutionName, academicYear, modules }: HeroProps) {
  return (
    <section aria-labelledby="landing-hero-title" className="pt-8 sm:pt-12 lg:pt-16">
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-10 xl:gap-14 items-center">
        <div className={cn(styles.rise, "min-w-0")}>
          <div className="flex flex-wrap items-center gap-2">
            <span className={styles.badge}>
              <span className={styles.pulse} aria-hidden="true" />
              <span className={cn(styles.mono, "font-medium")}>{academicYear}</span>
            </span>
            <span className={cn(styles.muted, "text-[13px] font-medium")}>{institutionName}</span>
          </div>

          <h1
            id="landing-hero-title"
            className={cn(
              styles.display,
              styles.ink,
              "mt-6 text-[2.15rem] leading-[1.06] sm:text-5xl md:text-[2.6rem] lg:text-5xl xl:text-[3.5rem] text-balance"
            )}
          >
            NIRF Engineering Data Visualization{" "}
            <span className={cn(styles.accentText, "italic")}>&amp;</span> Management Portal
          </h1>

          <p className={cn(styles.ink2, "mt-5 max-w-xl text-[15px] sm:text-base leading-relaxed")}>
            Import institutional workbooks, visualize verified metrics across 5 NIRF modules and
            36 categories, enter or update records through structured forms, and export using the
            immutable original Excel templates.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href="/auth/login" className={styles.btnPrimary}>
              <Lock className="h-4 w-4" aria-hidden="true" />
              <span>Sign In to Your Portal</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link href="/analytics" className={styles.btnGhost}>
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
              <span>Explore Analytics</span>
            </Link>
          </div>
        </div>

        <div className={cn(styles.rise, "min-w-0 flex justify-center md:justify-end")} style={{ animationDelay: "120ms" }}>
          <div className={cn(styles.card, "w-full max-w-[360px] p-5 sm:p-6")}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className={cn(styles.eyebrow, "whitespace-nowrap")}>Fig. 1 · Weightage</span>
              <span className={cn(styles.mono, styles.muted, "text-[11px]")}>Σ 100</span>
            </div>
            <WeightageRing modules={modules} />
          </div>
        </div>
      </div>

      <dl
        className={cn(
          styles.line,
          "mt-12 grid grid-cols-1 sm:grid-cols-3 border-y divide-y sm:divide-y-0 sm:divide-x",
          "[&>div]:border-[color:var(--lp-line)]"
        )}
      >
        {STATS.map((s) => (
          <div key={s.label} className="flex items-baseline gap-4 px-1 py-5 sm:px-6 first:sm:pl-0">
            <dt className="order-2 min-w-0">
              <span className={cn(styles.ink, "block text-sm font-semibold")}>{s.label}</span>
              <span className={cn(styles.mono, styles.muted, "block text-[11px] mt-0.5")}>{s.note}</span>
            </dt>
            <dd className={cn(styles.display, styles.ink, "order-1 text-4xl sm:text-5xl leading-none")}>
              <CountUp value={s.value} />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
