import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 1440, height: 920 },
  launchOptions: {
    executablePath: "/usr/bin/chromium",
    args: ["--disable-crash-reporter", "--disable-crashpad", "--disable-gpu"],
  },
});

declare global {
  interface Window {
    __termfleetStartupCalls?: string[];
    __releaseWorkspaceLayout?: () => void;
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    let releaseWorkspaceLayout: (() => void) | undefined;
    const workspaceLayout = new Promise<null>((resolve) => {
      releaseWorkspaceLayout = () => resolve(null);
    });
    const calls: string[] = [];

    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      value: {
        invoke: async (command: string) => {
          calls.push(command);
          if (command === "workspace_layout_load") return workspaceLayout;
          if (command === "workspace_persisted_sessions") return [];
          if (command.includes("list") || command.includes("statuses")) return [];
          return null;
        },
        transformCallback: () => 1,
        unregisterCallback: () => {},
      },
    });

    window.__termfleetStartupCalls = calls;
    window.__releaseWorkspaceLayout = () => releaseWorkspaceLayout?.();
  });
});

test("startup screen holds the app until workspace restoration is painted", async ({ page }, testInfo) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });

  const startup = page.locator("#termfleet-startup");
  const root = page.locator("#root");

  await expect(startup).toBeVisible();
  await expect(startup).toHaveAttribute("data-startup-state", "restoring");
  await expect(startup.getByText("Restoring workspace")).toHaveCSS("opacity", "1");
  await expect(root).toHaveAttribute("inert", "");
  await expect(root).toHaveAttribute("aria-hidden", "true");
  await expect(startup.locator(".termfleet-startup__rule")).toHaveCount(0);

  // B3 "fleet comes online": three boats glide in once, then bob forever on a drifting sea.
  const motionContract = await startup.evaluate((element) => {
    const anim = (selector: string) => {
      const node = element.querySelector(selector);
      const style = node ? getComputedStyle(node) : null;
      return { name: style?.animationName ?? "", iterations: style?.animationIterationCount ?? "" };
    };
    return {
      lockup: anim(".termfleet-startup__lockup"),
      boat: anim(".tf-b"),
      bob: anim(".tf-bob"),
      sea: anim(".tf-sea path"),
      cursor: anim(".tf-cur"),
      letter: anim(".termfleet-startup__letter"),
    };
  });
  expect(motionContract.lockup.name).toBe("none");
  expect(motionContract.boat).toEqual({ name: "tf-glide", iterations: "1" });
  expect(motionContract.bob).toEqual({ name: "tf-bob", iterations: "infinite" });
  expect(motionContract.sea).toEqual({ name: "tf-drift", iterations: "infinite" });
  expect(motionContract.cursor).toEqual({ name: "tf-blink", iterations: "infinite" });
  expect(motionContract.letter).toEqual({ name: "tf-letter", iterations: "1" });

  const startupScreenshot = "/tmp/termfleet-startup-final.png";
  await page.waitForTimeout(900);
  await page.screenshot({ path: startupScreenshot });
  await testInfo.attach("startup screen", {
    path: startupScreenshot,
    contentType: "image/png",
  });

  const callsBeforeReady = await page.evaluate(() => window.__termfleetStartupCalls ?? []);
  expect(callsBeforeReady).not.toContain("daemon_ensure_session");
  expect(callsBeforeReady).not.toContain("pty_spawn");

  await page.evaluate(() => window.__releaseWorkspaceLayout?.());

  await expect(startup).toBeHidden();
  await expect(root).not.toHaveAttribute("inert", "");
  await expect(root).not.toHaveAttribute("aria-hidden", "true");
  await expect(page.locator(".app-layout")).toBeVisible();
});

test("reduced motion keeps the startup mark still", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });

  await expect(page.locator("#termfleet-startup")).toHaveAttribute(
    "data-startup-state",
    "restoring",
  );

  const animations = await page.locator("#termfleet-startup").evaluate((element) =>
    element
      .getAnimations({ subtree: true })
      .filter((animation) => animation.playState === "running")
      .map((animation) => animation.effect?.getTiming().iterations),
  );
  expect(animations).toEqual([]);
});

test("startup animation brings the fleet online, then the wordmark", async ({ page }, testInfo) => {
  await page.goto("http://127.0.0.1:5177/", { waitUntil: "domcontentloaded" });

  const startup = page.locator("#termfleet-startup");
  await expect(startup).toHaveAttribute("data-startup-state", "restoring");
  await expect(startup.locator(".tf-b")).toHaveCount(3);
  await expect(startup.locator(".tf-sea")).toHaveCount(1);

  const letters = startup.locator(".termfleet-startup__letter");
  await expect(letters).toHaveCount(9);
  await expect(startup.locator(".termfleet-startup__name")).toHaveAttribute("aria-label", "TermFleet");
  await expect(startup.locator(".termfleet-startup__letter.is-fleet")).toHaveCount(5);

  const seek = async (time: number) =>
    startup.evaluate((element, currentTime) => {
      element.getAnimations({ subtree: true }).forEach((animation) => {
        animation.pause();
        animation.currentTime = currentTime;
      });
    }, time);
  const visibleLetters = () =>
    letters.evaluateAll((elements) => elements.filter((element) => Number(getComputedStyle(element).opacity) > 0.5).length);

  for (const [name, time] of [["arrive", 500], ["online", 2100], ["wordmark", 3200]] as const) {
    await seek(time);
    const path = testInfo.outputPath(`startup-${name}.png`);
    await page.screenshot({ path });
    await testInfo.attach(`startup ${name}`, { path, contentType: "image/png" });
  }

  await seek(500);
  expect(await visibleLetters()).toBe(0);
  await seek(3200);
  expect(await visibleLetters()).toBe(9);

  // Every boat, the sea and the wordmark stay inside the viewport (nothing cropped).
  const viewport = page.viewportSize()!;
  const boxes = await startup.evaluate((element) =>
    [".tf-b", ".tf-sea", ".termfleet-startup__name", ".termfleet-startup__status"].flatMap((selector) =>
      [...element.querySelectorAll(selector)].map((node) => {
        const rect = node.getBoundingClientRect();
        return { selector, top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right };
      }),
    ),
  );
  for (const box of boxes) {
    expect(box.top, box.selector).toBeGreaterThanOrEqual(0);
    expect(box.left, box.selector).toBeGreaterThanOrEqual(0);
    expect(box.bottom, box.selector).toBeLessThanOrEqual(viewport.height);
    expect(box.right, box.selector).toBeLessThanOrEqual(viewport.width);
  }
});
