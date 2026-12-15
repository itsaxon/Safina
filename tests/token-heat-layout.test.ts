import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TOKEN_HEAT_MAX_WIDTH, placeTokenHeat, tokenHeatLayout,
} from '../src/shared/token-heat-layout';

const pick = (layout: ReturnType<typeof tokenHeatLayout>) => ({
  cell: layout.cell,
  gap: layout.gap,
  radius: layout.radius,
  width: layout.width,
});

test('the heatmap uses whole device pixels at every common display scale', () => {
  for (const dpr of [1, 1.25, 1.5, 2]) {
    const layout = tokenHeatLayout(TOKEN_HEAT_MAX_WIDTH, dpr);
    assert.equal(layout.dpr, dpr);
    assert.ok(Number.isInteger(layout.cell) && layout.cell >= 1);
    assert.ok(Number.isInteger(layout.gap) && layout.gap >= 1);
    assert.ok(Number.isInteger(layout.radius));
    assert.equal(layout.width, layout.weeks * layout.cell + (layout.weeks - 1) * layout.gap);
    assert.ok(layout.width <= Math.floor(TOKEN_HEAT_MAX_WIDTH * dpr));
    assert.ok(Math.abs(layout.cellCss * dpr - layout.cell) < 1e-9);
    assert.ok(Math.abs(layout.gapCss * dpr - layout.gap) < 1e-9);
    assert.ok(Math.abs(layout.widthCss * dpr - layout.width) < 1e-9);
  }
  assert.deepEqual(pick(tokenHeatLayout(760, 1.25)), { cell: 14, gap: 4, radius: 3, width: 950 });
  assert.deepEqual(pick(tokenHeatLayout(760, 1)), { cell: 11, gap: 3, radius: 2, width: 739 });
  assert.deepEqual(pick(tokenHeatLayout(760, 1.5)), { cell: 16, gap: 5, radius: 3, width: 1108 });
  assert.deepEqual(pick(tokenHeatLayout(760, 2)), { cell: 22, gap: 6, radius: 4, width: 1478 });
});

test('narrow layouts stay inside their width and degrade safely', () => {
  assert.deepEqual(pick(tokenHeatLayout(520, 1.25)), { cell: 9, gap: 3, radius: 3, width: 633 });
  assert.ok(tokenHeatLayout(520, 1.25).width <= Math.floor(520 * 1.25));
  const tight = tokenHeatLayout(100, 1);
  assert.ok(tight.cell >= 1 && tight.width <= 100);
  const tiny = tokenHeatLayout(40, 1);
  assert.ok(tiny.cell === 1 && tiny.gap === 0);
});

test('placement snaps the top-left cell to the device pixel grid', () => {
  const placed = placeTokenHeat({ left: 456.25, top: 444.4, width: 760 }, 1.25);
  assert.equal(placed.layout.width, 950);
  assert.equal(placed.leftDevice, 570);
  assert.equal(placed.topDevice, 556);
  assert.ok(Math.abs(placed.marginLeftCss - (-0.25)) < 1e-9);
  assert.ok(Math.abs(placed.translateYCss - 0.4) < 1e-9);
  assert.ok(Math.abs(placed.centerCss - 379.75) < 1e-9);
});
