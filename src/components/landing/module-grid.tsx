import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import styles from "./landing.module.css";
import { SectionHeading } from "./section-heading";
import { moduleStyle, type LandingModule } from "./module-meta";

export function ModuleGrid({ modules }: { modules: LandingModule[] }) {
  return (
    <section aria-labelledby="landing-modules" className="pt-20 sm:pt-24">
      <SectionHeading
        id="landing-modules"
        index="03"
        eyebrow="NIRF modules"
        title="Five modules, 36 exact worksheets"
        lede="Structured dashboards, record tables and validated forms — each module mirrors its original source workbook."
      />

      <ul className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {modules.map((m, i) => (
          <li
            key={m.code}
            style={moduleStyle(m.code)}
            className={cn(styles.card, styles.moduleCard, "relative p-5 flex flex-col overflow-hidden")}
          >
            <span
              className="absolute inset-x-0 top-0 h-[3px]"
              style={{ background: "var(--mod)" }}
              aria-hidden="true"
            />
            <div className="flex items-center justify-between gap-2">
              <span className={styles.codeBadge}>{m.code}</span>
              <span className={cn(styles.mono, styles.muted, "text-[11px]")}>
                {m.count} worksheets
              </span>
            </div>

            <h3 className={cn(styles.ink, "mt-4 text-[15px] font-semibold leading-snug")}>{m.name}</h3>
            <p className={cn(styles.ink2, "mt-1.5 text-[13px] leading-relaxed flex-1")}>{m.description}</p>

            <div className="mt-5">
              <div className="flex items-baseline justify-between">
                <span className={cn(styles.eyebrow, "!text-[10px]")}>Weightage</span>
                <span className={cn(styles.display, styles.ink, "text-2xl leading-none")}>
                  {m.weight}
                  <span className={cn(styles.muted, "text-sm")}>%</span>
                </span>
              </div>
              <div
                className={cn(styles.barTrack, "mt-2")}
                role="img"
                aria-label={`${m.code} weightage ${m.weight} percent`}
              >
                <div
                  className={styles.barFill}
                  style={{ width: `${m.weight}%`, animationDelay: `${i * 90}ms` }}
                />
              </div>
            </div>

            <Link
              href={`/workbooks/${m.code}`}
              className={cn(styles.textLink, "mt-5 inline-flex items-center gap-1 text-[13px] self-start")}
              aria-label={`Open Categories for ${m.code} ${m.name}`}
            >
              Open Categories
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
