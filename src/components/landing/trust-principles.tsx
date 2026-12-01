import { FileLock2, ListChecks, Sigma } from "lucide-react";
import { cn } from "@/lib/utils";
import styles from "./landing.module.css";
import { SectionHeading } from "./section-heading";

const PRINCIPLES = [
  {
    icon: FileLock2,
    title: "No Embedded Spreadsheet Canvas",
    body: "Original Excel templates define data structure and exact export formatting — never an in-browser cell editor.",
  },
  {
    icon: ListChecks,
    title: "Direct Validated Persistence",
    body: "No human approval queues or bottlenecks; authorized imports and edits validate automatically and log immutably.",
  },
  {
    icon: Sigma,
    title: "Honest Calculation Provenance",
    body: "Missing inputs, unavailable external normalizations, and circular source formulas are surfaced honestly — never fabricated.",
  },
];

export function TrustPrinciples() {
  return (
    <section aria-labelledby="landing-principles" className="pt-20 sm:pt-24">
      <SectionHeading
        id="landing-principles"
        index="05"
        eyebrow="Principles"
        title="Built to be trusted by auditors"
      />
      <ul className={cn(styles.line, "mt-8 grid grid-cols-1 md:grid-cols-3 border-t")}>
        {PRINCIPLES.map((p, i) => {
          const Icon = p.icon;
          return (
            <li
              key={p.title}
              className={cn(
                styles.line,
                "py-6 md:py-8 md:px-6 first:md:pl-0 last:md:pr-0",
                i > 0 && "border-t md:border-t-0 md:border-l"
              )}
            >
              <span className={styles.iconTile}>
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 className={cn(styles.ink, "mt-4 text-base font-semibold")}>{p.title}</h3>
              <p className={cn(styles.ink2, "mt-1.5 text-sm leading-relaxed")}>{p.body}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
