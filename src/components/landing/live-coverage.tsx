import Link from "next/link";
import { Activity, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import styles from "./landing.module.css";

type LiveCoverageProps = {
  /** Same condition the page used before: `sessionStatus === "authenticated" && member`. */
  isSignedIn: boolean;
  coveredCategoriesCount: number;
  totalInputCategoriesCount: number;
  totalCommittedRecords: number;
};

/**
 * Presentation-only restyle of the existing "Live Data Coverage" card.
 * All values come from usePlatform() in the page exactly as before.
 */
export function LiveCoverage({
  isSignedIn,
  coveredCategoriesCount,
  totalInputCategoriesCount,
  totalCommittedRecords,
}: LiveCoverageProps) {
  const pct =
    isSignedIn && totalInputCategoriesCount > 0
      ? Math.round((coveredCategoriesCount / totalInputCategoriesCount) * 100)
      : 0;

  return (
    <section aria-labelledby="landing-coverage" className="pt-20 sm:pt-24">
      <div className={cn(styles.card, "p-6 sm:p-8 grid gap-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-center")}>
        <div className="min-w-0">
          <p className={cn(styles.eyebrow, "flex items-center gap-2")}>
            <Activity className={cn(styles.accentText, "h-3.5 w-3.5")} aria-hidden="true" />
            <span>
              <span className={styles.accentText}>04</span> — Live data coverage
            </span>
          </p>
          <h2 id="landing-coverage" className={cn(styles.display, styles.ink, "mt-2 text-[1.75rem] sm:text-[2.1rem] leading-tight")}>
            Live Data Coverage
          </h2>

          <div className="mt-5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className={cn(styles.display, styles.ink, "text-5xl leading-none tabular-nums")}>
              {isSignedIn ? `${coveredCategoriesCount} / ${totalInputCategoriesCount}` : "36 Categories"}
            </span>
            <span className={cn(styles.mono, styles.ink2, "text-[13px]")}>
              {isSignedIn
                ? `${totalCommittedRecords.toLocaleString()} authorized records loaded`
                : "Sign in to load verified institutional counts"}
            </span>
          </div>

          <div
            className={cn(styles.barTrack, "mt-5 max-w-xl")}
            role="img"
            aria-label={isSignedIn ? `${pct}% of input categories have committed records` : "Coverage hidden until sign-in"}
          >
            {isSignedIn && (
              <div
                className={styles.barFill}
                style={{ width: `${pct}%`, ["--mod" as string]: "var(--lp-accent)" }}
              />
            )}
          </div>
        </div>

        {!isSignedIn && (
          <Link href="/auth/login" className={cn(styles.btnGhost, "self-start md:self-center")}>
            <Lock className="h-4 w-4" aria-hidden="true" />
            Sign in to view
          </Link>
        )}
      </div>
    </section>
  );
}
