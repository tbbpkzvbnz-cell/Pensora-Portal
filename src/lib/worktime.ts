/**
 * Pure calculation helpers for the time tracking and vacation module (no server imports, usable in the UI).
 * All calendar days are Europe/Zurich dates as "YYYY-MM-DD"; all durations are milliseconds unless named *Minutes.
 */

const TZ = "Europe/Zurich";
const MIN = 60_000;
const DAY_MS = 86_400_000;

/* ------------------------------------------------------------------ */
/* Dates (Europe/Zurich)                                               */
/* ------------------------------------------------------------------ */

/** Calendar day in Zurich for an instant */
export function zurichDate(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(at);
}

/** Offset of Zurich local time against UTC at the given instant, in ms (+1h winter, +2h summer). */
function zurichOffset(at: Date): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return local - Math.floor(at.getTime() / 1000) * 1000;
}

/** Instant of a Zurich wall-clock time ("YYYY-MM-DD", "HH:MM"). */
export function zurichInstant(date: string, time: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  let guess = wall - zurichOffset(new Date(wall));
  guess = wall - zurichOffset(new Date(guess));
  return new Date(guess);
}

/** "HH:MM" in Zurich for an instant */
export function zurichTime(at: Date): string {
  return new Intl.DateTimeFormat("de-CH", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Monday … 6 = Sunday */
export function weekdayIndex(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

export function isValidDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidMonth(v: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

/** All days of a month "YYYY-MM" */
export function daysOfMonth(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}
export const WEEKDAYS_SHORT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
export const WEEKDAYS_LONG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

/* ------------------------------------------------------------------ */
/* Durations                                                           */
/* ------------------------------------------------------------------ */

/** 450 min -> "7:30 h"; signed: "+0:30 h" / "−0:30 h" */
export function formatMinutes(minutes: number, opts: { signed?: boolean; unit?: boolean } = {}): string {
  const m = Math.round(minutes);
  const sign = m < 0 ? "−" : opts.signed && m > 0 ? "+" : opts.signed ? "±" : "";
  const a = Math.abs(m);
  const s = `${sign}${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")}`;
  return opts.unit === false ? s : `${s} h`;
}

/** Live clock style "07:30:15" */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function toMinutes(ms: number): number {
  return Math.floor(ms / MIN);
}

export type Interval = { startedAt: Date; endedAt: Date | null };

/** Gross, break and net time of a working day. Open intervals run until `now`. */
export function dayDurations(day: Interval, breaks: Interval[], now: Date) {
  const end = day.endedAt ?? now;
  const gross = Math.max(0, end.getTime() - day.startedAt.getTime());
  let pause = 0;
  for (const b of breaks) {
    const bs = Math.max(b.startedAt.getTime(), day.startedAt.getTime());
    const be = Math.min((b.endedAt ?? now).getTime(), end.getTime());
    if (be > bs) pause += be - bs;
  }
  pause = Math.min(pause, gross);
  return { gross, pause, net: gross - pause };
}

export type WorkStatus = "nicht_eingeloggt" | "am_arbeiten" | "in_pause" | "feierabend";
export const WORK_STATUS_LABELS: Record<WorkStatus, string> = {
  nicht_eingeloggt: "Nicht eingeloggt",
  am_arbeiten: "Am Arbeiten",
  in_pause: "In Pause",
  feierabend: "Feierabend",
};

export function workStatus(day: Interval | null, breaks: Interval[]): WorkStatus {
  if (!day) return "nicht_eingeloggt";
  if (day.endedAt) return "feierabend";
  return breaks.some((b) => !b.endedAt) ? "in_pause" : "am_arbeiten";
}

/* ------------------------------------------------------------------ */
/* Target time and absences                                            */
/* ------------------------------------------------------------------ */

/** Target minutes Monday..Sunday */
export type WeekMinutes = [number, number, number, number, number, number, number];
export type Schedule = { validFrom: string; minutes: WeekMinutes };
/** Used when Pensora GL has not set an individual target yet: Monday–Friday 8 h. */
export const DEFAULT_WEEK: WeekMinutes = [480, 480, 480, 480, 480, 0, 0];

export function scheduleFor(date: string, schedules: Schedule[]): WeekMinutes {
  let best: Schedule | null = null;
  for (const s of schedules) if (s.validFrom <= date && (!best || s.validFrom > best.validFrom)) best = s;
  return best?.minutes ?? DEFAULT_WEEK;
}

export function targetMinutesFor(date: string, schedules: Schedule[]): number {
  return scheduleFor(date, schedules)[weekdayIndex(date)];
}

export type AbsenceType = "ferien" | "krankheit" | "unfall" | "feiertag" | "sonstiges";
export type AbsenceStatus = "beantragt" | "genehmigt" | "abgelehnt" | "storniert";
export const ABSENCE_TYPE_LABELS: Record<AbsenceType, string> = {
  ferien: "Ferien",
  krankheit: "Krankheit",
  unfall: "Unfall",
  feiertag: "Feiertag",
  sonstiges: "Sonstige Abwesenheit",
};
export const ABSENCE_STATUS_LABELS: Record<AbsenceStatus, string> = {
  beantragt: "Beantragt",
  genehmigt: "Genehmigt",
  abgelehnt: "Abgelehnt",
  storniert: "Storniert",
};

export type AbsenceLike = { type: AbsenceType; status: AbsenceStatus; startDate: string; endDate: string; halfDay: boolean };

/**
 * Share of the day's target covered by approved absences (0, 0.5 or 1) and the deciding type.
 * A public holiday wins over everything else, so vacation is never booked on a holiday.
 */
export function absenceOn(date: string, absences: AbsenceLike[]): { share: number; type: AbsenceType | null } {
  const hits = absences.filter((a) => a.status === "genehmigt" && a.startDate <= date && a.endDate >= date);
  if (hits.length === 0) return { share: 0, type: null };
  const holiday = hits.find((a) => a.type === "feiertag");
  const ordered = holiday ? [holiday, ...hits.filter((a) => a !== holiday)] : hits;
  let share = 0;
  for (const a of ordered) share += a.halfDay ? 0.5 : 1;
  return { share: Math.min(1, share), type: ordered[0].type };
}

export type DayInput = { workDate: string; netMs: number; autoClosed?: boolean; open?: boolean };

export type DayRow = {
  date: string;
  /** target per schedule before absences */
  scheduleMinutes: number;
  /** target after approved absences */
  targetMinutes: number;
  absenceType: AbsenceType | null;
  absenceShare: number;
  workedMinutes: number;
  /** counted into the balance (past days, and today after "Feierabend") */
  counted: boolean;
  balanceMinutes: number;
  hasEntry: boolean;
  autoClosed: boolean;
  open: boolean;
};

export type MonthSummary = {
  month: string;
  days: DayRow[];
  /** target of the whole month (after absences) */
  targetMonthMinutes: number;
  /** target of the counted days (for the running balance) */
  targetToDateMinutes: number;
  workedMinutes: number;
  /** sum of the daily balances */
  balanceMinutes: number;
  workDays: number;
  /** month still running: balance is "bis heute" */
  partial: boolean;
};

export function summarizeMonth(month: string, today: string, entries: DayInput[], schedules: Schedule[], absences: AbsenceLike[]): MonthSummary {
  const byDate = new Map<string, DayInput>();
  for (const e of entries) if (e.workDate.startsWith(month)) byDate.set(e.workDate, e);
  const days: DayRow[] = [];
  let targetMonth = 0, targetToDate = 0, worked = 0, balance = 0, workDays = 0;
  for (const date of daysOfMonth(month)) {
    const scheduleMinutes = targetMinutesFor(date, schedules);
    const abs = absenceOn(date, absences);
    const targetMinutes = Math.round(scheduleMinutes * (1 - abs.share));
    const e = byDate.get(date);
    const workedMinutes = e ? toMinutes(e.netMs) : 0;
    const counted = date < today || (date === today && !!e && !e.open);
    const balanceMinutes = counted ? workedMinutes - targetMinutes : 0;
    targetMonth += targetMinutes;
    if (counted) {
      targetToDate += targetMinutes;
      balance += balanceMinutes;
    }
    if (e) {
      workDays++;
      worked += workedMinutes;
    }
    days.push({ date, scheduleMinutes, targetMinutes, absenceType: abs.type, absenceShare: abs.share, workedMinutes, counted, balanceMinutes, hasEntry: !!e, autoClosed: !!e?.autoClosed, open: !!e?.open });
  }
  return { month, days, targetMonthMinutes: targetMonth, targetToDateMinutes: targetToDate, workedMinutes: worked, balanceMinutes: balance, workDays, partial: month >= today.slice(0, 7) };
}

/* ------------------------------------------------------------------ */
/* Vacation account                                                    */
/* ------------------------------------------------------------------ */

/** Vacation days an absence uses in `year`: only days with a target > 0, never on a holiday; half day = 0.5. */
export function vacationDaysOf(a: AbsenceLike, year: number, schedules: Schedule[], all: AbsenceLike[], untilOrFrom?: { until?: string; from?: string }): number {
  let days = 0;
  const yStart = `${year}-01-01`, yEnd = `${year}-12-31`;
  const from = [a.startDate, yStart, untilOrFrom?.from ?? yStart].sort().at(-1)!;
  const to = [a.endDate, yEnd, untilOrFrom?.until ?? yEnd].sort()[0];
  if (from > to) return 0;
  const holidays = all.filter((h) => h.type === "feiertag" && h.status === "genehmigt");
  for (const d of datesBetween(from, to)) {
    if (targetMinutesFor(d, schedules) <= 0) continue;
    const hol = absenceOn(d, holidays);
    const free = 1 - hol.share;
    if (free <= 0) continue;
    days += Math.min(free, a.halfDay ? 0.5 : 1);
  }
  return days;
}

export type VacationAccount = {
  year: number;
  entitlement: number;
  /** approved vacation up to today */
  taken: number;
  /** approved vacation after today */
  planned: number;
  /** requested, not yet decided */
  pending: number;
  /** entitlement − taken − planned */
  remaining: number;
};

export function vacationAccount(year: number, today: string, entitlement: number, schedules: Schedule[], absences: AbsenceLike[]): VacationAccount {
  let taken = 0, planned = 0, pending = 0;
  for (const a of absences) {
    if (a.type !== "ferien") continue;
    if (a.status === "genehmigt") {
      taken += vacationDaysOf(a, year, schedules, absences, { until: today });
      planned += vacationDaysOf(a, year, schedules, absences, { from: addDays(today, 1) });
    } else if (a.status === "beantragt") {
      pending += vacationDaysOf(a, year, schedules, absences);
    }
  }
  return { year, entitlement, taken, planned, pending, remaining: entitlement - taken - planned };
}

export function formatDays(n: number): string {
  return `${new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1 }).format(n)} ${Math.abs(n) === 1 ? "Tag" : "Tage"}`;
}
