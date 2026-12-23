import { test, expect } from "@playwright/test";
import { gotoDesignApp, selectDesignPanel, openCoilPreview, openPcbLayers } from "./helpers";

for (const width of [1280, 390]) test(`Stackup copper weights seed custom layers and retain values at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 });
  await gotoDesignApp(page);
  await expect(page.getByTestId("coil-top").locator("canvas")).toBeVisible();
  await selectDesignPanel(page, "Stackup");
  const stackup = page.getByRole("dialog", { name: "Stackup", exact: true });
  const board = stackup.getByRole("region", { name: "PCB layers", exact: true });
  const backplane = stackup.getByRole("region", { name: "Backplane", exact: true });
  const outer = board.getByRole("combobox", { name: "Outer layer copper weight", exact: true });
  const inner = board.getByRole("combobox", { name: "Inner layer copper weight", exact: true });
  await backplane.getByRole("button", { name: "Add layer", exact: true }).click();
  const material = backplane.getByRole("combobox", { name: "Layer 1 material", exact: true });
  await material.selectOption("flex_ferrite");
  const housing = backplane.getByRole("combobox", { name: "Housing material", exact: true });
  await housing.selectOption("aluminum6061");
  const diagram = stackup.getByRole("img", { name: /orthographic Y–Z cross-section/ });
  const gap = async (upper: string, lower: string) => {
    const upperRect = diagram.locator(`[data-stack-part="${upper}"]`);
    const lowerRect = diagram.locator(`[data-stack-part="${lower}"]`);
    return Number(await lowerRect.getAttribute("y"))
      - Number(await upperRect.getAttribute("y"))
      - Number(await upperRect.getAttribute("height"));
  };
  await expect.poll(() => gap("magnet", "pcb")).toBeGreaterThan(0);
  await expect.poll(() => gap("layer-0", "housing")).toBeGreaterThan(0);
  await expect(diagram.locator("rect")).toHaveCount(4);
  await expect(board.getByRole("combobox", { name: /material/ })).toHaveCount(0);
  await expect(outer.locator("option")).toHaveText(["0.5 oz", "1 oz", "2 oz", "3 oz"]);
  await outer.selectOption("2"); await inner.selectOption("0.5");
  const illustratedCopper = stackup.locator("[data-pcb-copper-layer]");
  await expect(illustratedCopper).toHaveCount(4);
  const illustratedWidth = async (layer: number) => Number(await illustratedCopper.nth(layer - 1).getAttribute("stroke-width"));
  await expect.poll(async () => await illustratedWidth(1) / await illustratedWidth(2)).toBeCloseTo(4);
  await page.screenshot({ path: info.outputPath(`stackup-copper-${width}.png`) });
  await openPcbLayers(page);
  await board.getByRole("checkbox", { name: "Define each layer thickness", exact: true }).check();
  await expect(outer).toHaveCount(0); await expect(inner).toHaveCount(0);
  await expect(illustratedCopper).toHaveCount(4);
  await expect(material).toHaveValue("flex_ferrite");
  await expect(housing).toHaveValue("aluminum6061");
  for (const [layer, thickness] of [[1, "70"], [2, "17.5"], [3, "17.5"], [4, "70"]] as const) {
    await expect(board.getByRole("spinbutton", { name: `Layer ${layer} copper thickness (µm)`, exact: true })).toHaveValue(thickness);
  }
  const copper = stackup.getByRole("spinbutton", { name: "Layer 2 copper thickness (µm)", exact: true });
  await copper.fill("25"); await copper.press("Enter");
  await selectDesignPanel(page, "Routing");
  const routing = page.getByRole("dialog", { name: "Routing", exact: true });
  const plating = routing.getByRole("spinbutton", { name: "Via plating thickness (µm)", exact: true });
  await plating.fill("40"); await plating.press("Enter");
  await plating.scrollIntoViewIfNeeded();
  await expect(routing.getByRole("combobox", { name: /layer copper weight/ })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath(`routing-vias-${width}.png`) });
  await selectDesignPanel(page, "Stackup");
  await expect(copper).toHaveValue("25");
  await expect(outer).toHaveCount(0); await expect(inner).toHaveCount(0);
  await board.getByRole("checkbox", { name: "Define each layer thickness", exact: true }).uncheck();
  await expect(outer).toBeEnabled(); await expect(inner).toBeEnabled();
  await expect(outer).toHaveValue("2"); await expect(inner).toHaveValue("0.5");
  await selectDesignPanel(page, "Routing"); await expect(plating).toHaveValue("40");
});

test("custom copper and dielectric thicknesses set the physical layer centers and board total", async ({ page }, info) => {
  await gotoDesignApp(page);
  await selectDesignPanel(page,"Stackup");
  const board = page.getByRole("region", { name: "PCB layers", exact: true });
  const thickness = board.getByRole("spinbutton", { name: "PCB thickness (mm)", exact: true });
  const pcbSlab = page.locator('[data-stack-part="pcb"]');
  const originalHeight = (await pcbSlab.getAttribute("height"))!;
  await thickness.fill("2");
  await thickness.press("Period");
  await thickness.press("5");
  await expect(thickness).toHaveValue("2.5");
  await expect(pcbSlab).toHaveAttribute("height", originalHeight);
  await thickness.press("Tab");
  await expect(pcbSlab).not.toHaveAttribute("height", originalHeight);
  const committedHeight = (await pcbSlab.getAttribute("height"))!;
  await thickness.fill("0");
  await thickness.press("Enter");
  await expect(thickness).toHaveAttribute("aria-invalid", "true");
  await expect(pcbSlab).toHaveAttribute("height", committedHeight);
  await thickness.press("Tab");
  await expect(thickness).toHaveValue("2.5");
  await thickness.fill("0.8");
  await expect(pcbSlab).toHaveAttribute("height", committedHeight);
  await thickness.press("Enter");
  await expect(pcbSlab).not.toHaveAttribute("height", committedHeight);
  await openPcbLayers(page);
  await page.getByRole("checkbox", {name:"Define each layer thickness",exact:true}).check();
  for (const [i,value] of [[1,"35"],[2,"18"],[3,"70"],[4,"35"]] as const) {
    const field=page.getByRole("spinbutton",{name:`Layer ${i} copper thickness (µm)`,exact:true});
    await field.fill(value); await field.press("Enter");
  }
  for (const [i,value] of [[1,"0.1"],[2,"0.4"],[3,"0.142"]] as const) {
    const field=page.getByRole("spinbutton",{name:`Dielectric ${i} thickness (mm)`,exact:true});
    await field.fill(value); await field.press("Enter");
  }
  await expect(page.getByLabel("PCB thickness (mm)",{exact:true})).toHaveText("0.8 mm");
  await openCoilPreview(page);
  await page.getByRole("button",{name:"3D fields and heat",exact:true}).click();
  const viewer=page.getByTestId("coil-iso");
  await expect(viewer.locator("canvas")).toBeVisible();
  await expect.poll(async()=>JSON.parse((await viewer.getAttribute("data-layer-z-mm"))!)[2]).toBeCloseTo(-.588,10);
  const heights=JSON.parse((await viewer.getAttribute("data-layer-z-mm"))!);
  [-.0175,-.144,-.588,-.7825].forEach((z,i)=>expect(heights[i]).toBeCloseTo(z,10));
  await page.screenshot({path:info.outputPath("custom-pcb-stackup.png")});
  await selectDesignPanel(page,"Stackup");
  await page.getByRole("checkbox",{name:"Define each layer thickness",exact:true}).uncheck();
  await expect(page.getByRole("spinbutton",{name:"PCB thickness (mm)",exact:true})).toHaveValue("0.8");
});

test("layer-count changes report a custom-stack mismatch until explicitly reset",async({page})=>{
  await gotoDesignApp(page);
  await selectDesignPanel(page,"Stackup");
  await openPcbLayers(page);
  await page.getByRole("checkbox",{name:"Define each layer thickness",exact:true}).check();
  await selectDesignPanel(page,"Routing");
  await page.getByRole("button",{name:"Copper layer count",exact:true}).click();
  await page.getByRole("option",{name:"6",exact:true}).click();
  await selectDesignPanel(page,"Stackup");
  await expect(page.getByRole("alert").filter({hasText:"6 copper layers"})).toBeVisible();
  await page.getByRole("button",{name:"Reset for 6 layers",exact:true}).click();
  await expect(page.getByRole("spinbutton",{name:"Layer 6 copper thickness (µm)",exact:true})).toBeVisible();
  await expect(page.getByRole("alert").filter({hasText:"6 copper layers"})).toHaveCount(0);
});

test("layer thickness checkbox stays off when the board is thinner than its copper", async ({ page }) => {
  await gotoDesignApp(page);
  await selectDesignPanel(page, "Stackup");
  const board = page.getByRole("region", { name: "PCB layers", exact: true });
  await board.getByRole("spinbutton", { name: "PCB thickness (mm)", exact: true }).fill("0.1");
  await board.getByRole("spinbutton", { name: "PCB thickness (mm)", exact: true }).press("Enter");
  const define = board.getByRole("checkbox", { name: "Define each layer thickness", exact: true });
  await openPcbLayers(page);
  await define.click();
  await expect(board.getByRole("alert")).toContainText("must exceed the combined copper thickness");
  await expect(define).not.toBeChecked();
});
