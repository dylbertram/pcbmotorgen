import { describe, expect, it } from "vitest";
import { dropIndex, moveItem } from "./reorder";

describe("moveItem", () => {
  it("moves one item and keeps the order of the rest", () => {
    const items = ["a", "b", "c"];
    expect(moveItem(items, 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(items, 2, 0)).toEqual(["c", "a", "b"]);
    expect(items).toEqual(["a", "b", "c"]);
  });
});

describe("dropIndex", () => {
  // The middle row is taller, as when its options are open.
  const rows = [{ top: 0, height: 20 }, { top: 30, height: 100 }, { top: 140, height: 20 }];
  it("stays put for small moves", () => {
    expect(dropIndex(rows, 0, 0)).toBe(0);
    expect(dropIndex(rows, 1, 10)).toBe(1);
  });
  it("passes a row once the leading edge crosses its middle", () => {
    expect(dropIndex(rows, 0, 59)).toBe(0);
    expect(dropIndex(rows, 0, 61)).toBe(1);
    expect(dropIndex(rows, 1, 21)).toBe(2);
    expect(dropIndex(rows, 1, -21)).toBe(0);
  });
  it("stops at both ends", () => {
    expect(dropIndex(rows, 0, 900)).toBe(2);
    expect(dropIndex(rows, 2, -900)).toBe(0);
  });
});
