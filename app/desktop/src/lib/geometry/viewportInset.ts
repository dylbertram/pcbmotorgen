import { fitWorldToView, type ViewportBBox, type WorldTransform } from "./viewport";

export interface ViewportChromeBounds {
  /** Full-width top toolbar height to clear across the entire drawing width. */
  toolbarHeight: number;
  /** Width reserved at the top-right corner for the view cube + margin. */
  cubeWidth: number;
  /** Total height from the top edge down past the view cube and 3D button + margin. */
  cubeHeight: number;
  /** Height reserved at the bottom for the position/layers bar + margin. */
  bottomHeight: number;
  /** Always reserve bottomHeight (e.g. while picking coil terminals/endpoints). */
  requireBottom?: boolean;
}

interface FittedRect {
  transform: WorldTransform;
  top: number;
  bottom: number;
  right: number;
}

function fitIntoBox(
  bounds: ViewportBBox,
  left: number,
  top: number,
  right: number,
  bottom: number,
  zoom: number,
): FittedRect | null {
  const w = right - left;
  const h = bottom - top;
  if (w <= 1 || h <= 1) return null;
  const base = fitWorldToView(bounds, w, h, 0, 1);
  const t = zoom === 1 ? base : fitWorldToView(bounds, w, h, 0, zoom);
  return {
    transform: { s: t.s, tx: t.tx + left, ty: t.ty + top },
    top: top + (base.ty - bounds.maxY * base.s),
    bottom: top + (base.ty - bounds.minY * base.s),
    right: left + (base.tx + bounds.maxX * base.s),
  };
}

/**
 * Fit a world bounding box into `[0, viewW] × [0, viewH]` while keeping the
 * default (zoom=1) drawing clear of the top toolbar, the top-right view cube,
 * and the bottom control card. Drawings that already clear these obstacles are
 * never shifted or shrunk; when a drawing would touch the top-right cube, we
 * compare placing it below the cube vs to its left and pick whichever gives
 * the larger scale (handling both wide and tall boards cleanly).
 */
export function fitClearingChrome(
  bounds: ViewportBBox,
  viewW: number,
  viewH: number,
  pad: number,
  zoom: number,
  chrome: ViewportChromeBounds,
): WorldTransform {
  const safePad = Math.max(0, Math.min(pad, (viewW - 2) / 2, (viewH - 2) / 2));
  const baseLeft = safePad;
  const baseRight = viewW - safePad;
  const baseTop = safePad;
  const baseBottom = viewH - safePad;

  const toolbarH = Math.max(0, chrome.toolbarHeight);
  const cubeW = Math.max(0, chrome.cubeWidth);
  const cubeH = Math.max(0, chrome.cubeHeight);
  const bottomH = Math.max(0, chrome.bottomHeight);
  const requireBottom = Boolean(chrome.requireBottom);

  const bottomLimit = bottomH > 0 ? Math.min(baseBottom, viewH - bottomH) : baseBottom;
  const minTop = Math.max(baseTop, toolbarH);
  const cubeBottomY = Math.max(minTop, cubeH);
  const cubeLeftX = Math.min(baseRight, viewW - cubeW);

  const clearsToolbar = (fit: FittedRect) => fit.top >= toolbarH - 1e-6;
  const clearsCube = (fit: FittedRect) =>
    cubeW <= 0 || cubeH <= 0 || fit.top >= cubeH - 1e-6 || fit.right <= viewW - cubeW + 1e-6;

  const fitWithBottom = (topY: number, rightX: number): FittedRect | null => {
    if (requireBottom && bottomH > 0 && bottomLimit > topY + 1) {
      return fitIntoBox(bounds, baseLeft, topY, rightX, bottomLimit, zoom);
    }
    const full = fitIntoBox(bounds, baseLeft, topY, rightX, baseBottom, zoom);
    if (!full) return null;
    if (bottomH > 0 && full.bottom > viewH - bottomH + 1e-6 && bottomLimit - topY >= Math.max(1, (viewH - topY) * 0.35)) {
      const aboveBar = fitIntoBox(bounds, baseLeft, topY, rightX, bottomLimit, zoom);
      if (aboveBar) return aboveBar;
    }
    return full;
  };

  // 1. Natural centred fit: untouched if it already clears both toolbar and cube.
  const natural = fitWithBottom(baseTop, baseRight);
  if (natural && clearsToolbar(natural) && clearsCube(natural)) {
    return natural.transform;
  }

  // 2. Toolbar-only top clearance: suffices without cube shrink when horizontally clear (e.g. tall narrow boards).
  if (minTop > baseTop) {
    const belowToolbar = fitWithBottom(minTop, baseRight);
    if (belowToolbar && clearsToolbar(belowToolbar) && clearsCube(belowToolbar)) {
      return belowToolbar.transform;
    }
  }

  // 3. Compare placing the drawing below the cube vs to the left of the cube; keep the larger scale.
  const belowCube = fitWithBottom(cubeBottomY, baseRight);
  const leftOfCube = cubeW > 0 ? fitWithBottom(minTop, cubeLeftX) : null;

  const validBelow = belowCube && clearsToolbar(belowCube) && clearsCube(belowCube) ? belowCube : null;
  const validLeft = leftOfCube && clearsToolbar(leftOfCube) && clearsCube(leftOfCube) ? leftOfCube : null;

  if (validBelow && validLeft) {
    return validBelow.transform.s >= validLeft.transform.s * 0.999
      ? validBelow.transform
      : validLeft.transform;
  }
  if (validBelow) return validBelow.transform;
  if (validLeft) return validLeft.transform;

  return natural?.transform ?? fitWorldToView(bounds, viewW, viewH, safePad, zoom);
}
