/**
 * Finds stored points close to a position without scanning all of them. Points
 * are filed in squares per group (a net or layer); `near` returns every point
 * within `reach` and possibly a few more, so callers still measure distance.
 */
export class PointIndex<T> {
  private readonly filed = new Map<string, T[]>();

  constructor(private readonly reach: number, private readonly square = Math.max(0.01, reach * 4)) {}

  add(group: string | number, x: number, y: number, item: T): void {
    const key = `${Math.floor(x / this.square)},${Math.floor(y / this.square)},${group}`;
    const items = this.filed.get(key);
    if (items) items.push(item);
    else this.filed.set(key, [item]);
  }

  near(group: string | number, x: number, y: number): T[] {
    const found: T[] = [];
    const [x0, x1, y0, y1] = [x - this.reach, x + this.reach, y - this.reach, y + this.reach].map(v => Math.floor(v / this.square));
    for (let column = x0; column <= x1; column++) for (let row = y0; row <= y1; row++) {
      found.push(...this.filed.get(`${column},${row},${group}`) ?? []);
    }
    return found;
  }
}
