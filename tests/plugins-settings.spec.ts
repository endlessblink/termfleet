import { expect, test } from "@playwright/test";

const APP_URL = "http://127.0.0.1:5177/";

test("settings modal has categorized tabs, toggles add-ons, hides rail icons, falls back when map is off, and persists across reload", async ({
  page,
}) => {
  await page.goto(APP_URL, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    localStorage.removeItem("termfleet.plugins.v1");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");

  const rail = page
    .getByRole("complementary", { name: "Workspace sidebar" })
    .getByRole("navigation", { name: "Operations rail" });

  // Core + default-enabled view plugins are visible in rail; duplicate Drawing board icon is gone.
  await expect(rail.getByRole("button", { name: "Sessions" })).toBeVisible();
  await expect(rail.getByRole("button", { name: "Map" })).toBeVisible();
  await expect(rail.getByRole("button", { name: "Git work monitor" })).toBeVisible();
  await expect(rail.getByRole("button", { name: "Tasks" })).toBeVisible();
  await expect(rail.getByRole("button", { name: "Drawing board" })).toHaveCount(0);

  // Open Settings modal from the gear button in the header
  const settingsBtn = page.getByRole("button", { name: "Settings" });
  await expect(settingsBtn).toBeVisible();
  await settingsBtn.click();

  const dialog = page.getByTestId("settings-modal");
  await expect(dialog).toBeVisible();

  // Verify all 4 category tabs exist and can be switched
  for (const tabId of ["addons", "general", "terminal", "shortcuts"]) {
    await expect(dialog.getByTestId(`settings-tab-${tabId}`)).toBeVisible();
  }
  await dialog.getByTestId("settings-tab-general").click();
  await expect(dialog.getByText("Preview URL")).toBeVisible();
  await dialog.getByTestId("settings-tab-terminal").click();
  await expect(dialog.getByText("Native GPU")).toBeVisible();
  await dialog.getByTestId("settings-tab-shortcuts").click();
  await expect(dialog.getByText("Ctrl + ,")).toBeVisible();
  await dialog.getByTestId("settings-tab-addons").click();

  // All 6 built-in add-ons are listed inside Add-ons tab
  for (const id of ["map", "master-plan", "agent-providers", "git-monitor", "termcontrol", "quests"]) {
    await expect(dialog.getByTestId(`plugin-row-${id}`)).toBeVisible();
  }

  // Toggle git-monitor OFF -> Git icon disappears from rail
  await dialog.getByTestId("plugin-row-git-monitor").getByRole("switch").click();
  await expect(rail.getByRole("button", { name: "Git work monitor" })).toHaveCount(0);

  // Toggle master-plan OFF -> Tasks icon disappears from rail
  await dialog.getByTestId("plugin-row-master-plan").getByRole("switch").first().click();
  await expect(rail.getByRole("button", { name: "Tasks" })).toHaveCount(0);

  // Toggle termcontrol ON -> Agents icon appears in rail
  const tcSwitch = dialog.getByTestId("plugin-row-termcontrol").getByRole("switch");
  if ((await tcSwitch.getAttribute("aria-checked")) === "false") {
    await tcSwitch.click();
  }
  await expect(rail.getByRole("button", { name: "Agents" })).toBeVisible();

  // Toggle map OFF -> Map icon disappears AND stage falls back to normal terminal view (.terminal-area)
  await dialog.getByTestId("plugin-row-map").getByRole("switch").click();
  await expect(rail.getByRole("button", { name: "Map" })).toHaveCount(0);

  // Close modal and verify fallback to terminal surface
  await dialog.getByRole("button", { name: "סגור הגדרות" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("[data-magic-canvas-shell]")).toHaveCount(0);
  await expect(page.locator(".terminal-area")).toBeVisible();

  // Reload and verify plugin preferences persisted in localStorage
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle");
  await expect(rail.getByRole("button", { name: "Map" })).toHaveCount(0);
  await expect(rail.getByRole("button", { name: "Git work monitor" })).toHaveCount(0);
  await expect(rail.getByRole("button", { name: "Tasks" })).toHaveCount(0);
  await expect(rail.getByRole("button", { name: "Agents" })).toBeVisible();
  await expect(page.locator(".terminal-area")).toBeVisible();

  // Re-enable map and verify Map returns cleanly
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByTestId("plugin-row-map").getByRole("switch").click();
  await expect(rail.getByRole("button", { name: "Map" })).toBeVisible();
});
