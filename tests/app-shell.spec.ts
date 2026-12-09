import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

test("TermFleet app shell owns first paint and package metadata", async () => {
  const [indexHtml, packageJson, tauriConfig, iconRenderer, iconRegenerator, brandSvg, platformPngs] = await Promise.all([
    readFile("index.html", "utf8"),
    readFile("package.json", "utf8"),
    readFile("src-tauri/tauri.conf.json", "utf8"),
    readFile("scripts/render-icon.mjs", "utf8"),
    readFile("scripts/regenerate-icons.mjs", "utf8"),
    readFile("public/brand/termfleet-fleet-master.svg"),
    Promise.all([
      readFile("src-tauri/icons/32x32.png"),
      readFile("src-tauri/icons/64x64.png"),
      readFile("src-tauri/icons/128x128.png"),
      readFile("src-tauri/icons/128x128@2x.png"),
      readFile("src-tauri/icons/icon.png"),
    ]),
  ]);

  expect(indexHtml).toContain("<title>TermFleet</title>");
  expect(indexHtml).toContain('id="termfleet-startup"');
  expect(indexHtml).toContain('data-startup-state="starting"');
  expect(indexHtml).toContain('role="status"');
  expect(indexHtml).toContain('aria-live="polite"');
  expect(indexHtml).toContain('class="termfleet-startup__status">Starting<');
  expect(indexHtml).toContain('<div id="root" inert aria-hidden="true"></div>');
  expect(indexHtml).toContain('src="/src/main.tsx"');
  // Approved startup B3 "fleet comes online" (Noam 2026-12-09) and the fleet icon family.
  expect(indexHtml).toContain('rel="icon" type="image/svg+xml" href="/brand/boat-glyph.svg"');
  expect(indexHtml).toContain('href="/brand/favicon-32.png"');
  expect(indexHtml).toContain('href="/brand/favicon-16.png"');
  expect(indexHtml).toContain('rel="apple-touch-icon" href="/brand/apple-touch-icon.png"');
  expect(indexHtml).not.toContain("termfleet-vessel-master.svg");
  expect(indexHtml).toContain('class="tf-sea"');
  expect(indexHtml.match(/class="tf-b tf-b\d"/g)).toHaveLength(3);
  // The desktop app's CSP adds nonces to style-src, so style="" attributes are blocked
  // there (boats vanished in the installed app while every browser showed them).
  expect(indexHtml.split("<body>")[1]).not.toContain('style="');
  // Boats are vector layers so they stay sharp at any screen scale (raster ones looked pixelated).
  for (const layer of ["base", "accent", "cursor"]) {
    expect(indexHtml.match(new RegExp(`/brand/fleet/boat-${layer}\\.svg`, "g"))).toHaveLength(3);
  }
  expect(indexHtml).not.toContain(".webp");
  expect(indexHtml).toContain("@keyframes tf-glide");
  expect(indexHtml).toContain("@keyframes tf-power");
  expect(indexHtml).not.toContain("srcset=");
  expect(indexHtml).not.toContain("FlowState");
  expect(indexHtml).not.toContain("fs-loader");
  expect(indexHtml).not.toContain("logo-glitch-tomato");
  expect(indexHtml).not.toContain("index-nWG0vcwN.js");

  const brandMarkup = brandSvg.toString("utf8");
  expect(brandMarkup).toContain('viewBox="0 0 100 100"');
  expect(brandMarkup).toContain('xlink:href="data:image/png;base64,');
  expect(brandMarkup.trimEnd().endsWith("</svg>")).toBe(true);
  expect(iconRenderer).toContain('"public/brand/termfleet-fleet-master.svg"');
  expect(iconRenderer).toContain("const size = Number.parseInt");
  expect(iconRegenerator).toContain('"public/brand/app-icon-source-1024.png"');
  expect(iconRegenerator).toContain('"tauri", "icon"');
  expect(platformPngs.map((png) => png[25])).toEqual([6, 6, 6, 6, 6]);
  expect(JSON.parse(tauriConfig).bundle.icon.slice(0, 3)).toEqual([
    "icons/128x128.png",
    "icons/128x128@2x.png",
    "icons/32x32.png",
  ]);
  expect(JSON.parse(tauriConfig).app.windows[0]).toMatchObject({
    width: 1600,
    height: 1000,
    minWidth: 1400,
    minHeight: 900,
  });

  const pkg = JSON.parse(packageJson) as { name?: string; main?: string };
  expect(pkg.name).toBe("terminal-workspace-tauri");
  expect(pkg.main).toBeUndefined();
  expect(packageJson).not.toContain('"flow-state"');
  expect(packageJson).not.toContain("dist-electron/main.cjs");
});
