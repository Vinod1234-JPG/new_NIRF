import { test, expect, type Page } from "@playwright/test";
import { HOME_PATH, LOGIN_PATH, ROLES, readState, type E2EAccount, type E2ERole } from "./fixtures";

async function signIn(page: Page, account: E2EAccount, loginRole: E2ERole = account.role) {
  // The login card treats the backend as "not configured" until its first
  // session check returns, so wait for that before submitting.
  const sessionChecked = page.waitForResponse(
    (r) => r.url().includes("/api/portal?action=session") && r.status() === 200
  );
  await page.goto(LOGIN_PATH[loginRole]);
  await sessionChecked;
  await page.locator(`#email-${loginRole}`).fill(account.email);
  await page.locator(`#password-${loginRole}`).fill(account.password);
  await page.locator('form button[type="submit"]').last().click();
}

/** Signed in and the dashboard shell has loaded (not the login form again). */
async function expectDashboard(page: Page, role: E2ERole) {
  await expect(page).toHaveURL(new RegExp(`${HOME_PATH[role]}(\\?.*)?$`));
  await expect(page.getByRole("button", { name: /sign out/i })).toBeVisible();
  await expect(page.locator(`#password-${role}`)).toHaveCount(0);
}

test.describe("Every role can sign in through its own login page", () => {
  for (const role of ROLES) {
    test(`${role} signs in and lands on its dashboard`, async ({ page }) => {
      const account = readState().accounts[role];
      await signIn(page, account);
      await expectDashboard(page, role);
    });
  }
});

test("Developer sees the Super Admin Hub and the All Users tab", async ({ page }) => {
  const { accounts } = readState();
  await signIn(page, accounts.developer);
  await expectDashboard(page, "developer");
  await expect(page.getByText("Super Admin Hub (all features)").first()).toBeVisible();

  await page.getByText("All Users & Logins").first().click();
  await expect(page.getByRole("heading", { name: /All Users & Login Accounts/i })).toBeVisible();
  // The test Super Admin created by setup must be listed by login email.
  await expect(page.getByText(accounts.super_admin.email)).toBeVisible();
});

test("Developer can open /super-admin too", async ({ page }) => {
  await signIn(page, readState().accounts.developer);
  await expectDashboard(page, "developer");
  await page.goto("/super-admin");
  await expect(page.getByRole("button", { name: /sign out/i })).toBeVisible();
  await expect(page.getByText("Invite Team Member").first()).toBeVisible();
});

test("Super Admin can invite; only Developer sees the Super Admin role option", async ({ page }) => {
  await signIn(page, readState().accounts.super_admin);
  await expectDashboard(page, "super_admin");
  await page.getByText("Invite Team Member").first().click();
  const roleSelect = page.locator("select").filter({ has: page.locator('option[value="dean"]') }).first();
  await expect(roleSelect).toBeVisible();
  await expect(roleSelect.locator('option[value="super_admin"]')).toHaveCount(0);
});

test("Dean can add, edit and archive a record (but still cannot invite)", async ({ page }) => {
  const { accounts, departmentId } = readState();
  await signIn(page, accounts.dean);
  await expectDashboard(page, "dean");
  await expect(page.getByText("Invite Team Member")).toHaveCount(0);

  const ws = (await (await page.request.get("/api/portal?action=workspace")).json()) as {
    categories?: Array<{ id: string; view: string; scope: string; isCustom?: boolean;
      fields: Array<{ key: string; type: string; options: string[]; computed: boolean; department: boolean }> }>;
    activeCycleId?: string;
    cycles?: Array<{ id: string }>;
  };
  const cycle = ws.activeCycleId || ws.cycles?.[0]?.id;
  const cat = (ws.categories || []).find(
    (c) => c.isCustom && c.view === "records" && c.scope === "verified-department-and-category-assignment" &&
      c.fields.some((f) => !f.computed && !f.department && f.type !== "number" && f.type !== "date" && !f.options.length)
  );
  test.skip(!cat || !cycle, "No uploaded Excel worksheet to edit");
  const field = cat!.fields.find((f) => !f.computed && !f.department && f.type !== "number" && f.type !== "date" && !f.options.length)!;
  const save = (extra: Record<string, unknown>) =>
    page.request.post("/api/portal", {
      data: { action: "save", category: cat!.id, cycle, department: departmentId, ...extra },
    });

  const created = await save({ values: { [field.key]: "E2E dean entry" } });
  expect(created.status(), await created.text()).toBe(200);
  const rec = (await created.json()).data as { id: string; revision: number };

  const edited = await save({ id: rec.id, revision: rec.revision, values: { [field.key]: "E2E dean edited" } });
  expect(edited.status(), await edited.text()).toBe(200);
  const rec2 = (await edited.json()).data as { id: string; revision: number; values: Record<string, unknown> };
  expect(rec2.values[field.key]).toBe("E2E dean edited");

  const archived = await save({ id: rec.id, revision: rec2.revision, values: rec2.values, deleted: true });
  expect(archived.status(), await archived.text()).toBe(200);
});

test("Dean edits a value directly in the dashboard table and it is saved everywhere", async ({ page }) => {
  const { accounts, departmentId } = readState();
  await signIn(page, accounts.dean);
  await expectDashboard(page, "dean");
  const ws = (await (await page.request.get("/api/portal?action=workspace")).json()) as {
    categories?: Array<{ id: string; view: string; scope: string; isCustom?: boolean;
      fields: Array<{ key: string; label: string; type: string; options: string[]; computed: boolean; department: boolean }> }>;
    activeCycleId?: string;
  };
  const isText = (f: { computed: boolean; department: boolean; type: string; options: string[] }) =>
    !f.computed && !f.department && f.type !== "number" && f.type !== "date" && !f.options.length;
  const cat = (ws.categories || []).find(
    (c) => c.isCustom && c.view === "records" && c.scope === "verified-department-and-category-assignment" && c.fields.some(isText)
  );
  test.skip(!cat || !ws.activeCycleId, "No uploaded Excel worksheet to edit");
  const field = cat!.fields.find(isText)!;
  const stamp = `E2E inline ${Date.now()}`;
  const created = await page.request.post("/api/portal", {
    data: { action: "save", category: cat!.id, cycle: ws.activeCycleId, department: departmentId, values: { [field.key]: stamp } },
  });
  expect(created.status(), await created.text()).toBe(200);
  const rec = (await created.json()).data as { id: string };

  try {
    await page.goto(`/portal/${cat!.id}`);
    await page.getByPlaceholder(/Search records/i).fill(stamp);
    const cell = page.locator(`td[data-editable="true"]`, { hasText: stamp }).first();
    await expect(cell).toBeVisible({ timeout: 30_000 });
    await cell.click();
    const input = page.getByLabel(`Edit ${field.label}`);
    await expect(input).toBeVisible();
    await input.fill(`${stamp} edited`);
    await input.press("Enter");
    await expect(page.getByText(/Saved\. Every dashboard and export now shows the new value/)).toBeVisible();
    await expect(page.locator("td", { hasText: `${stamp} edited` }).first()).toBeVisible();

    // The saved record (what every dashboard and export reads) has the new value.
    const list = await page.request.get(
      `/api/portal?action=records&category=${cat!.id}&cycle=${ws.activeCycleId}&department=${departmentId}&page=0&pageSize=50&search=${encodeURIComponent(stamp)}`
    );
    const rows = ((await list.json()).data || []) as Array<{ id: string; values: Record<string, unknown> }>;
    expect(rows.find((r) => r.id === rec.id)?.values[field.key]).toBe(`${stamp} edited`);
  } finally {
    const cur = ((await (await page.request.get(
      `/api/portal?action=records&category=${cat!.id}&cycle=${ws.activeCycleId}&department=${departmentId}&page=0&pageSize=50&search=${encodeURIComponent(stamp)}`
    )).json()).data || []) as Array<{ id: string; revision: number; values: Record<string, unknown> }>;
    const r = cur.find((x) => x.id === rec.id);
    if (r) {
      await page.request.post("/api/portal", {
        data: { action: "save", category: cat!.id, cycle: ws.activeCycleId, department: departmentId, id: r.id, revision: r.revision, values: r.values, deleted: true },
      });
    }
  }
});

test("A HOD account is refused on the Super Admin login page", async ({ page }) => {
  await signIn(page, readState().accounts.department_admin, "super_admin");
  await expect(page.getByText(/Access denied/i)).toBeVisible();
  await expect(page).toHaveURL(/\/super-admin\/login/);
});

test("Signed-out visitors are sent to the login page", async ({ page }) => {
  for (const role of ROLES) {
    await page.goto(HOME_PATH[role]);
    await expect(page).toHaveURL(new RegExp(`${LOGIN_PATH[role]}`));
  }
});

test("Super Admin downloads an Excel module export", async ({ page, baseURL }) => {
  await signIn(page, readState().accounts.super_admin);
  await expectDashboard(page, "super_admin");

  const ws = await page.request.get("/api/portal?action=workspace");
  expect(ws.ok()).toBeTruthy();
  const data = (await ws.json()) as {
    modules?: Array<{ code: string }>;
    activeCycleId?: string;
  };
  const moduleCode = data.modules?.[0]?.code;
  test.skip(!moduleCode, "No uploaded Excel modules to export");

  const res = await page.request.post("/api/portal/workbook", {
    headers: { origin: new URL(baseURL!).origin },
    multipart: { operation: "export", module: moduleCode!, cycle: data.activeCycleId || "" },
  });
  expect(res.status()).toBe(200);
  const body = await res.body();
  expect(body.length).toBeGreaterThan(1000);
  // .xlsx files are ZIP archives and start with "PK".
  expect(body.subarray(0, 2).toString("latin1")).toBe("PK");
});

/** Every date on screen must read DD/MM/YYYY (two-digit day and month), never 12/7/2026. */
async function expectDayMonthYearDates(page: Page) {
  const text = await page.locator("body").innerText();
  const found = text.match(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/g) || [];
  for (const d of found) {
    const [day, month] = d.split("/");
    expect(d, `date "${d}" is not DD/MM/YYYY`).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(Number(day)).toBeLessThanOrEqual(31);
    expect(Number(month)).toBeLessThanOrEqual(12);
  }
}

function todayDDMMYYYY() {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

test.describe("Dates are shown day/month/year on every dashboard", () => {
  for (const role of ROLES) {
    test(`${role} dashboard shows DD/MM/YYYY dates`, async ({ page }) => {
      await signIn(page, readState().accounts[role]);
      await expectDashboard(page, role);
      await page.waitForLoadState("networkidle");
      await expectDayMonthYearDates(page);
    });
  }

  test("Developer All Users tab shows today's sign-in as DD/MM/YYYY", async ({ page }) => {
    const { accounts } = readState();
    await signIn(page, accounts.developer);
    await expectDashboard(page, "developer");
    await page.getByText("All Users & Logins").first().click();
    await expect(page.getByText(accounts.super_admin.email)).toBeVisible();
    await expect(page.getByText(todayDDMMYYYY()).first()).toBeVisible();
    await expectDayMonthYearDates(page);
  });
});

test.describe("College consolidated data export", () => {
  for (const role of ["super_admin", "dean"] as const) {
    test(`${role} exports one template with every department's rows in the same sheets`, async ({ page, baseURL }) => {
      await signIn(page, readState().accounts[role]);
      await expectDashboard(page, role);

      // The button opens a multi-select list of the uploaded templates.
      await page.getByRole("button", { name: /Consolidated Data Export/i }).click();
      const boxes = page.getByRole("group", { name: "Excel templates" }).getByRole("checkbox");
      expect(await boxes.count()).toBeGreaterThan(0);
      await expect(page.getByText(/Excel 1 ·/)).toBeVisible();

      const ws = (await (await page.request.get("/api/portal?action=workspace")).json()) as {
        modules?: Array<{ code: string; departmentIds?: string[] }>;
        activeCycleId?: string;
      };
      const mod = (ws.modules || []).find((m) => /^RP(_|$)/.test(m.code)) || ws.modules?.[0];
      test.skip(!mod, "No uploaded Excel modules");
      const res = await page.request.post("/api/portal/workbook", {
        headers: { origin: new URL(baseURL!).origin },
        multipart: { operation: "export-consolidated", module: mod!.code, cycle: ws.activeCycleId || "" },
      });
      expect(res.status(), (await res.body()).toString().slice(0, 200)).toBe(200);
      expect(res.headers()["content-disposition"]).toContain("College_Consolidated_");
      const body = await res.body();
      expect(body.subarray(0, 2).toString("latin1")).toBe("PK");

      // Rows of several departments must land in one sheet.
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(body as unknown as ArrayBuffer);
      let maxDepts = 0;
      wb.eachSheet((sheet) => {
        const header = sheet.getRow(4);
        let deptCol = 0;
        header.eachCell((c, col) => {
          if (!deptCol && /^department/i.test(String(c.value ?? "").trim())) deptCol = col;
        });
        if (!deptCol) return;
        const seen = new Set<string>();
        sheet.eachRow((row, n) => {
          if (n <= 4) return;
          const v = String(row.getCell(deptCol).value ?? "").trim();
          if (v && !/total|note/i.test(v)) seen.add(v.toLowerCase());
        });
        maxDepts = Math.max(maxDepts, seen.size);
      });
      expect(maxDepts).toBeGreaterThan(1);
    });
  }

  test("each Excel lists its departments, and only ticked departments are exported", async ({ page, baseURL }) => {
    await signIn(page, readState().accounts.super_admin);
    await expectDashboard(page, "super_admin");
    await page.getByRole("button", { name: /Consolidated Data Export/i }).click();
    // Clicking "N departments" under Excel 1 shows its departments with checkboxes.
    await page.getByRole("button", { name: /\d+ departments? · \d+ uploads?/ }).first().click();
    const deptList = page.getByRole("group", { name: /^Departments in / }).first();
    await expect(deptList).toBeVisible();
    expect(await deptList.getByRole("checkbox").count()).toBeGreaterThan(0);

    const ws = (await (await page.request.get("/api/portal?action=workspace")).json()) as {
      modules?: Array<{ code: string; departmentIds?: string[] }>;
      departments?: Array<{ id: string; name: string }>;
      activeCycleId?: string;
    };
    const mod = (ws.modules || []).find((m) => /^RP(_|$)/.test(m.code) && (m.departmentIds || []).length);
    test.skip(!mod, "No uploaded RP module");
    const dept = (ws.departments || []).find((d) => d.id === mod!.departmentIds![0])!;
    const ExcelJS = (await import("exceljs")).default;
    // Data rows per export: all departments vs only the ticked one.
    const dataRows = async (departments?: string) => {
      const res = await page.request.post("/api/portal/workbook", {
        headers: { origin: new URL(baseURL!).origin },
        multipart: {
          operation: "export-consolidated", module: mod!.code, cycle: ws.activeCycleId || "",
          ...(departments ? { departments } : {}),
        },
      });
      expect(res.status()).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load((await res.body()) as unknown as ArrayBuffer);
      let n = 0;
      wb.eachSheet((sheet) => {
        let deptCol = 0;
        sheet.getRow(4).eachCell((c, col) => {
          if (!deptCol && /^department/i.test(String(c.value ?? "").trim())) deptCol = col;
        });
        if (!deptCol) return;
        sheet.eachRow((row, r) => {
          const v = String(row.getCell(deptCol).value ?? "").trim();
          if (r > 4 && v && !/total|note/i.test(v)) n++;
        });
      });
      return n;
    };
    const all = await dataRows();
    const one = await dataRows(dept.id);
    expect(one).toBeGreaterThan(0);
    expect(one).toBeLessThan(all);
  });

  test("a HOD cannot use the college-wide export", async ({ page, baseURL }) => {
    await signIn(page, readState().accounts.department_admin);
    await expectDashboard(page, "department_admin");
    const res = await page.request.post("/api/portal/workbook", {
      headers: { origin: new URL(baseURL!).origin },
      multipart: { operation: "export-consolidated", module: "RP" },
    });
    expect([403, 404]).toContain(res.status());
  });
});
