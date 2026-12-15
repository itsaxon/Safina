import { ACTIVITY_WEEKS } from './activity-calendar';

export const TOKEN_HEAT_MAX_WIDTH = 760;
const TARGET_GAP_RATIO = 0.004;
const TARGET_GAP_MIN = 2;
const TARGET_GAP_MAX = 3.2;
const TARGET_RADIUS = 2.2;

export type TokenHeatLayout = {
  weeks: number;
  dpr: number;
  /** Sizes in whole device pixels so every edge snaps to the physical grid. */
  cell: number;
  gap: number;
  radius: number;
  width: number;
  cellCss: number;
  gapCss: number;
  radiusCss: number;
  widthCss: number;
};

export type TokenHeatPlacement = {
  layout: TokenHeatLayout;
  leftDevice: number;
  topDevice: number;
  marginLeftCss: number;
  translateYCss: number;
  centerCss: number;
};

const positive = (value: number, fallback: number) =>
  Number.isFinite(value) && value > 0 ? value : fallback;

export function tokenHeatLayout(
  availableCssWidth: number,
  devicePixelRatio: number,
  weeks = ACTIVITY_WEEKS,
): TokenHeatLayout {
  const dpr = positive(devicePixelRatio, 1);
  const available = Math.max(0, Math.min(
    TOKEN_HEAT_MAX_WIDTH,
    Number.isFinite(availableCssWidth) ? availableCssWidth : 0,
  ));
  const maxDevice = Math.floor(available * dpr);
  const targetGap = Math.min(
    TARGET_GAP_MAX,
    Math.max(TARGET_GAP_MIN, available * TARGET_GAP_RATIO),
  );
  let gap = Math.max(1, Math.round(targetGap * dpr));
  let cell = Math.floor((maxDevice - (weeks - 1) * gap) / weeks);
  if (cell < 1) {
    gap = Math.max(0, Math.floor((maxDevice - weeks) / Math.max(1, weeks - 1)));
    cell = Math.max(1, Math.floor((maxDevice - (weeks - 1) * gap) / weeks));
  }
  const width = weeks * cell + (weeks - 1) * gap;
  const radius = Math.min(Math.max(0, Math.round(TARGET_RADIUS * dpr)), Math.floor(cell / 2));
  return {
    weeks, dpr,
    cell, gap, radius, width,
    cellCss: cell / dpr,
    gapCss: gap / dpr,
    radiusCss: radius / dpr,
    widthCss: width / dpr,
  };
}

/** Center the heatmap in its section and snap its origin to the device grid. */
export function placeTokenHeat(
  section: { left: number; top: number; width: number },
  devicePixelRatio: number,
  weeks = ACTIVITY_WEEKS,
): TokenHeatPlacement {
  const layout = tokenHeatLayout(section.width, devicePixelRatio, weeks);
  const dpr = layout.dpr;
  const available = Math.max(0, Math.min(TOKEN_HEAT_MAX_WIDTH, section.width));
  const leftDevice = Math.round(
    section.left * dpr + (available * dpr - layout.width) / 2,
  );
  const topDevice = Math.round(section.top * dpr);
  const marginLeftCss = leftDevice / dpr - section.left;
  const translateYCss = topDevice / dpr - section.top;
  return {
    layout,
    leftDevice,
    topDevice,
    marginLeftCss,
    translateYCss,
    centerCss: marginLeftCss + layout.widthCss / 2,
  };
}
