import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import styles from "./landing.module.css";

type SectionHeadingProps = {
  id: string;
  index: string;
  eyebrow: string;
  title: string;
  lede?: string;
  aside?: ReactNode;
};

/** Editorial section header: numbered eyebrow, serif h2, optional lede and right-side action. */
export function SectionHeading({ id, index, eyebrow, title, lede, aside }: SectionHeadingProps) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl min-w-0">
        <p className={styles.eyebrow}>
          <span className={styles.accentText}>{index}</span>
          <span aria-hidden="true"> — </span>
          {eyebrow}
        </p>
        <h2 id={id} className={cn(styles.display, styles.ink, "mt-2 text-[1.75rem] sm:text-[2.1rem] leading-tight")}>
          {title}
        </h2>
        {lede && <p className={cn(styles.ink2, "mt-2 text-[15px] leading-relaxed")}>{lede}</p>}
      </div>
      {aside && <div className="shrink-0">{aside}</div>}
    </div>
  );
}
