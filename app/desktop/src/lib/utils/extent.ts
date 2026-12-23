/** Smallest and largest value. Unlike `Math.min(...values)` it takes lists of
 * any length; spreading more than about 120,000 values overflows the stack. */
export function extent(values: Iterable<number>): [number, number] {
  let low = Infinity, high = -Infinity;
  for (const value of values) {
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  return [low, high];
}
