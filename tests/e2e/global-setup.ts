import crypto from "node:crypto";
import fs from "node:fs";
import { adminClient, SETUP_ROLES, STATE_FILE, type E2EAccount, type E2ERole, type E2EState } from "./fixtures";
import { cleanupE2EData } from "./global-teardown";

/** Creates one temporary account per role and a temporary department. */
export default async function globalSetup() {
  const admin = adminClient();

  // Remove anything a crashed earlier run left behind.
  await cleanupE2EData(admin);

  const runId = crypto.randomBytes(4).toString("hex");
  const dept = await admin
    .from("nirf_departments")
    .insert({ code: `ZZ-E2E-${runId}`.toUpperCase(), name: `ZZ E2E Test Department ${runId}` })
    .select("id")
    .single();
  if (dept.error || !dept.data) throw new Error(`E2E department: ${dept.error?.message}`);
  const departmentId = dept.data.id as string;

  const accounts = {} as Record<E2ERole, E2EAccount>;
  for (const role of SETUP_ROLES) {
    const email = `qa-e2e-${runId}-${role.replace("_", "-")}@example.test`;
    const password = `E2e-${crypto.randomBytes(12).toString("base64url")}9!`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error || !created.data.user) throw new Error(`E2E user ${role}: ${created.error?.message}`);
    const userId = created.data.user.id;
    const deptScoped = role === "department_admin" || role === "coordinator" || role === "faculty";
    const mem = await admin.from("nirf_memberships").insert({
      user_id: userId,
      full_name: `E2E ${role} (test)`,
      role,
      department_id: deptScoped ? departmentId : null,
      is_active: true,
    });
    if (mem.error) throw new Error(`E2E membership ${role}: ${mem.error.message}`);
    accounts[role] = { role, email, password, userId };
  }

  const state: E2EState = { runId, departmentId, accounts };
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
}
