import { test, expect } from "@playwright/test";
import {
  designConstraintsPanel,
  numberField,
  constraintReadout,
  viewportBox,
  eventually,
  gotoDesignApp,
  openCoilPreview,
  coilWorkspace,
  selectDesignPanel,
} from "./helpers";

test.describe("Design constraints restructure", () => {
  test("assembly views and readouts live with their controls", async ({ page }) => {
    await gotoDesignApp(page);
    const constraints = designConstraintsPanel(page);
    const stackup = page.locator("#backplane-heading");
    await expect(constraints.getByRole("img", { name: "Three-quarter isometric view of the assembly" })).toBeVisible();
    await expect(coilWorkspace(page).getByLabel("Mover position (mm)", { exact: true })).toBeVisible();
    await selectDesignPanel(page, "Stackup");
    await expect(stackup.getByRole("img", { name: /Front-on orthographic/ })).toBeVisible();
    await selectDesignPanel(page, "Routing");
    await expect(page.getByRole("heading", { name: "Design reflection", exact: true })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Design dimensions", exact: true })).toHaveCount(0);
    await expect(constraints.getByRole("img", { name: /Per-phase holding force/ })).toHaveCount(0);
    await expect(constraints.getByText("Band margin", { exact: true })).toBeVisible();

    const inline = coilWorkspace(page);
    await expect(inline.getByRole("group", { name: "Coil terminal markers" })).toBeVisible();
    await openCoilPreview(page);
    await expect(coilWorkspace(page).getByRole("group", { name: "Coil terminal markers" })).toBeVisible();
    const dock = page.getByRole("region", { name: "Simulation results", exact: true });
    await dock.getByRole("tab", { name: "Force", exact: true }).click();
    await expect(dock.getByRole("img", { name: "Thrust sweep plot", exact: true })).toBeVisible();
  });

  test("desired center-to-center travel is set in the Design constraints box", async ({
    page,
  }) => {
    await gotoDesignApp(page);

    const travelInput = numberField(page, "Desired travel (center-to-center)");
    await expect(travelInput).toBeVisible();
    // It lives inside the Design constraints box (right column), not the left
    // reflection column.
    await expect(
      designConstraintsPanel(page).getByLabel("Desired travel (center-to-center)"),
    ).toBeVisible();

    // The old left-column "Driving parameters" box is gone.
    await expect(
      page.locator("section[aria-labelledby='driving-parameters-heading']"),
    ).toHaveCount(0);

    // The board is a result: whole braid periods cover the mover (70.5 mm)
    // plus the travel, so it changes in steps and never falls short.
    await expect(constraintReadout(page, "Board length")).toHaveText("155.5 mm");
    await expect(constraintReadout(page, "Available travel")).toHaveText("85.0 mm");
    await travelInput.fill("100");
    await expect(constraintReadout(page, "Board length")).toHaveText("179.5 mm");
    await expect(constraintReadout(page, "Available travel")).toHaveText("109.0 mm");
  }, { tag: ["@constraints", "@desktop"] });

  test("trace width can be overridden; PCB thickness and air gap live in Stackup", async ({
    page,
  }) => {
    await gotoDesignApp(page);

    // Travel geometry stays in constraints; vertical geometry lives in Stackup.
    await expect(page.locator("details", { hasText: "General" })).toHaveCount(0);

    const driver = designConstraintsPanel(page);
    await expect(driver).toBeVisible();
    const width = numberField(page, "Active trace width (mm)");
    const automatic = driver.getByRole("button", { name: "Use automatic width" });
    await expect(width).toHaveValue("15");
    await expect(driver.getByText("Automatic: 1.5 × magnet width")).toBeVisible();
    await expect(automatic).toHaveCount(0);
    await width.fill("22");
    await width.blur();
    await expect(driver.getByText("Set by you")).toBeVisible();
    await automatic.click();
    await expect(width).toHaveValue("15");
    await expect(automatic).toHaveCount(0);
    await expect(numberField(page, "PCB thickness (mm)")).toHaveCount(0);
    await expect(numberField(page, "Air gap (mm)")).toHaveCount(0);
    await expect(driver.getByLabel("Active trace width (mm)")).toBeVisible();
    await expect(driver.getByLabel("PCB thickness (mm)")).toHaveCount(0);
    await expect(driver.getByLabel("Air gap (mm)")).toHaveCount(0);
    await selectDesignPanel(page, "Stackup");
    const stackup = page.locator("#backplane-heading");
    await expect(stackup.getByLabel("PCB thickness (mm)")).toBeVisible();
    await expect(stackup.getByLabel("Air gap (mm)")).toBeVisible();

    // The active-area controls now live inside Routing; vertical controls stay in Stackup.
    await expect(numberField(page, "PCB thickness (mm)")).toBeEnabled();
    await expect(numberField(page, "Air gap (mm)")).toBeEnabled();
    await selectDesignPanel(page, "Routing");
    const traces = page.locator("#topology-board-heading");
    await expect(traces).toBeVisible();
    expect(
      await traces.locator("input, select").evaluateAll(
        (els) => els.filter((el) => {
          const label = (el as HTMLInputElement).ariaLabel ?? "";
          return label.toLowerCase().includes("active trace width");
        }).length,
      ),
    ).toBe(1);

    // The old Stackup box is gone.
    await expect(
      page.locator("details", { hasText: "Stackup" }),
    ).toHaveCount(0);

    // Section navigation lives in the drawer; position stays over the canvas.
    await expect(
      page.getByRole("toolbar", { name: "Design side tools" }).getByRole("button", { name: "Magnets", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Traces", exact: true }),
    ).toHaveCount(0);
    await openCoilPreview(page);
    await expect(coilWorkspace(page).getByRole("slider", { name: "Mover position slider (mm)" })).toBeVisible();
    await selectDesignPanel(page, "Routing");
    await expect(numberField(page, "Active trace width (mm)")).toBeEnabled();
  }, { tag: ["@constraints", "@desktop"] });

  test("routing source shares an unboxed heading row with its dropdown", async ({
    page,
  }) => {
    await gotoDesignApp(page);
    await selectDesignPanel(page, "Routing");

    // No nested bordered section for routing parameters; they are part of the
    // combined Topology & Board panel.
    await expect(
      page.locator("section[aria-labelledby='routing-source-heading']"),
    ).toHaveCount(0);

    // The heading exists unboxed.
    const heading = page.locator("label[for='routing-pattern']");
    await expect(heading).toBeVisible();

    // The pattern dropdown shares the title row: vertically centred against
    // the heading (same row, not a line above it), and it hangs LEFT —
    // starting immediately after the title.
    const select = page.locator("#routing-pattern");
    await expect(select).toBeVisible();
    const h = await viewportBox(heading);
    const s = await viewportBox(select);
    expect(h).not.toBeNull();
    expect(s).not.toBeNull();
    const hCenter = h!.y + h!.h / 2;
    const sCenter = s!.y + s!.h / 2;
    expect(Math.abs(sCenter - hCenter)).toBeLessThanOrEqual(2);
    expect(s!.x).toBeGreaterThanOrEqual(h!.x + h!.w - 2);
  }, { tag: ["@constraints", "@desktop"] });

  test("drive and force targets share the workspace panel in both workflows", async ({ page }) => {
    await gotoDesignApp(page);

    await expect(
      coilWorkspace(page).getByRole("dialog", { name: "Drive & force targets", exact: true }),
    ).toHaveCount(0);
    for (const workflow of ["Move & power", "Force"]) {
      await page.getByRole("tab", { name: workflow, exact: true }).click();
      await selectDesignPanel(page, "Drive & force targets");
      const targets = coilWorkspace(page).getByRole("dialog", { name: "Drive & force targets", exact: true });
      await expect(targets.getByRole("spinbutton", { name: "Phase current (A)", exact: true })).toBeVisible();
      await expect(targets.getByRole("spinbutton", { name: "Continuous target force (N)", exact: true })).toBeVisible();
    }
  }, { tag: ["@constraints", "@desktop"] });
});
