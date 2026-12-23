/** A copy of `items` with the item at `from` moved to `to`. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** Where a row dragged by `dy` would land. It passes another row once its
 * leading edge crosses that row's middle, so tall rows need no extra travel. */
export function dropIndex(rows: readonly { top: number; height: number }[], from: number, dy: number): number {
  const top = rows[from].top + dy, bottom = top + rows[from].height;
  let index = from;
  while (dy > 0 && index < rows.length - 1 && bottom > rows[index + 1].top + rows[index + 1].height / 2) index++;
  while (dy < 0 && index > 0 && top < rows[index - 1].top + rows[index - 1].height / 2) index--;
  return index;
}
