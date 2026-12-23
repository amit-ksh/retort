// The 14 artwork colors. scripts/dither.py uses the same list.
export const ART = [
  "071a1f", "0c2b31", "12424a", "1f6468", "0a5546", "0e8f73", "3ccb9f", "a6efd0",
  "6e210f", "bf3a12", "ff5c1c", "ff8a4c", "ffbe85", "ffebcf",
] as const;

export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => n / 16 + 1 / 32);

export const toRgb = (hex: string) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));

const RGB = ART.map(toRgb);
export const CLOUD = [9, 10, 11, 12];
export const LAKE = [4, 5, 6, 7];

/** Picks a color from a ramp of palette indexes. The pixel's position decides ties, which is the dither. */
export function shade(ramp: readonly number[], v: number, x: number, y: number) {
  const p = Math.max(0, Math.min(0.999, v)) * (ramp.length - 1);
  const i = Math.floor(p);
  return RGB[ramp[p - i > BAYER[(y % 4) * 4 + (x % 4)] ? i + 1 : i]];
}
