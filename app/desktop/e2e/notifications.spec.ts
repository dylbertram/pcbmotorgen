import { expect, test, type Locator, type Page } from "@playwright/test";
import { gotoDesignApp } from "./helpers";
import { installFileActionMenu } from "./project-menu-helpers";

/** macOS close/minimize/zoom traffic-light region at top-left of the window. */
const WINDOW_BUTTONS = { x: 0, y: 0, width: 95, height: 40 };

async function expectClearOfWindowButtons(locator: Locator) {
  const box = (await locator.boundingBox())!;
  expect(box).not.toBeNull();
  const overlaps = box.x < WINDOW_BUTTONS.x + WINDOW_BUTTONS.width
    && box.x + box.width > WINDOW_BUTTONS.x
    && box.y < WINDOW_BUTTONS.y + WINDOW_BUTTONS.height
    && box.y + box.height > WINDOW_BUTTONS.y;
  expect(overlaps, `Expected ${JSON.stringify(box)} to stay clear of top-left window buttons`).toBe(false);
}

test.describe("project notifications", () => {
  test.beforeEach(async ({ page }) => {
    await installFileActionMenu(page);
    await page.route("**/src/lib/files.ts", route => route.fulfill({
      contentType: "application/javascript",
      body: `export async function saveTextToFile() {
        if (window.__exportError) throw new Error('Folder is not writable');
        return window.__exportPath ?? '/exports/coils.dxf';
      }`,
    }));
    await gotoDesignApp(page);
    await page.mouse.move(0, 0);
    await page.clock.install();
    // Freeze time so the real seconds spent on assertions never count toward
    // the 4 s timeout; tests advance it explicitly with runFor.
    await page.clock.pauseAt(Date.now() + 1000);
  });

  async function exportDxf(page: Page) {
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-file-action", { detail: "exportDxf" })));
  }

  test("temporary notifications float without shifting content and expire", async ({ page }) => {
    const before = await page.getByRole("navigation", { name: "Open files", exact: true }).boundingBox();
    await exportDxf(page);
    const notification = page.getByRole("status", { name: "Project notification" });
    await expect(notification).toContainText("Exported DXF to /exports/coils.dxf.");
    await expect(notification).toHaveCSS("position", "fixed");
    expect(await page.getByRole("navigation", { name: "Open files", exact: true }).boundingBox()).toEqual(before);
    await page.clock.runFor(3999);
    await expect(notification).toBeVisible();
    await page.clock.runFor(1);
    await expect(notification).toHaveCount(0);
  });

  test("hover and keyboard focus pause timeout, replacement resets it, dismissal is optional", async ({ page }) => {
    await exportDxf(page);
    const notification = page.getByRole("status", { name: "Project notification" });
    await expect(notification).toBeVisible();
    await notification.hover();
    await page.clock.runFor(5000);
    await expect(notification).toBeVisible();
    await page.mouse.move(0, 0);
    await notification.getByRole("button", { name: "Dismiss notification" }).focus();
    await page.clock.runFor(5000);
    await expect(notification).toBeVisible();
    await page.getByRole("navigation", { name: "Open files", exact: true }).getByRole("tab").first().focus();
    await page.clock.runFor(3000);
    await page.evaluate(() => (window as any).__exportPath = "/exports/another.dxf");
    await exportDxf(page);
    await expect(notification).toContainText("another.dxf");
    await page.clock.runFor(3000);
    await expect(notification).toBeVisible();
    await notification.getByRole("button", { name: "Dismiss notification" }).click();
    await expect(notification).toHaveCount(0);
    await page.clock.runFor(5000);
    await expect(notification).toHaveCount(0);
  });

  test("errors remain visible rather than timing out", async ({ page }) => {
    await page.evaluate(() => (window as any).__exportError = true);
    await exportDxf(page);
    await expect(page.getByText("DXF export failed: Folder is not writable")).toBeVisible();
    await page.clock.runFor(10000);
    await expect(page.getByText("DXF export failed: Folder is not writable")).toBeVisible();
    await expect(page.getByRole("status", { name: "Project notification" })).toHaveCount(0);
  });
});

test.describe("updates popup and workspace messages", () => {
  async function installUpdaterMock(page: Page) {
    await page.route(/\/@tauri-apps_plugin-updater\.js(?:\?.*)?$/, route => route.fulfill({
      contentType: "application/javascript",
      body: `export async function check() {
        window.__updateChecks = (window.__updateChecks || 0) + 1;
        const step = (window.__updateQueue || []).shift();
        if (!step) return null;
        if (step.pending) {
          return new Promise((resolve, reject) => {
            window.__resolveCheck = resolve;
            window.__rejectCheck = reject;
          });
        }
        if (step.error) throw new Error(step.error);
        if (!step.version) return null;
        return {
          currentVersion: step.currentVersion || '0.1.0',
          version: step.version,
          async download() {
            window.__downloaded = (window.__downloaded || 0) + 1;
            if (step.downloadError) throw new Error(step.downloadError);
          },
          async install() {
            window.__installed = (window.__installed || 0) + 1;
            if (step.installError) throw new Error(step.installError);
          },
          async close() {
            window.__closedHandles = (window.__closedHandles || 0) + 1;
          },
        };
      }`,
    }));
  }

  test("update check runs in a popup across all states without touching the top bar", async ({ page }) => {
    await installFileActionMenu(page);
    await installUpdaterMock(page);
    await gotoDesignApp(page);

    const nav = page.getByRole("navigation", { name: "Open files", exact: true });
    const navBefore = (await nav.boundingBox())!;
    expect(navBefore.y).toBe(0);

    // 1. Checking -> closed while checking must not reopen or leave checks stuck.
    await page.evaluate(() => { (window as any).__updateQueue = [{ pending: true }, {}]; });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-file-action", { detail: "checkUpdates" })));
    const dialog = page.getByRole("dialog", { name: "Software update", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Checking for updates…");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    await expectClearOfWindowButtons(dialog);
    expect((await nav.boundingBox())!.y).toBe(0);

    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeHidden();
    await page.evaluate(() => {
      (window as any).__resolveCheck({
        currentVersion: "0.1.0",
        version: "0.2.0",
        async download() {},
        async install() {},
        async close() { (window as any).__closedHandles = ((window as any).__closedHandles || 0) + 1; },
      });
    });
    await page.waitForTimeout(100);
    await expect(dialog).toBeHidden();
    expect(await page.evaluate(() => (window as any).__closedHandles)).toBe(1);

    // 2. Up to date inside popup (not in top bar).
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-file-action", { detail: "checkUpdates" })));
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("pcbmotorgen is up to date.");
    await expectClearOfWindowButtons(dialog);
    expect((await nav.boundingBox())!.y).toBe(0);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeHidden();

    // 3. Failed state with reason and retry -> available -> install (with unsaved check).
    await page.evaluate(() => {
      (window as any).__updateQueue = [
        { error: "Update server unreachable" },
        { currentVersion: "0.1.0", version: "0.2.0" },
      ];
    });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-file-action", { detail: "checkUpdates" })));
    await expect(dialog.getByRole("alert")).toContainText("Update failed: Update server unreachable");
    await dialog.getByRole("button", { name: "Try again", exact: true }).click();

    await expect(dialog).toContainText("0.2.0");
    await expect(dialog).toContainText("0.1.0");
    await expect(dialog).toContainText("The installer may close the app.");
    await dialog.getByRole("button", { name: "Download and install", exact: true }).click();

    // Untitled motor triggers unsaved-changes confirmation before install.
    const unsavedDialog = page.getByRole("dialog", { name: "Save changes?", exact: true });
    await expect(unsavedDialog).toBeVisible();
    await expect(unsavedDialog).toContainText("Unsaved changes in Untitled project and 1 file.");
    await unsavedDialog.getByRole("button", { name: "Discard", exact: true }).click();

    await expect(dialog).toContainText("Installed pcbmotorgen 0.2.0. Quit and reopen the app to use it.");
    await expectClearOfWindowButtons(dialog);
    expect((await nav.boundingBox())!.y).toBe(0);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeHidden();
  });

  test("workspace errors and notices stay clear of top-left window buttons and never push the tab bar down", async ({ page }) => {
    await installFileActionMenu(page);
    await page.route(/\/src\/lib\/ipc\/project\.ts(?:\?t=\d+)?$/, route => route.fulfill({
      contentType: "application/javascript",
      body: `export * from '/src/lib/ipc/project.ts?original';
        export async function pickWorkspaceSavePath() { return '/workspace/project.pmproj'; }
        export async function pickProjectSavePath() { return '/workspace/coil.pmmotor'; }
        export async function resolveDocumentPath(path) { return path; }
        export async function saveProject(path) {
          return { path, versions: [{ id: 1, description: '', created_at_unix_ms: 1, last_edited_at_unix_ms: 1 }], active_version_id: 1, format_version: 2, saved_at_unix_ms: 1 };
        }
        export async function saveWorkspace() {}`,
    }));

    // Empty workspace: workspace.error must stay clear of top-left buttons and header stays at y = 0.
    await page.goto("/");
    const header = page.locator("header").first();
    expect((await header.boundingBox())!.y).toBe(0);
    await page.getByRole("button", { name: "Open…", exact: true }).click();
    const errorAlert = page.getByRole("alert", { name: "Workspace error", exact: true });
    await expect(errorAlert).toBeVisible();
    await expect(errorAlert).toContainText("Opening files requires the desktop app.");
    await expectClearOfWindowButtons(errorAlert);
    expect((await header.boundingBox())!.y).toBe(0);
    await errorAlert.getByRole("button", { name: "Dismiss", exact: true }).click();
    await expect(errorAlert).toHaveCount(0);

    // Open motor file: workspace.notice (floating ProjectNotification) and workspace.error keep tab bar at y = 0.
    await page.getByRole("button", { name: "New coil file", exact: true }).first().click();
    await page.getByRole("dialog", { name: "New coil file", exact: true }).getByRole("button", { name: /^Motor coil/ }).click();
    const nav = page.getByRole("navigation", { name: "Open files", exact: true });
    await expect(nav).toBeVisible();
    expect((await nav.boundingBox())!.y).toBe(0);

    await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-file-action", { detail: "saveWorkspace" })));
    const notice = page.getByRole("status", { name: "Project notification" }).filter({ hasText: "Saved project.pmproj." });
    await expect(notice).toBeVisible();
    await expectClearOfWindowButtons(notice);
    expect((await nav.boundingBox())!.y).toBe(0);

    await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-file-action", { detail: "open" })));
    await expect(errorAlert).toBeVisible();
    await expectClearOfWindowButtons(errorAlert);
    expect((await nav.boundingBox())!.y).toBe(0);
    await errorAlert.getByRole("button", { name: "Dismiss", exact: true }).click();
    await expect(errorAlert).toHaveCount(0);
  });

  test("multi-line workspace error stacks cleanly below workspace and document notices without overlap", async ({ page }) => {
    await installFileActionMenu(page);
    await page.route("**/src/lib/files.ts", route => route.fulfill({
      contentType: "application/javascript",
      body: `export async function saveTextToFile() { return '/exports/motor-coil.dxf'; }`,
    }));
    await page.route(/\/src\/lib\/ipc\/project\.ts(?:\?t=\d+)?$/, route => route.fulfill({
      contentType: "application/javascript",
      body: `export * from '/src/lib/ipc/project.ts?original';
        export async function pickWorkspaceSavePath() { return '/workspace/project.pmproj'; }
        export async function pickProjectSavePath() { return '/workspace/coil.pmmotor'; }
        export async function resolveDocumentPath(path) { return path; }
        export async function saveProject(path) {
          return { path, versions: [{ id: 1, description: '', created_at_unix_ms: 1, last_edited_at_unix_ms: 1 }], active_version_id: 1, format_version: 2, saved_at_unix_ms: 1 };
        }
        export async function saveWorkspace() {}
        export async function pickProjectOpenPath() {
          throw new Error('Could not open /Users/designer/very/long/project/directory/path/that/wraps/across/multiple/lines/motor-assembly.pmproj: permission denied by operating system.');
        }`,
    }));

    await gotoDesignApp(page);
    const errorAlert = page.getByRole("alert", { name: "Workspace error", exact: true });
    const wsNotice = page.getByRole("status", { name: "Project notification" }).filter({ hasText: "Saved project.pmproj." });
    const docNotice = page.getByRole("status", { name: "Project notification" }).filter({ hasText: "Exported DXF to /exports/motor-coil.dxf." });

    await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-file-action", { detail: "saveWorkspace" })));
    await expect(wsNotice).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-file-action", { detail: "exportDxf" })));
    await expect(docNotice).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("test-file-action", { detail: "open" })));
    await expect(errorAlert).toBeVisible();
    await expect(wsNotice).toBeVisible();
    await expect(docNotice).toBeVisible();

    await expect.poll(async () => {
      const [errBox, wsBox, docBox] = await Promise.all([
        errorAlert.boundingBox(),
        wsNotice.boundingBox(),
        docNotice.boundingBox(),
      ]);
      if (!errBox || !wsBox || !docBox) return false;
      return wsBox.y + wsBox.height <= errBox.y && docBox.y + docBox.height <= wsBox.y;
    }).toBe(true);

    await expectClearOfWindowButtons(errorAlert);
    await expectClearOfWindowButtons(wsNotice);
    await expectClearOfWindowButtons(docNotice);
  });
});
