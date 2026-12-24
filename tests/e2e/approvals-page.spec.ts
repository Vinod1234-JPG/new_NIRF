import { test, expect } from "@playwright/test";
import { HOME_PATH, LOGIN_PATH, readState, type E2ERole } from "./fixtures";

const QUEUE_TITLE: Record<string, RegExp> = {
  faculty: /Faculty|Returned|Approval/i,
  coordinator: /Coordinator Approval Queue/i,
  department_admin: /HOD Approval Queue/i,
  dean: /Dean Approval Queue/i,
  super_admin: /Super Admin/i,
  developer: /Super Admin/i,
};

for (const role of ["faculty", "coordinator", "department_admin", "dean", "super_admin", "developer"] as E2ERole[]) {
  test(`${role}: left menu opens Approvals & Queries`, async ({ page }) => {
    const account = readState().accounts[role];
    const checked = page.waitForResponse((r) => r.url().includes("/api/portal?action=session") && r.status() === 200);
    await page.goto(LOGIN_PATH[role]);
    await checked;
    await page.locator(`#email-${role}`).fill(account.email);
    await page.locator(`#password-${role}`).fill(account.password);
    await page.locator('form button[type="submit"]').last().click();
    await expect(page).toHaveURL(new RegExp(`${HOME_PATH[role]}(\\?.*)?$`));

    await page.getByRole("link", { name: /Approvals & Queries/ }).first().click();
    await expect(page).toHaveURL(/\/approvals$/);
    await expect(page.getByRole("heading", { name: "Approvals & Queries" })).toBeVisible();
    await expect(page.getByText(QUEUE_TITLE[role]).first()).toBeVisible();
    await page.screenshot({ path: `test-results/approvals-${role}.png` });
  });
}
