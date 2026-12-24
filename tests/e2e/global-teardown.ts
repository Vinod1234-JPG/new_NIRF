import fs from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminClient, STATE_FILE } from "./fixtures";

/**
 * Deletes every E2E test account (qa-e2e-*@example.test), its rows, and the
 * ZZ-E2E-* departments. Only touches data the E2E tests created.
 */
export async function cleanupE2EData(admin: SupabaseClient) {
  const users: Array<{ id: string; email?: string }> = [];
  for (let page = 1; page <= 20; page++) {
    const res = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (res.error) throw res.error;
    users.push(...res.data.users);
    if (res.data.users.length < 1000) break;
  }
  const ids = users.filter((u) => /^qa-e2e-.*@example\.test$/i.test(u.email || "")).map((u) => u.id);

  const depts = await admin.from("nirf_departments").select("id").like("code", "ZZ-E2E-%");
  const deptIds = (depts.data || []).map((d) => d.id as string);

  if (deptIds.length) {
    const recs = await admin.from("nirf_records").select("id").in("department_id", deptIds);
    const recIds = (recs.data || []).map((r) => r.id as string);
    // Test documents (and their stored files) uploaded into the E2E department.
    const docs = await admin.from("nirf_evidence").select("id,storage_path").in("department_id", deptIds);
    const docRows = (docs.data || []) as Array<{ id: string; storage_path: string }>;
    if (docRows.length) {
      await admin.storage.from("nirf-evidence").remove(docRows.map((d) => d.storage_path));
      await admin.from("nirf_evidence").delete().in("id", docRows.map((d) => d.id));
    }
    if (recIds.length) await admin.from("nirf_records").delete().in("id", recIds);
    await admin.from("nirf_audit").delete().in("department_id", deptIds);
  }
  if (ids.length) {
    // Rows the test accounts created in real departments (approval-workflow spec runs in CSE).
    // Only rows submitted/uploaded BY a qa-e2e account are deleted; no real data is touched.
    const testDocs = await admin.from("nirf_evidence").select("id,storage_path").in("created_by", ids);
    const testDocRows = (testDocs.data || []) as Array<{ id: string; storage_path: string }>;
    if (testDocRows.length) {
      await admin.storage.from("nirf-evidence").remove(testDocRows.map((d) => d.storage_path));
      await admin.from("nirf_evidence").delete().in("id", testDocRows.map((d) => d.id));
    }
    await admin.from("nirf_records").delete().in("submitted_by", ids);
    await admin.from("nirf_assignments").delete().in("user_id", ids);
    await admin.from("nirf_audit").delete().in("actor_id", ids);
    await admin.from("nirf_memberships").delete().in("user_id", ids);
    for (const id of ids) await admin.auth.admin.deleteUser(id);
  }
  if (deptIds.length) await admin.from("nirf_departments").delete().in("id", deptIds);
}

export default async function globalTeardown() {
  await cleanupE2EData(adminClient());
  fs.rmSync(STATE_FILE, { force: true });
}
