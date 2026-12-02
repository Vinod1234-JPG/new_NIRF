import Link from "next/link";
import {
  ArrowRight,
  Building2,
  Database,
  GraduationCap,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import styles from "./landing.module.css";
import { SectionHeading } from "./section-heading";

type Role = {
  title: string;
  badge: string;
  icon: LucideIcon;
  desc: string;
  href: string;
  workspaceHref: string;
};

const ROLES: Role[] = [
  {
    title: "Super Admin",
    badge: "Institution Admin",
    icon: ShieldCheck,
    desc: "Institutional analytics, department creation, HOD/coordinator invitations, and exact-template exports.",
    href: "/super-admin/login",
    workspaceHref: "/super-admin",
  },
  {
    title: "Dean Quality",
    badge: "All Departments",
    icon: GraduationCap,
    desc: "One unified Dean workspace connected to all departments with full view, edit, Excel upload, and export access.",
    href: "/dean/login",
    workspaceHref: "/dean",
  },
  {
    title: "Department Admin / HOD",
    badge: "Department Scope",
    icon: Building2,
    desc: "Department analytics, multi-coordinator provisioning, category assignments, and record management.",
    href: "/department-admin/login",
    workspaceHref: "/department-admin",
  },
  {
    title: "NIRF Coordinator",
    badge: "Assigned Data Entry",
    icon: Users,
    desc: "Guided web forms, record editing, staged Excel import wizard, evidence links, and personal logs.",
    href: "/coordinator/login",
    workspaceHref: "/coordinator",
  },
  {
    title: "Developer Console",
    badge: "Configuration Role",
    icon: Database,
    desc: "36-category schema definitions, 2,282 formula registry, theme presets, and technical audit history.",
    href: "/developer/login",
    workspaceHref: "/developer",
  },
];

export function RolePortals() {
  return (
    <section aria-labelledby="landing-roles" className="pt-20 sm:pt-24">
      <SectionHeading
        id="landing-roles"
        index="02"
        eyebrow="Role portals"
        title="Choose your workspace"
        lede="Five dedicated portals, each scoped to exactly what that role is permitted to see and change."
        aside={
          <Link href="/auth/login" className={cn(styles.textLink, "text-sm inline-flex items-center gap-1")}>
            Role login selector <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        }
      />

      <ul
        className={cn(
          styles.snapRow,
          "mt-8 -mx-4 px-4 flex gap-4 overflow-x-auto pb-4 pt-1",
          "sm:mx-0 sm:px-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0 lg:grid-cols-3 xl:grid-cols-5"
        )}
        aria-label="Role portals"
      >
        {ROLES.map((r) => {
          const Icon = r.icon;
          return (
            <li
              key={r.title}
              className={cn(
                styles.card,
                styles.cardInteractive,
                "w-[80%] max-w-[300px] shrink-0 sm:w-auto sm:max-w-none p-5 flex flex-col"
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <span className={styles.iconTile}>
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className={cn(styles.mono, styles.muted, "text-[10.5px] uppercase tracking-wider text-right leading-tight pt-1")}>
                  {r.badge}
                </span>
              </div>
              <h3 className={cn(styles.ink, "mt-4 text-[15px] font-semibold leading-snug")}>{r.title}</h3>
              <p className={cn(styles.ink2, "mt-1.5 text-[13px] leading-relaxed flex-1")}>{r.desc}</p>

              <div className={cn(styles.line, "mt-5 pt-4 border-t flex items-center gap-2")}>
                <Link
                  href={r.href}
                  className={cn(styles.btnPrimary, "flex-1 !min-h-[40px] !px-3 !text-[13px]")}
                  aria-label={`${r.title} login`}
                >
                  Login
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <Link
                  href={r.workspaceHref}
                  className={cn(styles.btnGhost, "flex-1 !min-h-[40px] !px-3 !text-[13px]")}
                  aria-label={`Preview ${r.title} workspace`}
                >
                  Preview
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
