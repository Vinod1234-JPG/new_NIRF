import Link from "next/link";
import { cn } from "@/lib/utils";
import styles from "./landing.module.css";

const LINKS = [
  { label: "Sign In", href: "/auth/login" },
  { label: "Analytics", href: "/analytics" },
  { label: "Evidence", href: "/evidence" },
  { label: "Audit Logs", href: "/audit-logs" },
];

export function LandingFooter({
  institutionName,
  academicYear,
}: {
  institutionName: string;
  academicYear: string;
}) {
  return (
    <footer className={cn(styles.line, "mt-20 sm:mt-24 border-t py-8 flex flex-col gap-6 md:flex-row md:items-center md:justify-between")}>
      <div className="min-w-0">
        <p className={cn(styles.display, styles.ink, "text-lg leading-snug")}>{institutionName}</p>
        <p className={cn(styles.mono, styles.muted, "mt-1 text-xs")}>
          NIRF Engineering · {academicYear}
        </p>
      </div>
      <nav aria-label="Landing quick links">
        <ul className="flex flex-wrap gap-x-6 gap-y-2">
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className={cn(styles.textLink, "text-sm")}>
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </footer>
  );
}
