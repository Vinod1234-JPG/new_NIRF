import { BarChart3, FileDown, FileSpreadsheet, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import styles from "./landing.module.css";
import { SectionHeading } from "./section-heading";

const STEPS = [
  {
    icon: FileSpreadsheet,
    title: "Import Excel",
    body: "Upload the institution’s existing NIRF workbooks through a staged, sheet-by-sheet import.",
  },
  {
    icon: ShieldCheck,
    title: "Validate & Enter",
    body: "Every row is checked against the source schema; add or correct records in structured forms.",
  },
  {
    icon: BarChart3,
    title: "Visualize",
    body: "Verified metrics roll up into module, category and department views with drill-downs.",
  },
  {
    icon: FileDown,
    title: "Export Exact Template",
    body: "Download into the immutable original Excel templates — structure and formatting untouched.",
  },
];

export function HowItWorks() {
  return (
    <section aria-labelledby="landing-how" className="pt-20 sm:pt-24">
      <SectionHeading
        id="landing-how"
        index="01"
        eyebrow="How it works"
        title="From workbook to verified report, in four steps"
      />

      <ol className="mt-10 grid grid-cols-1 gap-8 md:grid-cols-4 md:gap-6">
        {STEPS.map((step, i) => {
          const Icon = step.icon;
          return (
            <li key={step.title} className="relative min-w-0">
              <div className="flex items-center gap-3">
                <span className={styles.iconTile}>
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className={cn(styles.mono, styles.muted, "text-xs")}>
                  Step {String(i + 1).padStart(2, "0")}
                </span>
                {i < STEPS.length - 1 && (
                  <span className={cn(styles.stepRule, "hidden md:block flex-1 ml-1")} aria-hidden="true" />
                )}
              </div>
              <h3 className={cn(styles.ink, "mt-4 text-base font-semibold")}>{step.title}</h3>
              <p className={cn(styles.ink2, "mt-1.5 text-sm leading-relaxed")}>{step.body}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
