import "server-only";
/**
 * Arbeitszeiterfassung und Ferienverwaltung (Zusatzmodul).
 * Access: Pensora roles only (hard check) AND the permission from the role/permission system.
 *  - "time.track": own time recording, own month overview, own vacation account and requests
 *  - "time.manage": all Pensora employees, corrections (logged), target times, entitlements, absences, approvals
 * All timestamps are taken on the server; calendar days are Europe/Zurich.
 */
import { and, asc, desc, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import { db, type Tx } from "../db";
import { absences, activityLog, users, vacationEntitlements, workBreaks, workDays, workSchedules } from "../db/schema";
import { AuthzError, isPensora, NotFoundError, PENSORA_ROLES, loadPermissions, type Actor, type Role } from "../authz";
import { logActivity, notify } from "../audit";
import { ValidationError } from "./users";
import {
  ABSENCE_TYPE_LABELS,
  dayDurations,
  daysOfMonth,
  isValidDate,
  isValidMonth,
  summarizeMonth,
  vacationAccount,
  workStatus,
  zurichDate,
  zurichInstant,
  zurichTime,
  type AbsenceLike,
  type AbsenceType,
  type Interval,
  type Schedule,
  type WeekMinutes,
} from "@/lib/worktime";

/* ------------------------------------------------------------------ */
/* Access                                                              */
/* ------------------------------------------------------------------ */

export function canTrackTime(actor: Actor) {
  return isPensora(actor) && actor.permissions.has("time.track");
}
export function canManageTime(actor: Actor) {
  return isPensora(actor) && actor.permissions.has("time.manage");
}
function assertTracker(actor: Actor) {
  if (!canTrackTime(actor)) throw new AuthzError();
}
function assertManager(actor: Actor) {
  if (!canManageTime(actor)) throw new AuthzError();
}

function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}

/** Pensora employees whose role currently has time tracking (and can log in). */
export async function listTrackedEmployees(actor: Actor) {
  assertManager(actor);
  const roles: Role[] = [];
  for (const r of PENSORA_ROLES) {
    const p = await loadPermissions(r);
    if (p.has("time.track") && p.has("role.login")) roles.push(r);
  }
  if (roles.length === 0) return [];
  return db
    .select({ id: users.id, firstName: users.firstName, lastName: users.lastName, role: users.role, status: users.status })
    .from(users)
    .where(and(inArray(users.role, roles), isNull(users.deletedAt)))
    .orderBy(asc(users.lastName), asc(users.firstName));
}

async function getEmployee(actor: Actor, userId: string) {
  assertManager(actor);
  const [u] = await db
    .select({ id: users.id, firstName: users.firstName, lastName: users.lastName, role: users.role, status: users.status })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .limit(1);
  if (!u || !PENSORA_ROLES.includes(u.role)) throw new NotFoundError("Mitarbeiter nicht gefunden.");
  return u;
}
export { getEmployee };

/* ------------------------------------------------------------------ */
/* Clock: Einloggen, Pause, Wieder anmelden, Feierabend                */
/* ------------------------------------------------------------------ */

type DayRow = typeof workDays.$inferSelect;
type BreakRow = typeof workBreaks.$inferSelect;

async function breaksOf(dayIds: string[], tx: Tx | typeof db = db): Promise<Map<string, BreakRow[]>> {
  const map = new Map<string, BreakRow[]>();
  if (dayIds.length === 0) return map;
  const rows = await tx.select().from(workBreaks).where(inArray(workBreaks.workDayId, dayIds)).orderBy(asc(workBreaks.startedAt));
  for (const b of rows) map.set(b.workDayId, [...(map.get(b.workDayId) ?? []), b]);
  return map;
}

/** Serializes clock actions per employee (double clicks, several tabs/devices). */
async function lockUser(tx: Tx, userId: string) {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
}

/**
 * A day without "Feierabend" from an earlier date: closed at the last recorded click
 * (only proven time counts) and flagged for a correction by Pensora GL.
 */
async function closeStaleDay(tx: Tx, actor: Actor, day: DayRow) {
  const brs = (await breaksOf([day.id], tx)).get(day.id) ?? [];
  const open = brs.find((b) => !b.endedAt);
  if (open) await tx.update(workBreaks).set({ endedAt: open.startedAt }).where(eq(workBreaks.id, open.id));
  const last = [day.startedAt, ...brs.flatMap((b) => [b.startedAt, b.endedAt ?? b.startedAt])].reduce((a, b) => (b > a ? b : a));
  await tx.update(workDays).set({ endedAt: last, autoClosed: true, updatedAt: new Date() }).where(eq(workDays.id, day.id));
  await logActivity({ actor, action: "time.auto_close", entityType: "time_work_day", entityId: day.id, summary: `Arbeitstag ${day.workDate} ohne Feierabend – automatisch beim letzten Eintrag (${zurichTime(last)}) beendet, Korrektur durch Pensora GL nötig` }, tx);
}

export type ClockAction = "start" | "pause" | "resume" | "end";

export async function clock(actor: Actor, action: ClockAction): Promise<string> {
  assertTracker(actor);
  try {
    return await db.transaction(async (tx) => {
      await lockUser(tx, actor.id);
      const now = new Date();
      const today = zurichDate(now);
      const [open] = await tx.select().from(workDays).where(and(eq(workDays.userId, actor.id), isNull(workDays.endedAt))).limit(1);
      const openToday = open && open.workDate === today ? open : null;

      if (action === "start") {
        if (openToday) throw new ValidationError("Sie sind bereits eingeloggt.");
        if (open) await closeStaleDay(tx, actor, open);
        const [done] = await tx.select({ id: workDays.id }).from(workDays).where(and(eq(workDays.userId, actor.id), eq(workDays.workDate, today))).limit(1);
        if (done) throw new ValidationError("Für heute wurde bereits Feierabend erfasst. Korrekturen nimmt die Pensora GL vor.");
        await tx.insert(workDays).values({ userId: actor.id, workDate: today, startedAt: now });
        return "Eingeloggt – die Arbeitszeit läuft.";
      }

      if (!openToday) throw new ValidationError(open ? "Der letzte Arbeitstag wurde nicht abgeschlossen. Bitte neu einloggen." : "Sie sind nicht eingeloggt.");
      const [openBreak] = await tx.select().from(workBreaks).where(and(eq(workBreaks.workDayId, openToday.id), isNull(workBreaks.endedAt))).limit(1);

      if (action === "pause") {
        if (openBreak) throw new ValidationError("Sie sind bereits in der Pause.");
        await tx.insert(workBreaks).values({ workDayId: openToday.id, startedAt: now });
        return "Pause gestartet – die Arbeitszeit ist unterbrochen.";
      }
      if (action === "resume") {
        if (!openBreak) throw new ValidationError("Sie sind nicht in der Pause.");
        await tx.update(workBreaks).set({ endedAt: now }).where(eq(workBreaks.id, openBreak.id));
        return "Wieder angemeldet – die Arbeitszeit läuft.";
      }
      // end
      if (openBreak) await tx.update(workBreaks).set({ endedAt: now }).where(eq(workBreaks.id, openBreak.id));
      await tx.update(workDays).set({ endedAt: now, updatedAt: now }).where(eq(workDays.id, openToday.id));
      return "Feierabend erfasst. Schönen Abend!";
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new ValidationError("Diese Aktion wurde bereits erfasst.");
    throw e;
  }
}

/** Data for the clock page (status, today's times). The UI keeps counting from these server values. */
export async function getClockState(actor: Actor) {
  assertTracker(actor);
  const now = new Date();
  const today = zurichDate(now);
  const days = await db
    .select()
    .from(workDays)
    .where(and(eq(workDays.userId, actor.id), or(eq(workDays.workDate, today), isNull(workDays.endedAt))))
    .orderBy(desc(workDays.workDate));
  const todayRow = days.find((d) => d.workDate === today) ?? null;
  const stale = days.find((d) => d.workDate !== today && !d.endedAt) ?? null;
  const brs = todayRow ? (await breaksOf([todayRow.id])).get(todayRow.id) ?? [] : [];
  const [schedules, abs] = await Promise.all([loadSchedules(actor.id), loadAbsences(actor.id, today, today)]);
  const month = summarizeMonth(today.slice(0, 7), today, todayRow ? [{ workDate: today, netMs: 0 }] : [], schedules, abs);
  const t = month.days.find((d) => d.date === today)!;
  return {
    serverNow: now.toISOString(),
    today,
    status: workStatus(todayRow, brs),
    startedAt: todayRow?.startedAt.toISOString() ?? null,
    endedAt: todayRow?.endedAt?.toISOString() ?? null,
    breaks: brs.map((b) => ({ startedAt: b.startedAt.toISOString(), endedAt: b.endedAt?.toISOString() ?? null })),
    targetMinutes: t.targetMinutes,
    absenceType: t.absenceType,
    staleDate: stale?.workDate ?? null,
  };
}

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

async function loadSchedules(userId: string): Promise<Schedule[]> {
  const rows = await db.select().from(workSchedules).where(eq(workSchedules.userId, userId)).orderBy(asc(workSchedules.validFrom));
  return rows.map((r) => ({ validFrom: r.validFrom, minutes: [r.mon, r.tue, r.wed, r.thu, r.fri, r.sat, r.sun] as WeekMinutes }));
}

async function loadAbsences(userId: string, from: string, to: string) {
  return db
    .select()
    .from(absences)
    .where(and(eq(absences.userId, userId), lte(absences.startDate, to), gte(absences.endDate, from)))
    .orderBy(asc(absences.startDate));
}

async function loadDays(userId: string, from: string, to: string) {
  const days = await db
    .select()
    .from(workDays)
    .where(and(eq(workDays.userId, userId), gte(workDays.workDate, from), lte(workDays.workDate, to)))
    .orderBy(asc(workDays.workDate));
  const brs = await breaksOf(days.map((d) => d.id));
  return days.map((d) => ({ ...d, breaks: brs.get(d.id) ?? [] }));
}

export type MonthDetail = Awaited<ReturnType<typeof monthReportFor>>;

async function monthReportFor(userId: string, month: string) {
  if (!isValidMonth(month)) throw new ValidationError("Ungültiger Monat.");
  const now = new Date();
  const today = zurichDate(now);
  const from = `${month}-01`, to = daysOfMonth(month).at(-1)!;
  const [days, schedules, abs] = await Promise.all([loadDays(userId, from, to), loadSchedules(userId), loadAbsences(userId, from, to)]);
  const entries = days.map((d) => {
    const dur = dayDurations(d as Interval, d.breaks as Interval[], now);
    return { workDate: d.workDate, netMs: dur.net, autoClosed: d.autoClosed, open: !d.endedAt, dur, day: d };
  });
  const summary = summarizeMonth(month, today, entries, schedules, abs);
  const byDate = new Map(entries.map((e) => [e.workDate, e]));
  return {
    summary,
    rows: summary.days.map((r) => {
      const e = byDate.get(r.date);
      return {
        ...r,
        dayId: e?.day.id ?? null,
        startedAt: e?.day.startedAt ?? null,
        endedAt: e?.day.endedAt ?? null,
        pauseMinutes: e ? Math.floor(e.dur.pause / 60_000) : 0,
        breaks: e?.day.breaks ?? [],
      };
    }),
    absences: abs,
  };
}

export async function myMonth(actor: Actor, month: string) {
  assertTracker(actor);
  return monthReportFor(actor.id, month);
}

export async function employeeMonth(actor: Actor, userId: string, month: string) {
  await getEmployee(actor, userId);
  return monthReportFor(userId, month);
}

/** Month totals for all employees (Pensora GL overview and CSV export). */
export async function teamMonth(actor: Actor, month: string) {
  const emps = await listTrackedEmployees(actor);
  const out = [];
  for (const e of emps) {
    const r = await monthReportFor(e.id, month);
    const vac = await vacationAccountFor(e.id, Number(month.slice(0, 4)));
    if (e.status !== "active" && r.summary.workDays === 0) continue;
    out.push({ ...e, summary: r.summary, vacation: vac.account, pendingRequests: vac.absences.filter((a) => a.status === "beantragt").length });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Corrections by Pensora GL (logged with user + timestamp)            */
/* ------------------------------------------------------------------ */

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export type CorrectionInput = {
  date: string;
  start: string;
  end: string;
  breaks: { start: string; end: string }[];
  reason: string;
};

function describeTimes(start: Date | null, end: Date | null, breaks: { startedAt: Date; endedAt: Date | null }[]) {
  const t = (d: Date | null) => (d ? zurichTime(d) : "offen");
  return `${t(start)}–${t(end)}${breaks.length ? `, Pausen ${breaks.map((b) => `${t(b.startedAt)}–${t(b.endedAt)}`).join(", ")}` : ""}`;
}

function parseCorrection(input: CorrectionInput) {
  const fe: Record<string, string> = {};
  if (!isValidDate(input.date)) fe.date = "Ungültiges Datum";
  if (!TIME_RE.test(input.start)) fe.start = "Zeit im Format HH:MM";
  if (!TIME_RE.test(input.end)) fe.end = "Zeit im Format HH:MM";
  if (input.reason.trim().length < 3) fe.reason = "Bitte Grund der Korrektur angeben";
  if (Object.keys(fe).length) throw new ValidationError("Bitte Eingaben prüfen.", fe);
  if (input.date > zurichDate(new Date())) throw new ValidationError("Zukünftige Tage können nicht erfasst werden.", { date: "Datum liegt in der Zukunft" });
  const start = zurichInstant(input.date, input.start);
  const end = zurichInstant(input.date, input.end);
  if (end <= start) throw new ValidationError("Das Ende muss nach dem Beginn liegen.", { end: "Muss nach dem Beginn liegen" });
  const breaks = input.breaks
    .filter((b) => b.start || b.end)
    .map((b, i) => {
      if (!TIME_RE.test(b.start) || !TIME_RE.test(b.end)) throw new ValidationError(`Pause ${i + 1}: Zeit im Format HH:MM angeben.`);
      const s = zurichInstant(input.date, b.start), e = zurichInstant(input.date, b.end);
      if (e <= s) throw new ValidationError(`Pause ${i + 1}: Das Ende muss nach dem Beginn liegen.`);
      if (s < start || e > end) throw new ValidationError(`Pause ${i + 1} liegt ausserhalb der Arbeitszeit.`);
      return { startedAt: s, endedAt: e };
    })
    .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  for (let i = 1; i < breaks.length; i++) if (breaks[i].startedAt < breaks[i - 1].endedAt) throw new ValidationError("Pausen dürfen sich nicht überschneiden.");
  return { start, end, breaks };
}

/** Creates or replaces the times of one day of an employee. */
export async function correctDay(actor: Actor, userId: string, input: CorrectionInput) {
  const emp = await getEmployee(actor, userId);
  const p = parseCorrection(input);
  try {
    await db.transaction(async (tx) => {
      await lockUser(tx, userId);
      const [existing] = await tx.select().from(workDays).where(and(eq(workDays.userId, userId), eq(workDays.workDate, input.date))).limit(1);
      let dayId: string;
      let before = "kein Eintrag";
      if (existing) {
        const old = (await breaksOf([existing.id], tx)).get(existing.id) ?? [];
        before = describeTimes(existing.startedAt, existing.endedAt, old);
        await tx.delete(workBreaks).where(eq(workBreaks.workDayId, existing.id));
        await tx.update(workDays).set({ startedAt: p.start, endedAt: p.end, autoClosed: false, updatedAt: new Date() }).where(eq(workDays.id, existing.id));
        dayId = existing.id;
      } else {
        const [d] = await tx.insert(workDays).values({ userId, workDate: input.date, startedAt: p.start, endedAt: p.end }).returning({ id: workDays.id });
        dayId = d.id;
      }
      if (p.breaks.length) await tx.insert(workBreaks).values(p.breaks.map((b) => ({ workDayId: dayId, ...b })));
      const after = describeTimes(p.start, p.end, p.breaks);
      await logActivity({
        actor,
        action: existing ? "time.correct" : "time.create",
        entityType: "time_work_day",
        entityId: dayId,
        summary: `Arbeitszeit ${emp.firstName} ${emp.lastName}, ${input.date} ${existing ? "korrigiert" : "nachgetragen"}: ${after}. Grund: ${input.reason.trim()}`,
        changes: { zeiten: { from: before, to: after }, grund: { from: null, to: input.reason.trim() } },
      }, tx);
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new ValidationError("Für diesen Mitarbeiter läuft bereits eine andere Erfassung.");
    throw e;
  }
}

export async function deleteDay(actor: Actor, userId: string, date: string, reason: string) {
  const emp = await getEmployee(actor, userId);
  if (reason.trim().length < 3) throw new ValidationError("Bitte Grund angeben.", { reason: "Bitte Grund angeben" });
  await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(workDays).where(and(eq(workDays.userId, userId), eq(workDays.workDate, date))).limit(1);
    if (!existing) throw new NotFoundError("Kein Eintrag für diesen Tag.");
    const old = (await breaksOf([existing.id], tx)).get(existing.id) ?? [];
    await tx.delete(workDays).where(eq(workDays.id, existing.id));
    const before = describeTimes(existing.startedAt, existing.endedAt, old);
    await logActivity({ actor, action: "time.delete", entityType: "time_work_day", entityId: existing.id, summary: `Arbeitszeit ${emp.firstName} ${emp.lastName}, ${date} gelöscht (${before}). Grund: ${reason.trim()}`, changes: { zeiten: { from: before, to: null }, grund: { from: null, to: reason.trim() } } }, tx);
  });
}

/** Correction history of an employee (from the central activity log). */
export async function correctionLog(actor: Actor, userId: string, dayIds: string[]) {
  await getEmployee(actor, userId);
  if (dayIds.length === 0) return [];
  return db
    .select({ id: activityLog.id, summary: activityLog.summary, actorLabel: activityLog.actorLabel, createdAt: activityLog.createdAt })
    .from(activityLog)
    .where(and(eq(activityLog.entityType, "time_work_day"), inArray(activityLog.entityId, dayIds)))
    .orderBy(desc(activityLog.createdAt))
    .limit(100);
}

/* ------------------------------------------------------------------ */
/* Target time and vacation entitlement                                */
/* ------------------------------------------------------------------ */

export async function getSchedules(actor: Actor, userId: string) {
  await getEmployee(actor, userId);
  return loadSchedules(userId);
}

export async function setSchedule(actor: Actor, userId: string, validFrom: string, minutes: number[]) {
  const emp = await getEmployee(actor, userId);
  if (!isValidDate(validFrom)) throw new ValidationError("Bitte gültiges Datum angeben.", { validFrom: "Ungültiges Datum" });
  if (minutes.length !== 7 || minutes.some((m) => !Number.isFinite(m) || m < 0 || m > 24 * 60)) throw new ValidationError("Sollzeit pro Tag zwischen 0:00 und 24:00 angeben.");
  const [mon, tue, wed, thu, fri, sat, sun] = minutes.map((m) => Math.round(m));
  await db
    .insert(workSchedules)
    .values({ userId, validFrom, mon, tue, wed, thu, fri, sat, sun, createdBy: actor.id })
    .onConflictDoUpdate({ target: [workSchedules.userId, workSchedules.validFrom], set: { mon, tue, wed, thu, fri, sat, sun, createdBy: actor.id, createdAt: new Date() } });
  const week = [mon, tue, wed, thu, fri, sat, sun].map((m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`).join(" / ");
  await logActivity({ actor, action: "time.schedule", entityType: "time_schedule", entityId: userId, summary: `Sollarbeitszeit ${emp.firstName} ${emp.lastName} ab ${validFrom}: Mo–So ${week} h` });
}

async function entitlementFor(userId: string, year: number): Promise<number | null> {
  const [row] = await db
    .select()
    .from(vacationEntitlements)
    .where(and(eq(vacationEntitlements.userId, userId), lte(vacationEntitlements.year, year)))
    .orderBy(desc(vacationEntitlements.year))
    .limit(1);
  return row ? Number(row.days) : null;
}

export async function setEntitlement(actor: Actor, userId: string, year: number, days: number) {
  const emp = await getEmployee(actor, userId);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new ValidationError("Ungültiges Jahr.", { year: "Ungültiges Jahr" });
  if (!Number.isFinite(days) || days < 0 || days > 100 || Math.round(days * 2) !== days * 2) throw new ValidationError("Ferienanspruch in ganzen oder halben Tagen (0–100) angeben.", { days: "Ganze oder halbe Tage" });
  await db
    .insert(vacationEntitlements)
    .values({ userId, year, days: String(days), updatedBy: actor.id })
    .onConflictDoUpdate({ target: [vacationEntitlements.userId, vacationEntitlements.year], set: { days: String(days), updatedBy: actor.id, updatedAt: new Date() } });
  await logActivity({ actor, action: "time.entitlement", entityType: "time_vacation", entityId: userId, summary: `Ferienanspruch ${emp.firstName} ${emp.lastName} ${year}: ${days} Tage` });
}

async function vacationAccountFor(userId: string, year: number) {
  const today = zurichDate(new Date());
  const [ent, schedules, abs] = await Promise.all([
    entitlementFor(userId, year),
    loadSchedules(userId),
    loadAbsences(userId, `${year}-01-01`, `${year}-12-31`),
  ]);
  return { entitlementSet: ent !== null, account: vacationAccount(year, today, ent ?? 0, schedules, abs as AbsenceLike[]), absences: abs };
}

export async function myVacation(actor: Actor, year: number) {
  assertTracker(actor);
  const today = zurichDate(new Date());
  const [v, upcoming] = await Promise.all([
    vacationAccountFor(actor.id, year),
    db.select().from(absences).where(and(eq(absences.userId, actor.id), gte(absences.endDate, today))).orderBy(asc(absences.startDate)),
  ]);
  return { ...v, upcoming };
}

export async function employeeVacation(actor: Actor, userId: string, year: number) {
  await getEmployee(actor, userId);
  return vacationAccountFor(userId, year);
}

/* ------------------------------------------------------------------ */
/* Absences                                                            */
/* ------------------------------------------------------------------ */

export type AbsenceInput = { type: AbsenceType; startDate: string; endDate: string; halfDay: boolean; note: string };

function parseAbsence(input: AbsenceInput) {
  const fe: Record<string, string> = {};
  if (!(input.type in ABSENCE_TYPE_LABELS)) fe.type = "Ungültige Art";
  if (!isValidDate(input.startDate)) fe.startDate = "Ungültiges Datum";
  const endDate = input.endDate || input.startDate;
  if (!isValidDate(endDate)) fe.endDate = "Ungültiges Datum";
  if (Object.keys(fe).length) throw new ValidationError("Bitte Eingaben prüfen.", fe);
  if (endDate < input.startDate) throw new ValidationError("Das Enddatum liegt vor dem Startdatum.", { endDate: "Vor dem Startdatum" });
  if (input.halfDay && endDate !== input.startDate) throw new ValidationError("Ein halber Tag ist nur für einen einzelnen Tag möglich.", { halfDay: "Nur für einen einzelnen Tag" });
  if (Number(endDate.slice(0, 4)) - Number(input.startDate.slice(0, 4)) > 1) throw new ValidationError("Zeitraum zu lang.");
  return { ...input, endDate, note: input.note.trim().slice(0, 500) || null };
}

/** Two absences of the same employee may not overlap, except public holidays (e.g. a holiday within vacation). */
async function assertNoOverlap(userId: string, a: { type: AbsenceType; startDate: string; endDate: string }, tx: Tx | typeof db = db) {
  if (a.type === "feiertag") return;
  const rows = await tx
    .select({ id: absences.id, type: absences.type })
    .from(absences)
    .where(and(eq(absences.userId, userId), inArray(absences.status, ["beantragt", "genehmigt"]), lte(absences.startDate, a.endDate), gte(absences.endDate, a.startDate)));
  if (rows.some((r) => r.type !== "feiertag")) throw new ValidationError("In diesem Zeitraum besteht bereits eine Abwesenheit oder ein Ferienantrag.");
}

async function glUserIds() {
  const managers: Role[] = [];
  for (const r of PENSORA_ROLES) if ((await loadPermissions(r)).has("time.manage")) managers.push(r);
  if (managers.length === 0) return [];
  const rows = await db.select({ id: users.id }).from(users).where(and(inArray(users.role, managers), eq(users.status, "active"), isNull(users.deletedAt)));
  return rows.map((r) => r.id);
}

const range = (a: { startDate: string; endDate: string; halfDay: boolean }) =>
  `${a.startDate}${a.endDate !== a.startDate ? ` bis ${a.endDate}` : ""}${a.halfDay ? " (halber Tag)" : ""}`;

/** Employee requests vacation; Pensora GL has to approve it. */
export async function requestVacation(actor: Actor, input: Omit<AbsenceInput, "type">) {
  assertTracker(actor);
  const a = parseAbsence({ ...input, type: "ferien" });
  await db.transaction(async (tx) => {
    await lockUser(tx, actor.id);
    await assertNoOverlap(actor.id, a, tx);
    const [row] = await tx.insert(absences).values({ userId: actor.id, type: "ferien", status: "beantragt", startDate: a.startDate, endDate: a.endDate, halfDay: a.halfDay, note: a.note, requestedBy: actor.id }).returning({ id: absences.id });
    await logActivity({ actor, action: "time.vacation_request", entityType: "time_absence", entityId: row.id, summary: `Ferienantrag ${actor.firstName} ${actor.lastName}: ${range(a)}` }, tx);
  });
  await notify(await glUserIds(), { title: "Neuer Ferienantrag", body: `${actor.firstName} ${actor.lastName}: ${range(a)}`, link: "/zeiterfassung/abwesenheiten" });
}

/** Employee withdraws an own request that was not decided yet. */
export async function withdrawRequest(actor: Actor, absenceId: string) {
  assertTracker(actor);
  const res = await db
    .update(absences)
    .set({ status: "storniert", updatedAt: new Date() })
    .where(and(eq(absences.id, absenceId), eq(absences.userId, actor.id), eq(absences.status, "beantragt")))
    .returning();
  if (res.length === 0) throw new ValidationError("Der Antrag kann nicht mehr zurückgezogen werden.");
  await logActivity({ actor, action: "time.vacation_withdraw", entityType: "time_absence", entityId: absenceId, summary: `Ferienantrag zurückgezogen: ${range(res[0])}` });
}

/** Pensora GL records an absence directly (approved). userId "alle" = all employees (e.g. public holiday). */
export async function createAbsence(actor: Actor, userId: string, input: AbsenceInput) {
  assertManager(actor);
  const a = parseAbsence(input);
  const targets = userId === "alle" ? (await listTrackedEmployees(actor)).filter((e) => e.status === "active") : [await getEmployee(actor, userId)];
  if (userId === "alle" && a.type !== "feiertag") throw new ValidationError("Für alle Mitarbeiter gleichzeitig können nur Feiertage erfasst werden.");
  await db.transaction(async (tx) => {
    for (const emp of targets) {
      await lockUser(tx, emp.id);
      await assertNoOverlap(emp.id, a, tx).catch((e) => {
        if (e instanceof ValidationError) throw new ValidationError(`${emp.firstName} ${emp.lastName}: ${e.message}`);
        throw e;
      });
      const [row] = await tx
        .insert(absences)
        .values({ userId: emp.id, type: a.type, status: "genehmigt", startDate: a.startDate, endDate: a.endDate, halfDay: a.halfDay, note: a.note, requestedBy: actor.id, decidedBy: actor.id, decidedAt: new Date() })
        .returning({ id: absences.id });
      await logActivity({ actor, action: "time.absence_create", entityType: "time_absence", entityId: row.id, summary: `${ABSENCE_TYPE_LABELS[a.type]} für ${emp.firstName} ${emp.lastName} erfasst: ${range(a)}` }, tx);
    }
  });
  return targets.length;
}

export async function decideAbsence(actor: Actor, absenceId: string, approve: boolean, note: string) {
  assertManager(actor);
  const [a] = await db.select().from(absences).where(eq(absences.id, absenceId)).limit(1);
  if (!a) throw new NotFoundError("Antrag nicht gefunden.");
  const emp = await getEmployee(actor, a.userId);
  if (a.status !== "beantragt") throw new ValidationError("Dieser Antrag wurde bereits entschieden.");
  const res = await db
    .update(absences)
    .set({ status: approve ? "genehmigt" : "abgelehnt", decidedBy: actor.id, decidedAt: new Date(), decisionNote: note.trim().slice(0, 500) || null, updatedAt: new Date() })
    .where(and(eq(absences.id, absenceId), eq(absences.status, "beantragt")))
    .returning({ id: absences.id });
  if (res.length === 0) throw new ValidationError("Dieser Antrag wurde bereits entschieden.");
  await logActivity({ actor, action: approve ? "time.vacation_approve" : "time.vacation_reject", entityType: "time_absence", entityId: absenceId, summary: `Ferienantrag ${emp.firstName} ${emp.lastName} (${range(a)}) ${approve ? "genehmigt" : "abgelehnt"}${note.trim() ? `: ${note.trim()}` : ""}` });
  await notify([a.userId], { title: approve ? "Ferien genehmigt" : "Ferienantrag abgelehnt", body: `${range(a)}${note.trim() ? ` – ${note.trim()}` : ""}`, link: "/zeiterfassung/ferien" });
}

/** Pensora GL cancels an approved absence (e.g. vacation not taken). */
export async function cancelAbsence(actor: Actor, absenceId: string, reason: string) {
  assertManager(actor);
  if (reason.trim().length < 3) throw new ValidationError("Bitte Grund angeben.", { reason: "Bitte Grund angeben" });
  const [a] = await db.select().from(absences).where(eq(absences.id, absenceId)).limit(1);
  if (!a) throw new NotFoundError("Abwesenheit nicht gefunden.");
  const emp = await getEmployee(actor, a.userId);
  if (a.status === "storniert" || a.status === "abgelehnt") throw new ValidationError("Diese Abwesenheit ist nicht mehr aktiv.");
  await db.update(absences).set({ status: "storniert", decisionNote: reason.trim().slice(0, 500), updatedAt: new Date() }).where(eq(absences.id, absenceId));
  await logActivity({ actor, action: "time.absence_cancel", entityType: "time_absence", entityId: absenceId, summary: `${ABSENCE_TYPE_LABELS[a.type]} ${emp.firstName} ${emp.lastName} (${range(a)}) storniert. Grund: ${reason.trim()}` });
  if (a.type === "ferien") await notify([a.userId], { title: "Ferien storniert", body: `${range(a)} – ${reason.trim()}`, link: "/zeiterfassung/ferien" });
}

/** Open vacation requests and upcoming absences of all employees (Pensora GL). */
export async function absenceOverview(actor: Actor) {
  const emps = await listTrackedEmployees(actor);
  if (emps.length === 0) return { pending: [], upcoming: [] };
  const names = new Map(emps.map((e) => [e.id, `${e.lastName} ${e.firstName}`]));
  const today = zurichDate(new Date());
  const rows = await db
    .select()
    .from(absences)
    .where(and(inArray(absences.userId, emps.map((e) => e.id)), or(eq(absences.status, "beantragt"), and(eq(absences.status, "genehmigt"), gte(absences.endDate, today)))))
    .orderBy(asc(absences.startDate));
  const withName = rows.map((r) => ({ ...r, name: names.get(r.userId) ?? "" }));
  return { pending: withName.filter((r) => r.status === "beantragt"), upcoming: withName.filter((r) => r.status === "genehmigt") };
}
