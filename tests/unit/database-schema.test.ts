import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

describe("Phase 02: Canonical Dashboard-First Database & Security Migrations", () => {
  const migrationsDir = path.resolve(__dirname, "../../supabase/migrations");

  it("canonical dashboard-first migrations exist cleanly", () => {
    const files = fs.readdirSync(migrationsDir);
    expect(files).toContain("20261124000004_dashboard_portal.sql");
    expect(files).toContain("20261124000005_source_categories.sql");
    expect(files).toContain("20261125000006_decommission_legacy_workflow.sql");
  });

  it("Canonical schema defines all core tables without human approval gates", () => {
    const sql = fs.readFileSync(
      path.join(migrationsDir, "20261124000004_dashboard_portal.sql"),
      "utf-8"
    );

    const requiredTables = [
      "nirf_departments",
      "nirf_memberships",
      "nirf_cycles",
      "nirf_categories",
      "nirf_assignments",
      "nirf_records",
      "nirf_audit",
      "nirf_config",
      "nirf_evidence",
    ];

    for (const table of requiredTables) {
      expect(sql).toContain(`create table public.${table}`);
      expect(sql).toContain(`'${table}'`);
    }

    expect(sql).not.toContain("approval_history");
    expect(sql).not.toContain("submissions");
  });

  it("Enforces five roles, Dean read parity, and AAL2 MFA check in PostgreSQL", () => {
    const sql = fs.readFileSync(
      path.join(migrationsDir, "20261124000004_dashboard_portal.sql"),
      "utf-8"
    );

    expect(sql).toContain(
      "role in ('developer','super_admin','dean','department_admin','coordinator')"
    );
    expect(sql).toContain("nirf_role()='super_admin' or (not writing and nirf_role()='dean')");
    expect(sql).toContain("role='coordinator' or auth.jwt()->>'aal'='aal2'");
  });

  it("Enforces optimistic concurrency revision checks and atomic audit events", () => {
    const sql = fs.readFileSync(
      path.join(migrationsDir, "20261124000004_dashboard_portal.sql"),
      "utf-8"
    );

    expect(sql).toContain("oldrow.revision is distinct from p_revision");
    expect(sql).toContain("insert into nirf_audit(");
    expect(sql).toContain("revoke all on public.%I from anon, authenticated");
  });

  it("Decommission migration removes legacy submission/approval tables", () => {
    const sql = fs.readFileSync(
      path.join(migrationsDir, "20261125000006_decommission_legacy_workflow.sql"),
      "utf-8"
    );
    expect(sql).toContain("DROP TABLE IF EXISTS public.approval_history CASCADE;");
    expect(sql).toContain("DROP TABLE IF EXISTS public.submissions CASCADE;");
  });

  it("Source categories migration seeds all 36 exact sheets from references", () => {
    const sql = fs.readFileSync(
      path.join(migrationsDir, "20261124000005_source_categories.sql"),
      "utf-8"
    );
    const matches = sql.match(/insert into public\.nirf_categories/g) || [];
    expect(matches).toHaveLength(36);
  });
});
