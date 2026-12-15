import type { TokenActivity } from './types';

const two = (n: number) => String(n).padStart(2, '0');
export const ACTIVITY_WEEKS = 53;

export type ActivityMonth = {
  year: number;
  month: number;
  week: number;
};

/** Session dates are local calendar keys. Do calendar arithmetic in UTC so a
 * daylight saving change never adds or drops an hour from a "day". */
export function localDay(now = new Date()): string {
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** A full rectangle of complete seven-day columns ending today, so the last
 * cell is always today and there are no leading or trailing empty cells. */
export function activityWindow(
  entries: TokenActivity['days'],
  today: string,
  weeks = ACTIVITY_WEEKS,
) {
  const dayMs = 86400000;
  const [year, month, day] = today.split('-').map(Number);
  const end = Date.UTC(year, month - 1, day);
  const length = weeks * 7;
  const first = end - (length - 1) * dayMs;
  const dateAt = (index: number) => new Date(first + index * dayMs).toISOString().slice(0, 10);
  const values = new Map<string, number>();
  const from = dateAt(0);
  for (const { date, tokens } of entries) {
    if (date < from || date > today) continue;
    values.set(date, (values.get(date) ?? 0) + tokens);
  }

  let total = 0;
  const days = Array.from({ length }, (_, index) => {
    const date = dateAt(index);
    const tokens = values.get(date) ?? 0;
    total += tokens;
    return { date, tokens };
  });
  const months: ActivityMonth[] = [];
  for (let index = 0; index < length; index++) {
    const date = days[index].date;
    if (!date.endsWith('-01')) continue;
    months.push({
      year: Number(date.slice(0, 4)),
      month: Number(date.slice(5, 7)),
      week: Math.floor(index / 7),
    });
  }
  return { days, weeks, months, total };
}

/** Rank active days against each other so a very large run doesn't wash out
 * the rest of the window. Equal values always receive the same shade. */
export function activityLevels(days: { tokens: number }[]) {
  const amounts = [...new Set(days.map(d => d.tokens).filter(Boolean))].sort((a, b) => a - b);
  const levels = new Map(amounts.map((value, i) => [value, Math.ceil((i + 1) * 5 / amounts.length)]));
  return days.map(({ tokens }) => levels.get(tokens) ?? 0);
}
