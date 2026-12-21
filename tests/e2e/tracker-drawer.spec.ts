import { expect, test } from "@playwright/test";

const TEST_EMAIL = process.env.TEST_USER_A_EMAIL;
const TEST_PASSWORD = process.env.TEST_USER_A_PASSWORD;

test.describe("Phase 6B Tracker Detail Drawer", () => {
  test.skip(
    !TEST_EMAIL || !TEST_PASSWORD,
    "Requires TEST_USER_A_EMAIL and TEST_USER_A_PASSWORD to run authenticated drawer checks"
  );

  test("opens detail drawer, manages notes & reminders, and fits mobile viewport", async ({
    page,
  }) => {
    await page.goto("/login", { waitUntil: "networkidle" });
    await page.getByLabel(/email/i).fill(TEST_EMAIL!);
    await page.getByLabel(/password/i).fill(TEST_PASSWORD!);
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    await page.waitForURL(/\/dashboard/, { timeout: 20000 });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20000 });

    const initialAppsPromise = page.waitForResponse(
      (res) => res.url().includes("/api/applications") && res.request().method() === "GET"
    );
    await page.goto("/dashboard/tracker", { waitUntil: "domcontentloaded" });
    await initialAppsPromise;
    await expect(page.getByRole("heading", { name: "Application Tracker" })).toBeVisible({
      timeout: 20000,
    });

    const uniqueCompany = `Phase6B-Co-${Date.now()}`;
    const uniqueTitle = "Staff TypeScript Engineer";

    await page.getByPlaceholder("Company", { exact: true }).fill(uniqueCompany);
    await page.getByPlaceholder("Job Title", { exact: true }).fill(uniqueTitle);
    await page.getByRole("button", { name: /add application/i }).click();

    await expect(page.getByText(uniqueCompany)).toBeVisible({ timeout: 15000 });

    const appRow = page
      .locator("div.space-y-3 > div.rounded-xl", { hasText: uniqueCompany })
      .first();

    try {
      const detailResPromise = page.waitForResponse(
        (res) =>
          /\/api\/applications\/[0-9a-f-]+$/i.test(res.url()) &&
          res.request().method() === "GET",
        { timeout: 35000 }
      );
      await appRow.getByRole("button", { name: `View details for ${uniqueTitle}` }).click();
      const detailRes = await detailResPromise;
      expect(detailRes.status()).toBe(200);

      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(uniqueCompany)).toBeVisible({ timeout: 10000 });

      // Notes CRUD
      await dialog.getByRole("tab", { name: /notes/i }).click();
      await dialog.getByLabel("Add Note").fill("Recruiter outreach scheduled");
      await dialog.getByRole("button", { name: /add note/i }).click();
      await expect(dialog.getByText("Recruiter outreach scheduled")).toBeVisible({
        timeout: 10000,
      });

      await dialog.getByRole("button", { name: "Edit note" }).first().click();
      await dialog.locator("textarea").last().fill("Recruiter outreach completed");
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(dialog.getByText("Recruiter outreach completed")).toBeVisible({
        timeout: 10000,
      });

      await dialog.getByRole("button", { name: "Delete note" }).first().click();
      await expect(dialog.getByText("No notes yet")).toBeVisible({ timeout: 10000 });

      // Reminders CRUD
      await dialog.getByRole("tab", { name: /reminders/i }).click();
      await dialog.getByLabel("Title").fill("Follow up with team");
      await dialog.getByLabel(/due date/i).fill("2026-12-28T10:30");
      await dialog.getByRole("button", { name: /add reminder/i }).click();
      await expect(dialog.getByText("Follow up with team")).toBeVisible({ timeout: 10000 });

      await dialog.getByRole("button", { name: "Mark reminder complete" }).first().click();
      await expect(dialog.getByRole("button", { name: "Mark reminder incomplete" })).toBeVisible({
        timeout: 10000,
      });

      await dialog.getByRole("button", { name: "Delete reminder" }).first().click();
      await expect(dialog.getByText("No reminders scheduled")).toBeVisible({ timeout: 10000 });

      // Mobile responsiveness check with drawer open
      await page.setViewportSize({ width: 375, height: 812 });
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(hasOverflow).toBe(false);

      await dialog.getByRole("button", { name: "Close application drawer" }).click();
      await expect(dialog).toBeHidden();
    } finally {
      // Clean up temporary test application(s) created by Phase 6B drawer runs
      const closeBtn = page.getByRole("button", { name: "Close application drawer" });
      if (await closeBtn.isVisible().catch(() => false)) {
        await closeBtn.click();
      }
      const tempRows = page.locator("div.space-y-3 > div.rounded-xl", { hasText: "Phase6B-Co-" });
      const count = await tempRows.count().catch(() => 0);
      for (let i = 0; i < count; i++) {
        const deleteBtn = tempRows.first().getByRole("button", { name: "Delete application" }).first();
        if (await deleteBtn.isVisible().catch(() => false)) {
          const delPromise = page.waitForResponse(
            (res) =>
              /\/api\/applications\/[0-9a-f-]+$/i.test(res.url()) &&
              res.request().method() === "DELETE",
            { timeout: 15000 }
          );
          await deleteBtn.click();
          await delPromise.catch(() => null);
        }
      }
    }
  });
});
