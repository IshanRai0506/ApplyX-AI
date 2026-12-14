import { expect, test } from "@playwright/test";

test.describe("ApplyX AI Public Marketing, SEO & Auth Protection", () => {
  test("homepage renders headline, CTAs, and dashboard preview", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Apply Smarter");
    await expect(page.getByRole("link", { name: "Get Started Free" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Explore Features" })).toBeVisible();
  });

  test("public marketing pages load with valid headings", async ({ page }) => {
    test.setTimeout(60_000);
    for (const path of ["/features", "/how-it-works", "/pricing", "/about", "/faq", "/contact", "/privacy", "/terms"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    }
  });

  test("login and register pages render accessible forms", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();

    await page.goto("/register");
    await expect(page.getByLabel("Full Name")).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByRole("button", { name: "Create Account" })).toBeVisible();

    await page.goto("/forgot-password");
    await expect(page.getByLabel("Email")).toBeVisible();
  });

  test("rapidly clicking login submit under slow network sends only one auth request", async ({ page }) => {
    let authCalls = 0;
    await page.route("**/auth/v1/token**", async (route) => {
      authCalls++;
      await new Promise((r) => setTimeout(r, 450));
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ error: "invalid_grant", error_description: "Invalid login credentials" }),
      });
    });

    await page.goto("/login");
    await page.getByLabel("Email").fill("slowtest@example.com");
    await page.getByLabel("Password").fill("wrongpassword123");

    const submitBtn = page.getByRole("button", { name: "Sign In" });
    await submitBtn.dblclick();
    await expect(page.getByRole("alert")).toBeVisible();
    expect(authCalls).toBeLessThanOrEqual(1);
  });

  test("rapidly clicking register submit under slow network sends only one signup request", async ({ page }) => {
    let signupCalls = 0;
    await page.route("**/auth/v1/signup**", async (route) => {
      signupCalls++;
      await new Promise((r) => setTimeout(r, 450));
      await route.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify({ error: "user_already_exists", msg: "User already registered" }),
      });
    });

    await page.goto("/register");
    await page.getByLabel("Full Name").fill("Alex Morgan");
    await page.getByLabel("Email").fill("existing@example.com");
    await page.getByLabel("Password (min 8 characters)").fill("password123");

    const submitBtn = page.getByRole("button", { name: "Create Account" });
    await submitBtn.dblclick();
    await expect(page.getByRole("alert")).toBeVisible();
    expect(signupCalls).toBeLessThanOrEqual(1);
  });

  test("reopening root page and opening multiple tabs preserves unauthenticated CTA and auth redirects", async ({ context }) => {
    const page1 = await context.newPage();
    const page2 = await context.newPage();

    await page1.goto("/");
    await expect(page1.getByRole("link", { name: "Log In" }).first()).toBeVisible();
    await expect(page1.getByRole("link", { name: "Get Started Free" }).first()).toBeVisible();

    await page2.goto("/dashboard/jobs");
    await expect(page2).toHaveURL(/\/login\?next=%2Fdashboard%2Fjobs/);

    await page1.close();
    await page2.close();
  });

  test("protected dashboard and onboarding routes redirect unauthenticated users to /login", async ({ page }) => {
    for (const protectedPath of [
      "/dashboard",
      "/dashboard/jobs",
      "/dashboard/one-click-apply",
      "/dashboard/tracker",
      "/dashboard/interviews",
      "/onboarding",
    ]) {
      await page.goto(protectedPath);
      await expect(page).toHaveURL(/\/login/);
      const url = new URL(page.url());
      expect(url.searchParams.get("next")).toBe(protectedPath);
    }
  });

  test("robots.txt disallows private dashboard and api routes", async ({ request }) => {
    const res = await request.get("/robots.txt");
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toContain("Disallow: /dashboard");
    expect(body).toContain("Disallow: /api");
  });

  test("sitemap.xml lists public marketing pages", async ({ request }) => {
    const res = await request.get("/sitemap.xml");
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toContain("/features");
    expect(body).toContain("/pricing");
  });

  test("unauthenticated requests to protected APIs return 401", async ({ request }) => {
    for (const endpoint of [
      "/api/profile",
      "/api/resumes",
      "/api/jobs",
      "/api/applications",
      "/api/interviews",
      "/api/discovery/status",
    ]) {
      const res = await request.get(endpoint);
      expect(res.status(), `Expected 401 on ${endpoint}`).toBe(401);
    }

    const postEndpoints = [
      "/api/one-click-apply/prepare",
      "/api/discovery/refresh",
      "/api/ai/tailor-resume",
    ];
    for (const endpoint of postEndpoints) {
      const res = await request.post(endpoint, { data: {} });
      expect(res.status(), `Expected 401 on POST ${endpoint}`).toBe(401);
    }
  });

  test("cron endpoint rejects unauthenticated calls", async ({ request }) => {
    const res = await request.get("/api/cron/daily-discovery");
    expect([401, 503]).toContain(res.status());
  });

  test("health endpoint reports service status without exposing secrets", async ({ request }) => {
    const res = await request.get("/api/health");
    expect(res.status()).toBe(200);
    const data = await res.json();
    expect(data.status).toBe("ok");
    expect(data.services).toBeDefined();
    const raw = JSON.stringify(data);
    expect(raw).not.toContain("sk-");
    expect(raw).not.toContain("postgresql://");
  });
});
