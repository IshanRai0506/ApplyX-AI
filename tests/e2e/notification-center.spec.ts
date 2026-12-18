import { expect, test } from "@playwright/test";

const TEST_EMAIL = process.env.TEST_USER_A_EMAIL;
const TEST_PASSWORD = process.env.TEST_USER_A_PASSWORD;

test.describe("Phase 6C Global Notification Center", () => {
  test.skip(
    !TEST_EMAIL || !TEST_PASSWORD,
    "Requires TEST_USER_A_EMAIL and TEST_USER_A_PASSWORD to run authenticated notification checks"
  );

  test("displays unread badge, marks notifications read, and fits mobile viewport", async ({
    page,
  }) => {
    let items = [
      {
        id: "notification:11111111-1111-4111-8111-111111111111",
        recordId: "11111111-1111-4111-8111-111111111111",
        type: "NOTIFICATION",
        title: "Daily discovery finished",
        message: "4 new backend roles matched your profile.",
        read: false,
        jobId: null,
        applicationId: null,
        href: "/dashboard/jobs",
        timestamp: new Date().toISOString(),
      },
    ];

    await page.route("**/api/notifications", async (route) => {
      const req = route.request();
      if (req.method() === "GET") {
        const unreadCount = items.filter((i) => !i.read).length;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            items,
            unreadCount,
            overdueReminderCount: 0,
            upcomingReminderCount: 0,
          }),
        });
        return;
      }
      if (req.method() === "PATCH") {
        items = items.map((i) => ({ ...i, read: true }));
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ markedAll: true, updatedCount: 1 }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/login", { waitUntil: "networkidle" });
    await page.getByLabel(/email/i).fill(TEST_EMAIL!);
    await page.getByLabel(/password/i).fill(TEST_PASSWORD!);
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    await page.waitForURL(/\/dashboard/, { timeout: 20000 });

    const bell = page.getByRole("button", { name: "Open notifications" });
    await expect(bell).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId("notification-unread-badge")).toHaveText("1");

    await bell.click();
    const panel = page.getByRole("dialog", { name: "Notification Center" });
    await expect(panel).toBeVisible();
    await expect(panel.getByText("Daily discovery finished")).toBeVisible();

    await page.goto("/dashboard/tracker", { waitUntil: "networkidle" });
    await page.setViewportSize({ width: 375, height: 812 });

    const mobileBell = page.getByRole("button", { name: "Open notifications" });
    await expect(mobileBell).toBeVisible();
    await mobileBell.click();
    await expect(panel).toBeVisible();

    const panelBox = await panel.boundingBox();
    expect(panelBox).not.toBeNull();
    expect(panelBox!.x).toBeGreaterThanOrEqual(0);
    expect(panelBox!.x + panelBox!.width).toBeLessThanOrEqual(375);

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(hasOverflow).toBe(false);

    // Mark notification read
    await panel.getByRole("button", { name: "Mark notification as read" }).click();
    await expect(page.getByTestId("notification-unread-badge")).toBeHidden({ timeout: 10000 });

    // Close via Escape
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });

  test("navigates from a live application reminder to the tracker detail drawer", async ({
    page,
  }) => {
    await page.goto("/login", { waitUntil: "networkidle" });
    await page.getByLabel(/email/i).fill(TEST_EMAIL!);
    await page.getByLabel(/password/i).fill(TEST_PASSWORD!);
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    await page.waitForURL(/\/dashboard/, { timeout: 20000 });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20000 });

    const company = `Phase6C-Notif-${Date.now()}`;
    const jobTitle = "Platform Reliability Engineer";

    // Create temporary application + upcoming reminder via authenticated browser context
    const createdApp = await page.evaluate(
      async ({ companyName, title }) => {
        const res = await fetch("/api/applications", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ company: companyName, jobTitle: title }),
        });
        return res.json();
      },
      { companyName: company, title: jobTitle }
    );
    const appId: string = createdApp.application.id;

    try {
      const dueAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const remTitle = `Follow up ${company}`;
      const remRes = await page.evaluate(
        async ({ applicationId, title, due }) => {
          const res = await fetch("/api/reminders", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ applicationId, title, dueAt: due }),
          });
          return res.status;
        },
        { applicationId: appId, title: remTitle, due: dueAt }
      );
      expect(remRes).toBe(201);

      const bell = page.getByRole("button", { name: "Open notifications" });
      await bell.click();

      const panel = page.getByRole("dialog", { name: "Notification Center" });
      await expect(panel).toBeVisible();
      await panel.getByRole("button", { name: "Refresh notifications" }).click();

      const reminderLink = panel.getByRole("link", { name: new RegExp(remTitle) });
      await expect(reminderLink).toBeVisible({ timeout: 15000 });
      await reminderLink.click();

      await page.waitForURL(new RegExp(`/dashboard/tracker\\?applicationId=${appId}`), {
        timeout: 20000,
      });

      const drawer = page.getByRole("dialog");
      await expect(drawer).toBeVisible({ timeout: 20000 });
      await expect(drawer.getByText(company)).toBeVisible({ timeout: 20000 });
    } finally {
      await page.evaluate(async (id) => {
        await fetch(`/api/applications/${id}`, { method: "DELETE" });
      }, appId);
    }
  });
});
