import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { name: "desktop-1920", width: 1920, height: 1080 },
  { name: "desktop-1440", width: 1440, height: 900 },
  { name: "desktop-1024", width: 1024, height: 768 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "mobile-390", width: 390, height: 844 },
  { name: "mobile-375", width: 375, height: 812 },
];

const PUBLIC_ROUTES = ["/", "/features", "/pricing", "/login", "/register"];
const AUTH_ROUTES = [
  "/dashboard",
  "/dashboard/tracker",
  "/dashboard/resumes",
  "/dashboard/profile",
];

test.describe("Phase 6 Responsive UI & Zero-Overflow Checks", () => {
  for (const vp of VIEWPORTS) {
    test(`no horizontal overflow or console errors on ${vp.name}`, async ({ page }) => {
      const consoleErrors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") {
          consoleErrors.push(msg.text());
        }
      });

      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const route of PUBLIC_ROUTES) {
        await page.goto(route, { waitUntil: "domcontentloaded" });
        const hasOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(hasOverflow, `Horizontal overflow on ${route} at ${vp.name}`).toBe(false);
      }

      expect(consoleErrors).toEqual([]);
    });
  }

  test("mobile navbar menu toggles open and closed cleanly", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");

    const toggleBtn = page.getByRole("button", { name: "Toggle navigation menu" });
    await expect(toggleBtn).toBeVisible();
    await toggleBtn.click();
    await expect(toggleBtn).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("link", { name: "Features" }).last()).toBeVisible();

    await toggleBtn.click();
    await expect(toggleBtn).toHaveAttribute("aria-expanded", "false");
  });

  test("authenticated dashboard, tracker, resumes, and profile have zero horizontal overflow across all 6 viewports", async ({
    page,
  }) => {
    const email = process.env.TEST_USER_A_EMAIL;
    const password = process.env.TEST_USER_A_PASSWORD;
    test.skip(!email || !password, "Requires TEST_USER_A_EMAIL and TEST_USER_A_PASSWORD");

    await page.goto("/login", { waitUntil: "networkidle" });
    await page.getByLabel(/email/i).fill(email!);
    await page.getByLabel(/password/i).fill(password!);
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    await page.waitForURL(/\/dashboard/, { timeout: 20000 });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20000 });

    for (const route of AUTH_ROUTES) {
      await page.goto(route, { waitUntil: "networkidle" });
      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        const hasOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(hasOverflow, `Horizontal overflow on ${route} at ${vp.name}`).toBe(false);
      }
    }
  });
});
