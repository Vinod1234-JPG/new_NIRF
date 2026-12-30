import { test, expect } from "@playwright/test";
import { HOME_PATH, LOGIN_PATH, readState, type E2ERole } from "./fixtures";

for (const role of ["dean", "super_admin"] as E2ERole[]) {
  test(`${role}: pick a department, open an Excel, see its sheets`, async ({ page }) => {
    const account = readState().accounts[role];
    const checked = page.waitForResponse((r) => r.url().includes("/api/portal?action=session") && r.status() === 200);
    await page.goto(LOGIN_PATH[role]);
    await checked;
    await page.locator(`#email-${role}`).fill(account.email);
    await page.locator(`#password-${role}`).fill(account.password);
    await page.locator('form button[type="submit"]').last().click();
    await expect(page).toHaveURL(new RegExp(`${HOME_PATH[role]}(\\?.*)?$`));

    // The Excel list moved to the Excel & Database Manager page (Reporting & Audit menu).
    await page.getByRole("link", { name: /Excel & Database Manager/ }).first().click();
    await expect(page).toHaveURL(/\/excel-manager/);

    // Department buttons were removed (owner request); the department comes from the top-bar selector.
    await expect(page.getByRole("group", { name: "Select department" })).toHaveCount(0);
    const deptSelect = page.locator("header select").filter({ has: page.locator("option", { hasText: /^CSE/ }) }).first();
    const cseValue = await deptSelect.locator("option", { hasText: /^CSE/ }).first().getAttribute("value");
    await deptSelect.selectOption(cseValue || "");

    await page.getByRole("button", { name: /Show sheets/ }).first().click();
    await expect(page.getByText("Sheets inside TLR_CSE")).toBeVisible();
    const sheet = page.getByRole("link", { name: /SS UG-PG Data/ }).first();
    await expect(sheet).toBeVisible();
    await page.screenshot({ path: `test-results/dept-sheet-browser-${role}.png`, fullPage: false });
    await sheet.click();
    await expect(page).toHaveURL(/\/workbooks\/TLR_CSE\?category=.*only=1/);
    // Only the chosen sheet is shown, with a way back to all sheets.
    await expect(page.getByRole("tab")).toHaveCount(1);
    await expect(page.getByRole("tab")).toContainText("SS UG-PG Data");
    await expect(page.getByRole("link", { name: /Show all sheets in TLR_CSE/ })).toBeVisible();
    await page.screenshot({ path: `test-results/only-sheet-${role}.png`, fullPage: false });

    // Switch to another sheet: still only one sheet shown.
    await page.getByLabel("Choose a sheet in TLR_CSE").selectOption({ label: "SS PhD Data" });
    await expect(page).toHaveURL(/only=1/);
    await expect(page.getByRole("tab")).toHaveCount(1);
    await expect(page.getByRole("tab")).toContainText("SS PhD Data");

    // From the full module page, clicking a sheet tab also shows only that sheet.
    await page.getByRole("link", { name: /Show all sheets in TLR_CSE/ }).click();
    await expect(page).not.toHaveURL(/only=1/);
    await expect.poll(() => page.getByRole("tab").count()).toBeGreaterThan(1);
    await page.getByRole("tab", { name: /SS UG-PG Data/ }).click();
    await expect(page).toHaveURL(/only=1/);
    await expect(page.getByRole("tab")).toHaveCount(1);
  });
}
