/**
 * Values a slider can take: whole multiples of `step`, plus both ends exactly.
 * The slider library rounds to the step's decimals instead, which leaves an end
 * such as 110.25 out of reach with a step of 0.1.
 */
export function sliderStops(min: number, max: number, step: number): number[] {
  const near = step * 1e-6;
  const stops = [min];
  for (let i = Math.floor(min / step); ; i++) {
    const value = Number((i * step).toFixed(6));
    if (value >= max - near) break;
    if (value > min + near) stops.push(value);
  }
  if (max > min) stops.push(max);
  return stops;
}
