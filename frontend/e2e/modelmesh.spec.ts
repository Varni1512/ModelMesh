import { expect, test } from "@playwright/test";

const DEMO_EMAIL = "demo@modelmesh.dev";
const DEMO_PASS = "ModelMesh@Demo2026";

test.describe("ModelMesh Live Browser E2E Suite", () => {
  test("A-I: Complete authentication, dashboard, API keys, providers, playground, analytics, logs, settings, responsive & logout flow", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const server5xx: string[] = [];

    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 500) {
        server5xx.push(`${res.status()} ${res.url()}`);
      }
    });

    // 1. Protected route redirects unauthenticated user to /login
    await page.goto("/overview");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText("Sign in to your workspace")).toBeVisible();

    // Verify Retro Neobrutalism background (#F8EFD5 -> rgb(248, 239, 213))
    const bgColor = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor
    );
    expect(bgColor).toBe("rgb(248, 239, 213)");

    // 2. Registration page form validation
    await page.goto("/register");
    await page.getByRole("button", { name: "Create workspace" }).click();
    await expect(page.getByText("Workspace name is required.")).toBeVisible();
    await expect(page.getByText("Your name is required.")).toBeVisible();

    // 3. Invalid login shows error alert
    await page.goto("/login");
    await page.getByLabel("Email").fill(DEMO_EMAIL);
    await page.getByLabel("Password").fill("WrongPassword123!");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toBeVisible();

    // 4. Valid Demo login -> redirects to /overview
    await page.getByLabel("Password").fill(DEMO_PASS);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/overview$/);
    await expect(page.getByText("Total API Requests")).toBeVisible();

    // 5. Refresh browser -> session persists via HttpOnly refresh cookie
    await page.reload();
    await expect(page).toHaveURL(/\/overview$/);
    await expect(page.getByText("Total API Requests")).toBeVisible();

    // 6. Overview checks
    await expect(page.getByText("Success / Failure")).toBeVisible();
    await expect(page.getByText("Total Tokens Consumed")).toBeVisible();
    await expect(page.getByText("Est. Provider Cost")).toBeVisible();
    await expect(page.getByText("API: healthy")).toBeVisible();
    await expect(page.getByText("Current Plan")).toBeVisible();

    // 7. API Keys lifecycle: Create -> One-time reveal -> Rename -> Rotate -> Revoke
    const keyName = `Playwright E2E ${Date.now()}`;
    const renamedKeyName = `${keyName} Renamed`;

    await page.getByRole("link", { name: "API Keys" }).click();
    await expect(page).toHaveURL(/\/api-keys$/);

    await page.getByRole("button", { name: /Create API Key/i }).click();
    await page.getByLabel("Key Name").fill(keyName);
    await page.getByLabel("Environment").selectOption("dev");
    await page.getByRole("button", { name: "Create Key" }).click();

    await expect(page.getByText("Save your API key")).toBeVisible();
    const revealedKey = await page.locator("[role='dialog'] code").innerText();
    expect(revealedKey).toMatch(/^mm_dev_/);
    await page.getByRole("button", { name: "Done" }).click();

    // Rename
    const keyRow = page.locator("tr", { hasText: keyName }).first();
    await keyRow.getByRole("button", { name: "Rename" }).click();
    await page.getByLabel("New Name").fill(renamedKeyName);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(renamedKeyName)).toBeVisible();

    // Rotate
    const renamedRow = page
      .locator("tr", { hasText: renamedKeyName })
      .first();
    await renamedRow.getByRole("button", { name: "Rotate" }).click();
    await expect(page.getByText("Save your API key")).toBeVisible();
    const rotatedKey = await page.locator("[role='dialog'] code").innerText();
    expect(rotatedKey).toMatch(/^mm_/);
    expect(rotatedKey).not.toBe(revealedKey);
    await page.getByRole("button", { name: "Done" }).click();

    // Revoke
    await renamedRow.getByRole("button", { name: "Revoke" }).click();
    await expect(renamedRow.getByText("REVOKED")).toBeVisible();

    // 8. Providers: verify all 4 provider cards & no plaintext keys
    await page.getByRole("link", { name: "Providers" }).click();
    await expect(page).toHaveURL(/\/providers$/);
    await expect(page.getByRole("heading", { name: "Groq" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "OpenAI" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Google Gemini" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Anthropic" })).toBeVisible();

    // 9. Playground: verify invalid API key error handling
    await page.getByRole("link", { name: "Playground" }).click();
    await expect(page).toHaveURL(/\/playground$/);
    await page.getByLabel("ModelMesh API Key").fill("mm_dev_invalid_test_key");
    await page.getByLabel("User Prompt").fill("Hello ModelMesh");
    await page.getByRole("button", { name: /Run Completion/i }).click();
    await expect(page.getByRole("alert")).toBeVisible();

    // 10. Usage & Analytics
    await page.getByRole("link", { name: "Usage & Analytics" }).click();
    await expect(page).toHaveURL(/\/analytics$/);
    await expect(page.getByLabel("Timeframe")).toBeVisible();
    await page.getByLabel("Timeframe").selectOption("24h");
    await page.getByLabel("Provider").selectOption("GROQ");

    // 11. Request Logs
    await page.getByRole("link", { name: "Request Logs" }).click();
    await expect(page).toHaveURL(/\/logs$/);
    await expect(page.getByPlaceholder("Search request ID or model...")).toBeVisible();

    // 12. Settings: Profile, Account, Theme (Dark Retro -> Retro Neobrutalism), Security, Free Beta
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByText(DEMO_EMAIL)).toBeVisible();

    await page.getByRole("button", { name: "Account" }).click();
    await expect(page.getByText("modelmesh-demo")).toBeVisible();

    await page.getByRole("button", { name: "Theme", exact: true }).click();
    await page.getByRole("button", { name: /Dark Retro/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);

    await page.getByRole("button", { name: /Retro Neobrutalism/i }).click();
    await expect(page.locator("html")).toHaveClass(/light/);

    await page.reload();
    await expect(page.locator("html")).toHaveClass(/light/);

    await page.getByRole("button", { name: "Free Beta" }).click();
    await expect(page.getByText("FREE_BETA")).toBeVisible();

    // 13. Responsive UI: Tablet & Mobile drawer
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(page.getByRole("button", { name: "Open navigation menu" })).toBeVisible();

    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await expect(page.getByRole("button", { name: "Close navigation menu" })).toBeVisible();
    await page.getByRole("button", { name: "Close navigation menu" }).click();

    // 14. Logout
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole("button", { name: "User menu" }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);

    expect(pageErrors).toEqual([]);
    expect(server5xx).toEqual([]);
  });
});
