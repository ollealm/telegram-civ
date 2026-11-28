// The pace of a game with several rulers (brief data/briefs/pacing-2026-11-27.md): when the letters of an age are due, when the courts close and
// when the reminder goes. Everything counts back from when the letters are due. Pure: instants in, instants out, in the host machine's zone.

/** No clock (today's game, for tests), set hours a day, or a window with a minimum and a maximum wait. Times of day are minutes after midnight */
export type Pace =
  | { kind: "none" }
  | { kind: "fixed"; hours: number[]; lead: number }
  | { kind: "dynamic"; window: [number, number]; min: number; max: number; lead: number };

const MINUTE = 60_000;
/** The lowest minimum and the default lead: the courts close this long before the letters are due, for the years to pass and the pictures to be painted.
 *  15 minutes (Olle, 2026-11-28): an age took 5 to 9 minutes in the 2026-11-08 game, and one that takes longer only brings its letters a little late */
export const DEFAULT_LEAD = 15;
/** "The next day" (Olle, 2026-11-27): the letters are due when the window next opens - letters at 12:00 or at 21:30 both give 10:00 the next day with a
 *  10:00 to 22:00 window, and letters at the opening itself have until the next day's. It is also the ceiling: a longer maximum is cut to that opening */
export const NEXT_DAY = 24 * 60;
export const DEFAULTS = {
  fixed: { kind: "fixed", hours: [10 * 60], lead: DEFAULT_LEAD } as Pace,
  dynamic: { kind: "dynamic", window: [10 * 60, 22 * 60], min: 120, max: NEXT_DAY, lead: DEFAULT_LEAD } as Pace,
};
/** The reminders, in minutes before the letters are due: one for now (Olle, 2026-11-27), kept in one place so a second can be added */
export const REMINDERS = [60];
/** The shortest court, in minutes: letters never open a court that is already closed or about to be. In fixed hours a set hour nearer than the lead and
 *  this is passed over for the one after (the quick start ending at 19:40 before a 20:00 hour, a pace changed mid-game, letters that came very late);
 *  a dynamic maximum must leave as much */
export const SHORTEST_COURT = 60;

/** The instant at this time of day on the day of `from`, local time */
const atMinute = (from: number, minute: number, days = 0) => { const d = new Date(from); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + days); d.setMinutes(minute); return d.getTime(); };
const minuteOf = (t: number) => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };

/** The first set hour after `after` */
export const nextSetHour = (after: number, hours: number[]) => {
  for (let days = 0; days < 3; days++) {
    const candidates = [...hours].sort((a, b) => a - b).map((hour) => atMinute(after, hour, days)).filter((t) => t > after);
    if (candidates.length) return candidates[0];
  }
  throw new Error("no set hour");
};
/** Within the window, or else when it next opens. A window may run past midnight (20:00 to 02:00) */
export const inWindow = (t: number, [start, end]: [number, number]) => {
  const m = minuteOf(t);
  const open = start <= end ? m >= start && m < end : m >= start || m < end;
  if (open) return t;
  const today = atMinute(t, start);
  return today > t ? today : atMinute(t, start, 1);
};

/** The window's next opening strictly after this instant */
export const nextOpening = (t: number, [start]: [number, number]) => { const today = atMinute(t, start); return today > t ? today : atMinute(t, start, 1); };
/** When the next letters are due, counted from when the last arrived: the next set hour that leaves a court of SHORTEST_COURT before it closes; or the
 *  maximum moved into the window, never past the window's next opening (the next day) */
export const dueAfter = (pace: Pace, lettersAt: number): number | undefined =>
  pace.kind === "fixed" ? nextSetHour(lettersAt + (pace.lead + SHORTEST_COURT) * MINUTE - 1, pace.hours)
    : pace.kind === "dynamic" ? (pace.max >= NEXT_DAY ? nextOpening(lettersAt, pace.window) : Math.min(inWindow(lettersAt + pace.max * MINUTE, pace.window), nextOpening(lettersAt, pace.window)))
      : undefined;
/** When the finished age's letters go out: no sooner than the set hour, or the minimum moved into the window; at once if it is later than that.
 *  No letter leaves the window: one finished after it closes waits for it to open */
export const deliveryAt = (pace: Pace, lettersAt: number | undefined, doneAt: number) => {
  if (pace.kind === "none" || lettersAt === undefined) return doneAt;
  if (pace.kind === "fixed") return Math.max(doneAt, dueAfter(pace, lettersAt)!);
  // The minimum never holds them past the time they are due
  return inWindow(Math.max(doneAt, Math.min(lettersAt + pace.min * MINUTE, dueAfter(pace, lettersAt)!)), pace.window);
};
export const closeAt = (pace: Pace, dueAt: number) => dueAt - (pace.kind === "none" ? 0 : pace.lead) * MINUTE;
/** When the reminders go. None within REMINDER_QUIET of the letters (Olle, 2026-11-28): in a quick game a ruler who has just had the letters is not
 *  reminded of them, so an age shorter than two hours has no reminder */
export const REMINDER_QUIET = 60;
export const remindersAt = (dueAt: number, lettersAt?: number) =>
  REMINDERS.map((before) => dueAt - before * MINUTE).filter((at) => lettersAt === undefined || at >= lettersAt + REMINDER_QUIET * MINUTE);

/** A clock time as the ruler reads it: 09:30 */
export const clockTime = (t: number) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const timeOfDay = (minute: number) => `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const span = (minutes: number) => (minutes === NEXT_DAY ? "the next day" : minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? "" : "s"}` : minutes < 60 ? `${minutes} minutes` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`);
/** The machine's zone, the game's clock (Telegram does not tell a bot its users' zones) */
export const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The pace said back in words */
export const describePace = (pace: Pace) =>
  pace.kind === "none" ? "No clock: an age plays as soon as every ruler is ready, and its letters come at once."
    : pace.kind === "fixed" ? `Fixed hours: the letters come at ${pace.hours.map(timeOfDay).join(" and ")}, and the courts close ${span(pace.lead)} before.`
      : `Dynamic: letters between ${timeOfDay(pace.window[0])} and ${timeOfDay(pace.window[1])}, at least ${span(pace.min)} apart and at most ${span(pace.max)}; the courts close ${span(pace.lead)} before the letters are due.`;

/** A time of day, read forgivingly: 10, 10:00, 9.30, 0930 */
export const parseTimeOfDay = (text: string): number | undefined => {
  const m = /^\s*(\d{1,2})(?:[:.h]?(\d{2}))?\s*$/i.exec(text);
  if (!m) return undefined;
  const hours = Number(m[1]), minutes = Number(m[2] ?? 0);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : undefined;
};
/** A span, read forgivingly: 2h, 2 hours, 30 min, 1h30, 90 (minutes), next day */
export const parseSpan = (text: string): number | undefined => {
  const t = text.trim().toLowerCase();
  if (/^(the )?next day$|^a day$|^1 ?day$|^24 ?h(ours?)?$/.test(t)) return NEXT_DAY;
  const m = /^(?:(\d+(?:[.,]\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*(?:m(?:in(?:utes?|s)?)?)?)?$/.exec(t);
  if (m && (m[1] || m[2])) return Math.round(Number((m[1] ?? "0").replace(",", ".")) * 60 + Number(m[2] ?? 0));
  if (/^\d+$/.test(t)) return Number(t);
  return undefined;
};

/** The ruler's typed settings for a kind of pace, laid over its present ones. Fixed: the set hours, and "lead 20 min". Dynamic: "10 to 22" or "10-22"
 *  for the window, "min 2h", "max 6h" or "max next day", "lead 15 min". Returns the pace understood, or what could not be read */
export const parsePace = (kind: "fixed" | "dynamic", text: string, base: Pace): { pace?: Pace; problem?: string } => {
  const lead = /\blead\s*(?:time)?\s*:?\s*([^,;]+)/i.exec(text);
  const leadMinutes = lead ? parseSpan(lead[1]) : base.kind === "none" ? DEFAULT_LEAD : base.lead;
  if (leadMinutes === undefined || leadMinutes < 5 || leadMinutes > 180) return { problem: "the lead (between 5 minutes and 3 hours, like 15 min)" };
  const rest = lead ? text.replace(lead[0], " ") : text;
  if (kind === "fixed") {
    const times = rest.split(/,|;|\band\b|\s+/i).map((part) => part.trim()).filter(Boolean).map(parseTimeOfDay);
    if (times.some((each) => each === undefined)) return { problem: "the hours (like 10:00 and 20:00)" };
    const hours = [...new Set(times as number[])].sort((a, b) => a - b);
    if (!hours.length) return base.kind === "fixed" ? { pace: { ...base, lead: leadMinutes } } : { problem: "the hours (like 10:00 and 20:00)" };
    // Two hours closer than the lead and an hour would leave no court between them
    if (hours.some((hour, at) => at > 0 && hour - hours[at - 1] < leadMinutes + SHORTEST_COURT) || (hours.length > 1 && hours[0] + 24 * 60 - hours.at(-1)! < leadMinutes + SHORTEST_COURT)) return { problem: "the hours: each must be at least the lead and an hour after the one before" };
    return { pace: { kind: "fixed", hours, lead: leadMinutes } };
  }
  const prior = base.kind === "dynamic" ? base : (DEFAULTS.dynamic as Extract<Pace, { kind: "dynamic" }>);
  const windowPart = /(\d{1,2}(?:[:.]\d{2})?)\s*(?:-|–|to|until)\s*(\d{1,2}(?:[:.]\d{2})?)/i.exec(rest);
  const window: [number, number] | undefined = windowPart ? [parseTimeOfDay(windowPart[1])!, parseTimeOfDay(windowPart[2])!] : prior.window;
  if (!window || window.some((each) => each === undefined) || window[0] === window[1]) return { problem: "the window (like 10:00 to 22:00)" };
  const minPart = /\bmin(?:imum)?\s*:?\s*([^,;]+)/i.exec(rest);
  const maxPart = /\bmax(?:imum)?\s*:?\s*([^,;]+)/i.exec(rest);
  const min = minPart ? parseSpan(minPart[1]) : prior.min;
  const max = maxPart ? parseSpan(maxPart[1]) : prior.max;
  if (min === undefined || min < leadMinutes) return { problem: `the minimum (at least the lead, ${span(leadMinutes)}; like 2h)` };
  if (max === undefined || max > NEXT_DAY) return { problem: "the maximum (at most the next day; like 6h or next day)" };
  if (max < min) return { problem: "the maximum: it cannot be shorter than the minimum" };
  if (max < leadMinutes + SHORTEST_COURT) return { problem: `the maximum: at least an hour more than the lead, so the court has time to sit (like ${span(leadMinutes + SHORTEST_COURT)} or more)` };
  return { pace: { kind: "dynamic", window, min, max, lead: leadMinutes } };
};
