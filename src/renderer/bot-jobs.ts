import type { TaskSchedule } from '@shared/tasks';
import type { ExtensionUiRequest, SessionMeta } from '@shared/types';

export type BotTaskLink = {
  view: 'schedule' | 'board';
  cwd: string;
  id?: string;
  prompt?: string;
  fromBotHome?: boolean;
  sourceDraft?: {id: string | null; text: string};
  schedule?: TaskSchedule;
};

/** Only an explicit leading handle redirects the message. Paths and e-mail addresses stay intact. */
export function botMention(text: string): string | undefined {
  const match = /^\s*@pi(?=$|[\s,，:：])[\s,，:：]*/i.exec(text);
  return match ? text.slice(match[0].length).trim() : undefined;
}

/** A local suggestion only. The user checks the exact time, prompt and folder before saving. */
export function scheduleDraft(text: string): { prompt: string; schedule: TaskSchedule } | undefined {
  const input = text.trim();
  const when = /^(?:请)?(每天|每日|每个工作日|工作日|每周[一二三四五六日天]|daily\b|every day\b|(?:every )?weekdays?\b)/i.exec(input);
  if (!when) return;
  const frequency = when[1];
  const rest = input.slice(when[0].length).trimStart();
  const match = /^(?:at\s+)?(早上|上午|下午|晚上)?\s*(\d{1,2})(?:[:：](\d{2})|[点时](?:(\d{1,2})分|(半))?)?(?:\s*(am|pm)\b)?/i.exec(rest);
  if (!match) return;
  const [, period, hours, minutes, zhMinutes, half, suffix] = match;
  const body = rest.slice(match[0].length);
  if (!/^(?:\s|[,，]|[\p{Script=Han}])/u.test(body) || /^[点时半]/.test(body)) return;
  let hour = Number(hours);
  const minute = Number(minutes || zhMinutes || (half ? 30 : 0));
  const prompt = body.replace(/^[\s,，]+/, '');
  if (!prompt || hour > 23 || minute > 59 || ((suffix || period) && (hour > 12 || hour === 0))) return;
  if (period || suffix) hour = hour % 12 + (/下午|晚上|pm/i.test(period || suffix) ? 12 : 0);
  const time = [hour, minute].map(n => String(n).padStart(2, '0')).join(':');
  if (/工作日|weekday/i.test(frequency)) {
    return { prompt, schedule: { kind: 'weekly', time, weekdays: [1, 2, 3, 4, 5] } };
  }
  if (frequency.startsWith('每周')) {
    const day = '日一二三四五六天'.indexOf(frequency[2]) % 7;
    return { prompt, schedule: { kind: 'weekly', time, weekdays: [day] } };
  }
  return { prompt, schedule: { kind: 'daily', time } };
}

/** A background bot must not steal focus, or answer a prompt addressed to another session. */
export function visibleRequest(queue: ExtensionUiRequest[], sessions: SessionMeta[], focused: string | null) {
  return queue.find(req => req.sessionId === focused) ??
    queue.find(req => !sessions.some(session => session.id === req.sessionId && session.botId === 'pi'));
}
