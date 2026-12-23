import { expect, test, type Locator } from "@playwright/test";
import { coilWorkspace, gotoDesignApp, selectDesignPanel } from "./helpers";
import { installViewMenu, nativeViewAction, viewMenuSnapshot } from "./view-menu-helpers";

interface Box { name: string; top: number; left: number; right: number; height: number }

/** Boxes drawn around every number, menu and text control inside `root`. */
async function controls(root: Locator): Promise<Box[]> {
  return root.evaluate((element) =>
    [...element.querySelectorAll<HTMLElement>('input[type="number"], select, button[aria-haspopup="listbox"]')]
      .filter((control) => control.offsetWidth > 0)
      .map((control) => {
        let box = control;
        // A number input can sit inside the bordered box that also holds its unit.
        while (parseFloat(getComputedStyle(box).borderTopWidth) === 0 && box.parentElement) box = box.parentElement;
        const { top, left, right, height } = box.getBoundingClientRect();
        return { name: control.getAttribute("aria-label") ?? control.id, top, left, right, height };
      }));
}

const spread = (values: number[]) => Math.max(...values) - Math.min(...values);

test("number fields in a design panel share one column and one height", async ({ page }) => {
  await gotoDesignApp(page);
  for (const panel of ["Stackup", "Routing", "Magnets", "Drive & force targets"]) {
    await selectDesignPanel(page, panel);
    const boxes = await controls(coilWorkspace(page).locator("#design-settings-scroll"));
    expect(boxes.length, panel).toBeGreaterThan(1);
    const detail = `${panel}: ${JSON.stringify(boxes)}`;
    // A row may hold two controls; the last one in each row ends at the shared edge.
    const rowEnds = boxes.filter((box) => !boxes.some((other) => Math.abs(other.top - box.top) <= 1 && other.right > box.right + 1));
    expect(spread(rowEnds.map((box) => box.right)), detail).toBeLessThanOrEqual(1);
    expect(spread(boxes.map((box) => box.height)), detail).toBeLessThanOrEqual(1);
    // Menus may be wider than numbers; numbers all start at the same place.
    const numbers = boxes.filter((box) => /count|width|gap|thickness|size|pitch|mm\)|\(/i.test(box.name) && !/material|weight|basis|source|grade|layer count/i.test(box.name));
    expect(spread(numbers.map((box) => box.left)), detail).toBeLessThanOrEqual(1);
  }
});

test("design panels have no text smaller than 11 px", async ({ page }) => {
  await gotoDesignApp(page);
  for (const panel of ["Stackup", "Routing", "Magnets", "Drive & force targets"]) {
    await selectDesignPanel(page, panel);
    const small = await coilWorkspace(page).locator("#design-settings-scroll").evaluate((root) =>
      [...root.querySelectorAll<HTMLElement>("*")]
        .filter((el) => !el.closest("svg, .katex, sup, sub") && el.offsetWidth > 0
          && [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
          && parseFloat(getComputedStyle(el).fontSize) < 11)
        .map((el) => el.textContent?.trim()));
    expect(small, panel).toEqual([]);
  }
});

test("zoom buttons stay clear of the position card in a narrow window", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await gotoDesignApp(page);
  await selectDesignPanel(page, "Routing");
  const card = (await coilWorkspace(page).getByRole("group", { name: "Position bar mode", exact: true }).locator("..").boundingBox())!;
  const zoom = (await coilWorkspace(page).getByRole("group", { name: "Zoom controls", exact: true }).boundingBox())!;
  const apart = card.x + card.width <= zoom.x || zoom.x + zoom.width <= card.x || card.y + card.height <= zoom.y || zoom.y + zoom.height <= card.y;
  expect(apart, JSON.stringify({ card, zoom })).toBe(true);
});

/** Drawing labels under 10 px on screen, after any SVG scaling. */
function smallDrawingLabels(root: Locator): Promise<string[]> {
  return root.evaluate((element) =>
    [...element.querySelectorAll<SVGTextElement>("svg text")]
      .filter((text) => text.getBoundingClientRect().width > 0)
      .map((text) => {
        const scale = text.getScreenCTM()!;
        return { label: text.textContent?.trim(), px: parseFloat(getComputedStyle(text).fontSize) * Math.hypot(scale.b, scale.d) };
      })
      .filter(({ px }) => px < 9.95)
      .map(({ label, px }) => `${label}: ${px.toFixed(1)} px`));
}

test("labels in design drawings stay readable", async ({ page }) => {
  await gotoDesignApp(page);
  for (const panel of ["Stackup", "Routing", "Magnets"]) {
    await selectDesignPanel(page, panel);
    expect(await smallDrawingLabels(coilWorkspace(page).locator("#design-settings-scroll")), panel).toEqual([]);
  }
});

test("phase waveform labels stay readable", async ({ page }) => {
  await installViewMenu(page);
  await gotoDesignApp(page);
  await expect.poll(async () => (await viewMenuSnapshot(page))?.items.find((item) => item.id === "view:waveform")?.enabled).toBe(true);
  await nativeViewAction(page, "view:waveform");
  const chart = page.getByRole("dialog", { name: "Phase waveform", exact: true });
  await expect(chart).toBeVisible();
  expect(await smallDrawingLabels(chart)).toEqual([]);
});

test("field settings menus show their whole choice", async ({ page }) => {
  await gotoDesignApp(page);
  await coilWorkspace(page).getByRole("button", { name: "Field and loss settings", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Field and loss settings", exact: true });
  await expect(panel.getByRole("combobox", { name: "Magnetic field source", exact: true })).toBeVisible();
  const cut = await panel.evaluate((root) => {
    const canvas = document.createElement("canvas").getContext("2d")!;
    return [...root.querySelectorAll("select")].flatMap((select) => {
      const style = getComputedStyle(select);
      canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const room = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return [...select.options].filter((option) => canvas.measureText(option.label).width > room).map((option) => `${select.ariaLabel}: ${option.label}`);
    });
  });
  expect(cut).toEqual([]);
});
