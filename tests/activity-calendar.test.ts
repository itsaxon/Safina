import assert from 'node:assert/strict';
import test from 'node:test';
import { activityCalendar, activityLevels, localDay } from '../src/shared/activity-calendar';

test('local days, leap days and unusual 54-column years use Monday-first weeks', () => {
  assert.equal(localDay(new Date(2024, 1, 29, 0, 1)), '2024-02-29');
  const leap = activityCalendar([], 2024, '2024-03-01');
  assert.equal(leap.start, 0);
  assert.equal(leap.days.length, 366);
  assert.equal(leap.days[59].date, '2024-02-29');
  assert.equal(leap.currentDay, 60);
  assert.equal(leap.months.length, 12);
  assert.equal(leap.months[2], 8);
  const long = activityCalendar([], 2012, '2012-12-31');
  assert.equal(long.weeks.length, 54);
  assert.equal(long.currentWeek, 53);
  assert.equal(long.weeks[53].from, '2012-12-31');
});

test('weeks span New Year, lifetime balances carry over and future use is excluded', () => {
  const entries = [
    { date: '2026-01-01', tokens: 33 },
    { date: '2025-12-28', tokens: 11 },
    { date: '2025-12-31', tokens: 22 },
    { date: '2026-01-01', tokens: 1 },
    { date: '2026-01-02', tokens: 44 },
    { date: '2026-01-03', tokens: 55 },
  ];
  const cal = activityCalendar(entries, 2026, '2026-01-02');
  assert.equal(cal.start, 3);
  assert.equal(cal.before, 33);
  assert.equal(cal.days[0].tokens, 34);
  assert.equal(cal.days[1].total, 111);
  assert.equal(cal.days[2].tokens, 0);
  assert.equal(cal.total, 111);
  assert.deepEqual(cal.weeks[cal.currentWeek], { from: '2025-12-29', to: '2026-01-04', tokens: 100 });
  const past = activityCalendar(entries, 2025, '2026-01-02');
  assert.equal(past.currentDay, -1);
  assert.equal(past.currentWeek, -1);
  assert.equal(past.total, 33);
  assert.equal(past.days.length, 365);
});

test('the heatmap keeps empty days neutral and gives equal usage equal intensity', () => {
  assert.deepEqual(activityLevels([0, 0, 0].map(tokens => ({ tokens }))), [0, 0, 0]);
  assert.deepEqual(activityLevels([1, 2, 0, 3, 3, 4, 1e9].map(tokens => ({ tokens }))), [1, 2, 0, 3, 3, 4, 5]);
});
