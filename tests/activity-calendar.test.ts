import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ACTIVITY_WEEKS, activityLevels, activityWindow, localDay,
} from '../src/shared/activity-calendar';

test('local day keys use local calendar dates', () => {
  assert.equal(localDay(new Date(2024, 1, 29, 0, 1)), '2024-02-29');
});

test('the activity window is a complete 53-week rectangle whose last cell is today', () => {
  const today = '2026-12-15';
  const entries = [
    { date: '2025-12-09', tokens: 1 },
    { date: '2025-12-10', tokens: 2 },
    { date: '2025-12-10', tokens: 3 },
    { date: today, tokens: 4 },
    { date: '2026-12-16', tokens: 5 },
  ];
  const cal = activityWindow(entries, today);
  assert.equal(cal.weeks, ACTIVITY_WEEKS);
  assert.equal(cal.days.length, ACTIVITY_WEEKS * 7);
  assert.equal(cal.days.length % 7, 0);
  assert.equal(cal.days[0].date, '2025-12-10');
  assert.equal(cal.days[cal.days.length - 1].date, today);
  assert.equal(cal.days[0].tokens, 5);
  assert.equal(cal.days[cal.days.length - 1].tokens, 4);
  assert.equal(cal.total, 9);
  assert.deepEqual(cal.months[0], { year: 2026, month: 1, week: 3 });
  assert.deepEqual(cal.months[cal.months.length - 1], { year: 2026, month: 12, week: 50 });
  assert.equal(cal.months.length, 12);
});

test('the rolling window can include thirteen month starts and leap days', () => {
  const jan = activityWindow([], '2026-01-05');
  assert.equal(jan.days[0].date, '2024-12-31');
  assert.equal(jan.days[jan.days.length - 1].date, '2026-01-05');
  assert.equal(jan.months.length, 13);
  assert.deepEqual(jan.months[0], { year: 2025, month: 1, week: 0 });
  assert.deepEqual(jan.months[jan.months.length - 1], { year: 2026, month: 1, week: 52 });

  const leap = activityWindow([], '2024-03-01', 5);
  assert.equal(leap.days.length, 35);
  assert.equal(leap.days[0].date, '2024-01-27');
  assert.equal(leap.days[leap.days.length - 1].date, '2024-03-01');
  assert.ok(leap.days.some(day => day.date === '2024-02-29'));
});

test('the heatmap keeps empty days neutral and gives equal usage equal intensity', () => {
  assert.deepEqual(activityLevels([0, 0, 0].map(tokens => ({ tokens }))), [0, 0, 0]);
  assert.deepEqual(activityLevels([1, 2, 0, 3, 3, 4, 1e9].map(tokens => ({ tokens }))), [1, 2, 0, 3, 3, 4, 5]);
});
