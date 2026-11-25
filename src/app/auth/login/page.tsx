import Link from "next/link";
import {
  ShieldCheck,
  GraduationCap,
  Building2,
  Users,
  Database,
  ArrowRight,
  Lock,
} from "lucide-react";

export default function UniversalAuthGateway() {
  const roles = [
    {
      title: "Super Admin Portal",
      role: "Super Admin",
      href: "/super-admin/login",
      icon: ShieldCheck,
      desc: "Institution-wide governance, department provisioning, team assignments, institutional analytics, and official exact-template exports.",
      badge: "Institution Admin • MFA Required",
      badgeColor: "bg-forest-50 text-forest-800 border-forest-200",
    },
    {
      title: "Dean Quality Portal",
      role: "Dean",
      href: "/dean/login",
      icon: GraduationCap,
      desc: "Institution-wide read-only monitoring with identical analytics, drill-downs, activity visibility, and report downloads as Super Admin.",
      badge: "Read-Only Monitoring • MFA Required",
      badgeColor: "bg-blue-50 text-blue-800 border-blue-200",
    },
    {
      title: "Department Admin / HOD",
      role: "Department Admin",
      href: "/department-admin/login",
      icon: Building2,
      desc: "Department-scoped analytics, multi-coordinator provisioning, category assignments, imports, and record management.",
      badge: "Department Scope • MFA Required",
      badgeColor: "bg-emerald-50 text-emerald-800 border-emerald-200",
    },
    {
      title: "NIRF Coordinator Space",
      role: "NIRF Coordinator",
      href: "/coordinator/login",
      icon: Users,
      desc: "Assigned department categories, structured add/edit web forms, staged Excel imports, supporting evidence, and own activity logs.",
      badge: "Assigned Categories",
      badgeColor: "bg-amber-50 text-amber-800 border-amber-200",
    },
    {
      title: "Developer Console",
      role: "Developer",
      href: "/developer/login",
      icon: Database,
      desc: "Versioned platform configuration, 36-category schema mappings, 2,282 formula registry, theme presets, and system diagnostics.",
      badge: "Configuration Role • MFA Required",
      badgeColor: "bg-purple-50 text-purple-800 border-purple-200",
    },
  ];

  return (
    <div className="min-h-screen bg-canvas py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-forest-50 border border-forest-200 text-forest-800 text-xs font-bold shadow-sm">
            <Lock className="h-3.5 w-3.5 text-forest-700" />
            <span>Maharaja Institute of Technology Mysore</span>
            <span>•</span>
            <span>Supabase Auth Portal Selector</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-text-primary tracking-tight">
            Select Your Authorized Role Login Portal
          </h1>
          <p className="text-sm text-text-muted max-w-2xl mx-auto">
            Each institutional role authenticates through its dedicated portal endpoint. Active role membership and scope are verified server-side.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {roles.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.role}
                className="donezo-card donezo-card-hover p-6 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <div className="w-11 h-11 rounded-2xl bg-forest-800 text-white flex items-center justify-center font-bold shadow-sm shrink-0">
                      <Icon className="h-5 w-5 text-emerald-300" />
                    </div>
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${item.badgeColor}`}
                    >
                      {item.badge.split(" • ")[0]}
                    </span>
                  </div>

                  <h2 className="text-base font-extrabold text-text-primary tracking-tight mb-1.5">
                    {item.title}
                  </h2>
                  <p className="text-xs sm:text-sm text-text-muted leading-relaxed mb-5">
                    {item.desc}
                  </p>
                </div>

                <div className="pt-4 border-t border-border">
                  <Link
                    href={item.href}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-forest-800 hover:bg-forest-900 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-colors"
                  >
                    <span>Continue to {item.role} Login</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>

        <div className="rounded-3xl bg-forest-900 text-white p-6 sm:p-8 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-lg">
          <div className="space-y-1 text-center sm:text-left">
            <h3 className="text-base font-extrabold text-white">
              Invitation-Only Institutional Governance
            </h3>
            <p className="text-xs sm:text-sm text-emerald-100/85">
              Public self-registration and client-side role switching are disabled. Contact your Super Admin or Department HOD for account activation.
            </p>
          </div>
          <Link
            href="/"
            className="shrink-0 min-h-[44px] px-5 py-2.5 rounded-xl bg-white text-forest-900 hover:bg-forest-50 font-bold text-xs sm:text-sm flex items-center gap-2 shadow-sm transition-colors"
          >
            <span>Return to Overview</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </div>
  );
}
