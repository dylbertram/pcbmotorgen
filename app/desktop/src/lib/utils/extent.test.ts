import { describe, expect, it } from "vitest";
import { extent } from "./extent";

describe("extent", () => {
  it("returns the smallest and largest value of any number of values", () => {
    expect(extent([3, -1, 2])).toEqual([-1, 3]);
    // Spreading this many values into Math.min overflows the call stack.
    expect(extent(Array.from({ length: 300_000 }, (_, i) => i))).toEqual([0, 299_999]);
  });
  it("matches Math.min and Math.max on an empty list", () => {
    expect(extent([])).toEqual([Infinity, -Infinity]);
  });
});
