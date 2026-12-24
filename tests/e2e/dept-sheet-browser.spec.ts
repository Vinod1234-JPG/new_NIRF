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

    const picker = page.getByRole("group", { name: "Select department" });
    await picker.getByRole("button", { name: "CSE", exact: true }).click();
    await expect(picker.getByRole("button", { name: "CSE", exact: true })).toHaveAttribute("aria-pressed", "true");

    const moduleBtn = page.getByRole("button", { name: /TLR_CSE/ }).first();
    await moduleBtn.click();
    await expect(page.getByText("Sheets inside TLR_CSE")).toBeVisible();
    const sheet = page.getByRole("link", { name: /SS UG-PG Data/ }).first();
    await expect(sheet).toBeVisible();
    await page.screenshot({ path: `test-results/dept-sheet-browser-${role}.png`, fullPage: false });
    await sheet.click();
    await expect(page).toHaveURL(/\/workbooks\/TLR_CSE\?category=/);
  });
}
