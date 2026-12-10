/** Width of the desktop option chain column, dragged by the user and kept between visits. */
export const SIDE_KEY = "tl.fno.side.v1";
export const SIDE_MIN = 420;
export const SIDE_MAX = 900;
export const SIDE_DEFAULT = 500;

export function clampSide(px: number): number {
  if (!Number.isFinite(px)) return SIDE_DEFAULT;
  return Math.round(Math.min(SIDE_MAX, Math.max(SIDE_MIN, px)));
}

export function parseSide(raw: string | null): number {
  return raw === null ? SIDE_DEFAULT : clampSide(Number(raw));
}
