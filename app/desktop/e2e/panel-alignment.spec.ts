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

test("magnets panel fits above the fold at 1280x800 without clipping", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoDesignApp(page);
  await selectDesignPanel(page, "Magnets");
  const metrics = await coilWorkspace(page).locator("#design-settings-scroll").evaluate((root) => {
    const vp = root.querySelector<HTMLElement>("[data-scroll-area-viewport]")!;
    const svg = root.querySelector<SVGSVGElement>('#magnets-heading svg[role="img"]')!;
    const lastText = [...svg.querySelectorAll("text")].at(-1)!;
    return {
      overflowY: vp.scrollHeight - vp.clientHeight,
      lastTextBottom: lastText.getBoundingClientRect().bottom,
      vpBottom: vp.getBoundingClientRect().bottom,
    };
  });
  expect(metrics.overflowY, JSON.stringify(metrics)).toBeLessThanOrEqual(0);
  expect(metrics.lastTextBottom, JSON.stringify(metrics)).toBeLessThanOrEqual(metrics.vpBottom + 0.5);

  const thickness = page.getByRole("spinbutton", { name: "Z thickness (mm), magnetization axis", exact: true });
  await thickness.fill("20");
  await thickness.press("Enter");
  const tall = await coilWorkspace(page).locator('#magnets-heading svg[role="img"]').evaluate((svg) => {
    const svgRect = svg.getBoundingClientRect();
    const solids = [...svg.querySelectorAll("[data-solid=magnet]")].map((g) => g.getBoundingClientRect());
    const firstTextTop = svg.querySelector("text")!.getBoundingClientRect().top;
    return {
      topPad: Math.min(...solids.map((r) => r.top)) - svgRect.top,
      gapToText: firstTextTop - Math.max(...solids.map((r) => r.bottom)),
    };
  });
  expect(tall.topPad, JSON.stringify(tall)).toBeGreaterThanOrEqual(0);
  expect(tall.gapToText, JSON.stringify(tall)).toBeGreaterThan(2);
});

test("carriage mass basis aligns flush with inputs and stays single-row in split view", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoDesignApp(page);
  await selectDesignPanel(page, "Drive & force targets");

  const measureDrive = (root: Locator) => root.evaluate((el) => {
    const vp = el.querySelector<HTMLElement>("[data-scroll-area-viewport]")!;
    const seg = el.querySelector<HTMLElement>('[role="group"][aria-label="Carriage mass basis"]')!;
    const btns = [...seg.querySelectorAll("button")].map((b) => {
      const r = b.getBoundingClientRect();
      return { top: r.top, truncated: b.scrollWidth > b.clientWidth + 1 };
    });
    let numBox = el.querySelector<HTMLElement>('input[type="number"]')!;
    while (parseFloat(getComputedStyle(numBox).borderTopWidth) === 0 && numBox.parentElement) numBox = numBox.parentElement;
    return {
      overflowX: vp.scrollWidth - vp.clientWidth,
      diffRight: Math.abs(seg.getBoundingClientRect().right - numBox.getBoundingClientRect().right),
      wrapped: Math.abs(btns[0].top - btns[1].top) > 1,
      truncated: btns.some((b) => b.truncated),
    };
  });

  const single = await measureDrive(coilWorkspace(page).locator("#design-settings-scroll"));
  expect(single, JSON.stringify(single)).toEqual({ overflowX: 0, diffRight: expect.any(Number), wrapped: false, truncated: false });
  expect(single.diffRight).toBeLessThanOrEqual(1);

  const tab = page.getByRole("navigation", { name: "Open files", exact: true }).getByRole("tab").first();
  await tab.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Split right", exact: true }).click();
  await expect(page.getByRole("region", { name: "Right editor group", exact: true })).toBeVisible();
  const left = page.getByRole("region", { name: "Left editor group", exact: true });
  await left.getByRole("toolbar", { name: "Design side tools", exact: true }).getByRole("button", { name: "Drive & force targets", exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath("split-drive-1280x800.png") });
  const split = await measureDrive(left.locator("#design-settings-scroll"));
  expect(split, JSON.stringify(split)).toEqual({ overflowX: 0, diffRight: expect.any(Number), wrapped: false, truncated: false });
  expect(split.diffRight).toBeLessThanOrEqual(1);
});
