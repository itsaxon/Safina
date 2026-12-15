import type { TokenActivity } from './types';

const two = (n: number) => String(n).padStart(2, '0');

/** Session dates are local calendar keys. Do calendar arithmetic in UTC so a
 * daylight saving change never adds or drops an hour from a "day". */
export function localDay(now = new Date()): string {
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export function activityCalendar(entries: TokenActivity['days'], year: number, today: string) {
  const first = Date.UTC(year, 0, 1);
  const dayMs = 86400000;
  const start = (new Date(first).getUTCDay() + 6) % 7;
  const length = (Date.UTC(year + 1, 0, 1) - first) / dayMs;
  const dateAt = (i: number) => new Date(first + i * dayMs).toISOString().slice(0, 10);
  const values = new Map<string, number>();
  let before = 0;
  const from = dateAt(0);
  for (const { date, tokens } of entries) {
    if (date > today) continue;
    if (date < from) before += tokens;
    values.set(date, (values.get(date) ?? 0) + tokens);
  }

  let total = before;
  const days = Array.from({ length }, (_, index) => {
    const date = dateAt(index);
    const tokens = values.get(date) ?? 0;
    total += tokens;
    return { date, tokens, total };
  });
  const months = days.flatMap(({ date }, i) =>
    date.endsWith('-01') ? [Math.floor((start + i) / 7)] : []);
  // Even the week containing Jan 1 is a full Monday–Sunday interval.
  const weeks = Array.from({ length: Math.ceil((start + length) / 7) }, (_, week) => {
    const index = week * 7 - start;
    let tokens = 0;
    for (let d = 0; d < 7; d++) tokens += values.get(dateAt(index + d)) ?? 0;
    return { from: dateAt(index), to: dateAt(index + 6), tokens };
  });
  const currentDay = days.findIndex(d => d.date === today);
  const currentWeek = currentDay < 0 ? -1 : Math.floor((currentDay + start) / 7);
  return { start, days, weeks, months, currentDay, currentWeek, before, total };
}

/** Rank active days against each other so a very large run doesn't wash out
 * the rest of the year. Equal values always receive the same shade. */
export function activityLevels(days: { tokens: number }[]) {
  const amounts = [...new Set(days.map(d => d.tokens).filter(Boolean))].sort((a, b) => a - b);
  const levels = new Map(amounts.map((value, i) => [value, Math.ceil((i + 1) * 5 / amounts.length)]));
  return days.map(({ tokens }) => levels.get(tokens) ?? 0);
}
