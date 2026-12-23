import { expect, test } from "@playwright/test";

test.describe("ModelMesh Live Dual-Mode E2E Suite", () => {
  test("Complete registration, mode selection, API key permissions, Managed/BYOK switch, analytics, docs, responsive & logout", async ({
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

    const unique = Date.now();
    const email = `e2e-${unique}@modelmesh.test`;

    // 1. Unauthenticated redirect -> /login
    await page.goto("/api-keys");
    await expect(page).toHaveURL(/\/login$/);

    // 2. Register new account -> redirects to /select-mode
    await page.goto("/register");
    await page.getByLabel("Workspace Name").fill(`E2E Workspace ${unique}`);
    await page.getByLabel("Full Name").fill("E2E Tester");
    await page.getByLabel("Work Email").fill(email);
    await page.getByLabel("Password").fill("Str0ngP@ssword2026!");
    await page.getByRole("button", { name: "Create workspace" }).click();

    await expect(page).toHaveURL(/\/select-mode$/);
    await expect(
      page.getByText("Choose how you want to use ModelMesh")
    ).toBeVisible();

    // 3. Select Managed Mode -> redirects to /api-keys
    await page.getByRole("button", { name: /Continue with Admin's API/i }).click();
    await expect(page).toHaveURL(/\/api-keys$/);
    await expect(page.getByText("Managed Free Beta Quota")).toBeVisible();

    // Simplified sidebar in Managed mode: 3 items only (no Provider Settings)
    await expect(page.getByRole("link", { name: "API Key Creation" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Usage & Analytics" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Documentation" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Provider Settings" })
    ).toHaveCount(0);

    // 4. Reload browser -> session and MANAGED mode persist
    await page.reload();
    await expect(page).toHaveURL(/\/api-keys$/);
    await expect(page.getByText("Managed Free Beta Quota")).toBeVisible();

    // 5. Create scoped API key -> reveal once -> edit -> rotate -> revoke
    await page.getByRole("button", { name: /Create API Key/i }).click();
    await page.getByLabel("API Key Name").fill("My E2E App");
    const firstCheckbox = page.locator("[role='dialog'] input[type='checkbox']").first();
    await firstCheckbox.check();
    await page.getByRole("button", { name: "Create Key" }).click();

    await expect(page.getByText("Save your ModelMesh API key")).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();

    const row = page.locator("tr", { hasText: "My E2E App" }).first();
    await row.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("API Key Name").fill("My E2E App Updated");
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByText("My E2E App Updated")).toBeVisible();

    const updatedRow = page.locator("tr", { hasText: "My E2E App Updated" }).first();
    await updatedRow.getByRole("button", { name: "Rotate" }).click();
    await expect(page.getByText("Save your ModelMesh API key")).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();

    await updatedRow.getByRole("button", { name: "Revoke" }).click();
    await expect(updatedRow.getByText("REVOKED")).toBeVisible();

    // 6. Usage & Analytics
    await page.getByRole("link", { name: "Usage & Analytics" }).click();
    await expect(page).toHaveURL(/\/analytics$/);
    await expect(page.getByText("Managed Free Beta Quota (24-Hour Window)")).toBeVisible();

    // 7. Documentation
    await page.getByRole("link", { name: "Documentation", exact: true }).click();
    await expect(page).toHaveURL(/\/docs$/);
    await expect(page.getByText("1. Introduction & How ModelMesh Works")).toBeVisible();

    // 8. Switch to BYOK mode in Settings -> Provider Settings appears
    await page.getByRole("button", { name: "User menu" }).click();
    await page.getByRole("button", { name: /Account & Settings/i }).click();
    await expect(page).toHaveURL(/\/settings$/);

    await page
      .getByRole("button", { name: /Use My Own API Keys \(BYOK\)/i })
      .click();
    await expect(page.getByText("Switched workspace mode to BYOK.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Provider Settings" })).toBeVisible();

    await page.getByRole("link", { name: "Provider Settings" }).click();
    await expect(page).toHaveURL(/\/providers$/);
    await expect(page.getByRole("heading", { name: "Groq" })).toBeVisible();

    // 9. Mobile responsive drawer + logout
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await expect(page.getByRole("button", { name: "Close navigation menu" })).toBeVisible();
    await page.getByRole("button", { name: "Close navigation menu" }).click();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole("button", { name: "User menu" }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);

    expect(pageErrors).toEqual([]);
    expect(server5xx).toEqual([]);
  });
});
