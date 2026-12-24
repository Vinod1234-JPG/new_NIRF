import { test, expect, type Browser, type Page } from "@playwright/test";
import { adminClient, HOME_PATH, LOGIN_PATH, readState, type E2ERole } from "./fixtures";

/**
 * Owner workflow (2026-12-23):
 *   Faculty -> Coordinator -> HOD -> Dean -> Super Admin -> Approved
 * A rejection goes back ONE step with a message. The holder can fix/resubmit
 * (restarts the full chain) or return it one more step down. Faculty is last.
 *
 * Runs only against temporary qa-e2e accounts and the ZZ-E2E department.
 */

async function signedInPage(browser: Browser, role: E2ERole): Promise<Page> {
  const account = readState().accounts[role];
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const sessionChecked = page.waitForResponse(
    (r) => r.url().includes("/api/portal?action=session") && r.status() === 200
  );
  await page.goto(LOGIN_PATH[role]);
  await sessionChecked;
  await page.locator(`#email-${role}`).fill(account.email);
  await page.locator(`#password-${role}`).fill(account.password);
  await page.locator('form button[type="submit"]').last().click();
  await expect(page).toHaveURL(new RegExp(`${HOME_PATH[role]}(\\?.*)?$`));
  await expect(page.getByRole("button", { name: /sign out/i })).toBeVisible();
  return page;
}

type Field = { key: string; type: string; options: string[]; computed: boolean; department: boolean };
type Cat = { id: string; module: string; view: string; scope: string; isCustom?: boolean; fields: Field[] };

const textField = (f: Field) =>
  !f.computed && !f.department && f.type !== "number" && f.type !== "date" && !f.options.length;

test.describe.serial("Step-by-step approval workflow", () => {
  let pages: Record<E2ERole, Page>;
  let cat: Cat;
  let field: Field;
  let cycle: string;
  let workDeptId = "";
  const admin = adminClient();

  const stageOf = async (id: string) => {
    const { data } = await admin
      .from("nirf_records")
      .select("approval_stage,rejection_reason,revision,values")
      .eq("id", id)
      .single();
    return data as { approval_stage: string; rejection_reason: string | null; revision: number; values: Record<string, unknown> };
  };
  const review = (role: E2ERole, body: Record<string, unknown>) =>
    pages[role].request.post("/api/portal/pipeline", { data: body });

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    const roles: E2ERole[] = ["faculty", "coordinator", "department_admin", "dean", "super_admin"];
    pages = {} as Record<E2ERole, Page>;
    for (const r of roles) pages[r] = await signedInPage(browser, r);

    const settingsRes = await pages.super_admin.request.get("/api/portal/pipeline");
    const settingsText = await settingsRes.text();
    console.log(`[workflow] pipeline GET ${settingsRes.status()}: ${settingsText.slice(0, 300)}`);
    expect(settingsRes.status(), settingsText).toBe(200);
    const settings = JSON.parse(settingsText) as {
      settings?: Record<string, boolean>;
      migrationRequired?: boolean;
    };
    expect(settings.migrationRequired, "approval migration must be applied").toBeFalsy();
    const s = settings.settings || {};
    test.skip(
      !(s.coordinatorApproval && s.hodApproval && s.deanApproval && s.superAdminApproval !== false),
      "Every approval step must be ON for this test"
    );

    // Owner approved (2026-12-24) running this inside the real CSE department with temporary
    // qa-e2e accounts. Only the test's own rows are created, and teardown deletes them.
    const dept = await admin.from("nirf_departments").select("id,code").eq("code", "CSE").single();
    expect(dept.error?.message || null).toBeNull();
    workDeptId = (dept.data as { id: string }).id;
    const { accounts } = readState();
    const moved = await admin
      .from("nirf_memberships")
      .update({ department_id: workDeptId })
      .in("user_id", [accounts.coordinator.userId, accounts.department_admin.userId, accounts.faculty.userId]);
    expect(moved.error?.message || null).toBeNull();

    const ws = (await (await pages.dean.request.get("/api/portal?action=workspace")).json()) as {
      categories?: Cat[];
      modules?: Array<{ code: string; departmentIds?: string[] | null }>;
      activeCycleId?: string;
      cycles?: Array<{ id: string }>;
    };
    cycle = ws.activeCycleId || ws.cycles?.[0]?.id || "";
    const cseModules = new Set(
      (ws.modules || []).filter((m) => (m.departmentIds || []).includes(workDeptId)).map((m) => m.code)
    );
    const found = (ws.categories || []).find(
      (c) =>
        cseModules.has(c.module) &&
        c.view === "records" &&
        c.scope === "verified-department-and-category-assignment" &&
        c.fields.some(textField)
    );
    console.log(`[workflow] CSE modules: ${[...cseModules].join(", ")}; using sheet ${found?.id}`);
    test.skip(!found || !cycle, "No CSE Excel worksheet found");
    cat = found!;
    field = cat.fields.find(textField)!;

    const ins = await admin.from("nirf_assignments").insert([
      { user_id: accounts.coordinator.userId, category_id: cat.id },
      { user_id: accounts.faculty.userId, category_id: cat.id },
    ]);
    expect(ins.error?.message || null).toBeNull();

    // Sessions cache membership; sign in again so the move to CSE is picked up.
    for (const r of ["faculty", "coordinator", "department_admin"] as E2ERole[]) {
      await pages[r].context().close();
      pages[r] = await signedInPage(browser, r);
    }
  });

  test.afterAll(async () => {
    for (const p of Object.values(pages || {})) await p.context().close();
    // Put the test accounts back in the ZZ-E2E department; teardown deletes their CSE test rows.
    const { accounts, departmentId } = readState();
    await admin
      .from("nirf_memberships")
      .update({ department_id: departmentId })
      .in("user_id", [accounts.coordinator.userId, accounts.department_admin.userId, accounts.faculty.userId]);
  });

  let recordId = "";

  test("Faculty submits a row and it waits for the Coordinator", async () => {
    const res = await pages.faculty.request.post("/api/portal", {
      data: { action: "save", category: cat.id, cycle, department: workDeptId, values: { [field.key]: "E2E faculty row" } },
    });
    expect(res.status(), await res.text()).toBe(200);
    recordId = (await res.json()).data.id;
    expect((await stageOf(recordId)).approval_stage).toBe("pending_coordinator");
  });

  test("The Coordinator's dashboard shows a message at the top about the waiting item", async () => {
    const page = pages.coordinator;
    await page.goto("/coordinator");
    const banner = page.getByRole("status").filter({ hasText: /waiting for your approval/ });
    await expect(banner).toBeVisible({ timeout: 30_000 });
    await expect(banner.getByRole("link", { name: /Open Approvals & Queries/ })).toBeVisible();
    await page.screenshot({ path: "test-results/inbox-banner-coordinator.png" });
    // Faculty has nothing waiting, so no approval message on their dashboard.
    await pages.faculty.goto("/faculty");
    await expect(pages.faculty.getByRole("heading").first()).toBeVisible();
    await expect(pages.faculty.getByText(/waiting for your approval/)).toHaveCount(0);
  });

  test("Faculty cannot approve, and a reject needs a message", async () => {
    const own = await review("faculty", { action: "approve", recordIds: [recordId] });
    expect(own.status()).toBeGreaterThanOrEqual(400);
    const noMsg = await review("coordinator", { action: "reject", recordIds: [recordId] });
    expect(noMsg.status()).toBe(400);
    const hodTooEarly = await review("department_admin", { action: "approve", recordIds: [recordId] });
    expect(hodTooEarly.status()).toBeGreaterThanOrEqual(400);
    expect((await stageOf(recordId)).approval_stage).toBe("pending_coordinator");
  });

  test("The row is in the Coordinator queue, not yet visible to the Super Admin", async () => {
    const q = (await (await pages.coordinator.request.get("/api/portal/pipeline")).json()) as {
      reviewGroups?: Array<{ ids: string[] }>;
    };
    expect((q.reviewGroups || []).some((g) => g.ids.includes(recordId))).toBe(true);
    const sa = (await (await pages.super_admin.request.get("/api/portal/pipeline")).json()) as {
      reviewGroups?: Array<{ ids: string[] }>;
    };
    expect((sa.reviewGroups || []).some((g) => g.ids.includes(recordId))).toBe(false);
  });

  test("Approvals move it up: Coordinator -> HOD -> Dean -> Super Admin", async () => {
    for (const [role, next] of [
      ["coordinator", "pending_hod"],
      ["department_admin", "pending_dean"],
      ["dean", "pending_super_admin"],
    ] as Array<[E2ERole, string]>) {
      const r = await review(role, { action: "approve", recordIds: [recordId] });
      expect(r.status(), `${role}: ${await r.text()}`).toBe(200);
      expect((await stageOf(recordId)).approval_stage).toBe(next);
    }
  });

  test("Super Admin rejects -> back to Dean with the message", async () => {
    const r = await review("super_admin", { action: "reject", recordIds: [recordId], reason: "E2E: wrong year" });
    expect(r.status(), await r.text()).toBe(200);
    const st = await stageOf(recordId);
    expect(st.approval_stage).toBe("returned_dean");
    expect(st.rejection_reason).toContain("E2E: wrong year");
    const dq = (await (await pages.dean.request.get("/api/portal/pipeline")).json()) as {
      returnedGroups?: Array<{ ids: string[]; message?: string }>;
    };
    const g = (dq.returnedGroups || []).find((x) => x.ids.includes(recordId));
    expect(g, "Dean sees the returned row").toBeTruthy();
  });

  test("Each holder returns it one more step down: Dean -> HOD -> Coordinator -> Faculty", async () => {
    for (const [role, next] of [
      ["dean", "returned_hod"],
      ["department_admin", "returned_coordinator"],
      ["coordinator", "returned_faculty"],
    ] as Array<[E2ERole, string]>) {
      const r = await review(role, { action: "return_down", recordIds: [recordId], reason: `E2E: ${role} please fix` });
      expect(r.status(), `${role}: ${await r.text()}`).toBe(200);
      expect((await stageOf(recordId)).approval_stage).toBe(next);
    }
    // Faculty is the last stop: nothing lower to return to.
    const last = await review("faculty", { action: "return_down", recordIds: [recordId], reason: "E2E: no" });
    expect(last.status()).toBeGreaterThanOrEqual(400);
    const fq = (await (await pages.faculty.request.get("/api/portal/pipeline")).json()) as {
      returnedGroups?: Array<{ ids: string[] }>;
    };
    expect((fq.returnedGroups || []).some((g) => g.ids.includes(recordId))).toBe(true);
  });

  test("Faculty's dashboard shows a message that an item was returned", async () => {
    await pages.faculty.goto("/faculty");
    await expect(
      pages.faculty.getByRole("status").filter({ hasText: /returned to you with a message/ })
    ).toBeVisible({ timeout: 30_000 });
  });

  test("Faculty fixes the row and it restarts the full chain", async () => {
    const before = await stageOf(recordId);
    const res = await pages.faculty.request.post("/api/portal", {
      data: {
        action: "save",
        category: cat.id,
        cycle,
        department: workDeptId,
        id: recordId,
        revision: before.revision,
        values: { ...before.values, [field.key]: "E2E faculty fixed" },
      },
    });
    expect(res.status(), await res.text()).toBe(200);
    const st = await stageOf(recordId);
    expect(st.approval_stage).toBe("pending_coordinator");
    expect(st.values[field.key]).toBe("E2E faculty fixed");
  });

  test("Approved all the way, including the Super Admin's final approval", async () => {
    for (const [role, next] of [
      ["coordinator", "pending_hod"],
      ["department_admin", "pending_dean"],
      ["dean", "pending_super_admin"],
      ["super_admin", "approved"],
    ] as Array<[E2ERole, string]>) {
      const r = await review(role, { action: "approve", recordIds: [recordId] });
      expect(r.status(), `${role}: ${await r.text()}`).toBe(200);
      expect((await stageOf(recordId)).approval_stage).toBe(next);
    }
  });

  test("A supporting document follows the same chain and can be downloaded", async () => {
    const res = await pages.faculty.request.post("/api/portal/documents", {
      multipart: {
        file: { name: "e2e-evidence.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% E2E test\n%%EOF\n") },
        category: cat.id,
        cycle,
        note: "E2E document",
      },
    });
    expect(res.status(), await res.text()).toBe(200);
    const body = await res.json();
    expect(body.approvalStage).toBe("pending_coordinator");
    const docId = body.data?.id as string;
    expect(docId).toBeTruthy();

    const r = await review("coordinator", { action: "approve", documentIds: [docId] });
    expect(r.status(), await r.text()).toBe(200);
    const { data } = await admin.from("nirf_evidence").select("approval_stage").eq("id", docId).single();
    expect((data as { approval_stage: string }).approval_stage).toBe("pending_hod");

    const dl = await pages.faculty.request.get(`/api/portal/documents?download=${docId}`, { maxRedirects: 0 });
    expect([302, 303, 307]).toContain(dl.status());
  });

  test("Coordinator creates a Faculty account and only the ticked sheets are unlocked", async () => {
    const { runId } = readState();
    const email = `qa-e2e-${runId}-faculty-picked@example.test`;
    const res = await pages.coordinator.request.post("/api/portal/invite", {
      data: {
        name: "E2E picked faculty",
        email,
        role: "faculty",
        department: workDeptId,
        password: `E2e-${runId}-Picked9!x`,
        categoryIds: [cat.id],
      },
    });
    expect(res.status(), await res.text()).toBe(200);
    const body = await res.json();
    expect(body.autoUnlockedCount).toBe(1);
    const { data } = await admin.from("nirf_assignments").select("category_id").eq("user_id", body.userId);
    expect((data || []).map((a) => a.category_id)).toEqual([cat.id]);
  });
});
