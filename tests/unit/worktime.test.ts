import { describe, expect, it } from "vitest";
import {
  absenceOn,
  dayDurations,
  formatMinutes,
  summarizeMonth,
  vacationAccount,
  weekdayIndex,
  workStatus,
  zurichDate,
  zurichInstant,
  type AbsenceLike,
  type Schedule,
} from "@/lib/worktime";

const t = (iso: string) => new Date(iso);
const H = 3600_000;

describe("Arbeitszeit: Tagesberechnung", () => {
  it("subtracts breaks from net working time", () => {
    const d = dayDurations({ startedAt: t("2026-12-07T07:00:00Z"), endedAt: t("2026-12-07T16:00:00Z") }, [
      { startedAt: t("2026-12-07T11:00:00Z"), endedAt: t("2026-12-07T11:45:00Z") },
      { startedAt: t("2026-12-07T14:00:00Z"), endedAt: t("2026-12-07T14:15:00Z") },
    ], t("2026-12-07T20:00:00Z"));
    expect(d.gross).toBe(9 * H);
    expect(d.pause).toBe(1 * H);
    expect(d.net).toBe(8 * H);
  });
  it("keeps running until now while working and stops counting during an open break", () => {
    const day = { startedAt: t("2026-12-07T07:00:00Z"), endedAt: null };
    expect(dayDurations(day, [], t("2026-12-07T09:30:00Z")).net).toBe(2.5 * H);
    const br = [{ startedAt: t("2026-12-07T09:00:00Z"), endedAt: null }];
    expect(dayDurations(day, br, t("2026-12-07T09:30:00Z")).net).toBe(2 * H);
    expect(dayDurations(day, br, t("2026-12-07T10:30:00Z")).net).toBe(2 * H);
  });
  it("does not run on after Feierabend", () => {
    const d = dayDurations({ startedAt: t("2026-12-07T07:00:00Z"), endedAt: t("2026-12-07T15:00:00Z") }, [], t("2026-12-08T07:00:00Z"));
    expect(d.net).toBe(8 * H);
  });
  it("derives the status", () => {
    expect(workStatus(null, [])).toBe("nicht_eingeloggt");
    expect(workStatus({ startedAt: t("2026-12-07T07:00:00Z"), endedAt: null }, [])).toBe("am_arbeiten");
    expect(workStatus({ startedAt: t("2026-12-07T07:00:00Z"), endedAt: null }, [{ startedAt: t("2026-12-07T08:00:00Z"), endedAt: null }])).toBe("in_pause");
    expect(workStatus({ startedAt: t("2026-12-07T07:00:00Z"), endedAt: t("2026-12-07T08:00:00Z") }, [])).toBe("feierabend");
  });
  it("formats balances like the spec", () => {
    expect(formatMinutes(30, { signed: true })).toBe("+0:30 h");
    expect(formatMinutes(-30, { signed: true })).toBe("−0:30 h");
    expect(formatMinutes(168 * 60)).toBe("168:00 h");
  });
});

describe("Arbeitszeit: Zeitzone Europe/Zurich", () => {
  it("converts wall-clock time in winter and summer", () => {
    expect(zurichInstant("2026-12-07", "08:00").toISOString()).toBe("2026-12-07T07:00:00.000Z");
    expect(zurichInstant("2026-07-07", "08:00").toISOString()).toBe("2026-07-07T06:00:00.000Z");
  });
  it("uses the Zurich calendar day", () => {
    expect(zurichDate(t("2026-12-07T23:30:00Z"))).toBe("2026-12-08");
    expect(weekdayIndex("2026-12-07")).toBe(0); // Monday
  });
});

describe("Arbeitszeit: Monatssaldo", () => {
  const entries = (dates: string[], hours: number) => dates.map((workDate) => ({ workDate, netMs: hours * H }));
  it("sums the daily balances (8 h target, 8:30 h worked = +0:30)", () => {
    const s = summarizeMonth("2026-12", "2026-12-31", entries(["2026-12-01"], 8.5), [], []);
    expect(s.days.find((d) => d.date === "2026-12-01")!.balanceMinutes).toBe(30);
    const s2 = summarizeMonth("2026-12", "2026-12-31", entries(["2026-12-01"], 7.5), [], []);
    expect(s2.days.find((d) => d.date === "2026-12-01")!.balanceMinutes).toBe(-30);
  });
  it("computes the month target from the individual schedule (weekdays)", () => {
    // Dec 2026: 23 weekdays (Mon–Fri) -> 184 h by default
    expect(summarizeMonth("2026-12", "2027-01-15", [], [], []).targetMonthMinutes).toBe(23 * 480);
    const partTime: Schedule[] = [{ validFrom: "2026-01-01", minutes: [480, 480, 240, 0, 0, 0, 0] }];
    const s = summarizeMonth("2026-12", "2027-01-15", [], partTime, []);
    // Dec 2026: 4 Mondays, 5 Tuesdays, 5 Wednesdays
    expect(s.targetMonthMinutes).toBe(4 * 480 + 5 * 480 + 5 * 240);
  });
  it("uses the schedule valid on each day", () => {
    const sch: Schedule[] = [
      { validFrom: "2026-01-01", minutes: [480, 480, 480, 480, 480, 0, 0] },
      { validFrom: "2026-12-16", minutes: [360, 360, 360, 360, 360, 0, 0] },
    ];
    const s = summarizeMonth("2026-12", "2027-01-15", [], sch, []);
    expect(s.days.find((d) => d.date === "2026-12-15")!.targetMinutes).toBe(480);
    expect(s.days.find((d) => d.date === "2026-12-16")!.targetMinutes).toBe(360);
  });
  it("does not count future days or a running day into the balance", () => {
    expect(summarizeMonth("2026-12", "2026-12-01", [{ workDate: "2026-12-01", netMs: 3600_000, open: true }], [], []).balanceMinutes).toBe(0);
    const s = summarizeMonth("2026-12", "2026-12-02", entries(["2026-12-01"], 8), [], []);
    expect(s.balanceMinutes).toBe(0);
    expect(s.targetToDateMinutes).toBe(480);
    expect(s.partial).toBe(true);
  });
  it("approved absences never cause minus hours; requested ones do not count yet", () => {
    const abs: AbsenceLike[] = [
      { type: "ferien", status: "genehmigt", startDate: "2026-12-07", endDate: "2026-12-11", halfDay: false },
      { type: "krankheit", status: "genehmigt", startDate: "2026-12-14", endDate: "2026-12-14", halfDay: false },
      { type: "feiertag", status: "genehmigt", startDate: "2026-12-25", endDate: "2026-12-25", halfDay: false },
      { type: "ferien", status: "genehmigt", startDate: "2026-12-15", endDate: "2026-12-15", halfDay: true },
      { type: "ferien", status: "beantragt", startDate: "2026-12-16", endDate: "2026-12-16", halfDay: false },
    ];
    const s = summarizeMonth("2026-12", "2027-01-15", [], [], abs);
    const day = (d: string) => s.days.find((x) => x.date === d)!;
    expect(day("2026-12-08").balanceMinutes).toBe(0);
    expect(day("2026-12-14").balanceMinutes).toBe(0);
    expect(day("2026-12-25").balanceMinutes).toBe(0);
    expect(day("2026-12-15").targetMinutes).toBe(240);
    expect(day("2026-12-16").targetMinutes).toBe(480);
  });
  it("month balance = sum of daily balances (spec example: +7:30 h)", () => {
    // Feb 2027: 20 weekdays x 8 h = 160 h target; 7:30 h overtime on the first day
    const days = summarizeMonth("2027-02", "2027-03-15", [], [], []).days.filter((d) => d.targetMinutes > 0).map((d) => d.date);
    const worked = days.map((workDate, i) => ({ workDate, netMs: (i === 0 ? 480 + 450 : 480) * 60_000 }));
    const s = summarizeMonth("2027-02", "2027-03-15", worked, [], []);
    expect(s.targetMonthMinutes).toBe(160 * 60);
    expect(s.workedMinutes).toBe(167 * 60 + 30);
    expect(s.balanceMinutes).toBe(7 * 60 + 30);
    expect(s.workDays).toBe(20);
  });
});

describe("Ferienkonto", () => {
  it("deducts approved vacation by working days, half days and never on holidays; illness does not count", () => {
    const abs: AbsenceLike[] = [
      { type: "ferien", status: "genehmigt", startDate: "2026-12-21", endDate: "2027-01-01", halfDay: false }, // Mon..Fri next week
      { type: "feiertag", status: "genehmigt", startDate: "2026-12-25", endDate: "2026-12-25", halfDay: false },
      { type: "feiertag", status: "genehmigt", startDate: "2026-12-26", endDate: "2026-12-26", halfDay: false }, // Saturday
      { type: "ferien", status: "genehmigt", startDate: "2026-03-02", endDate: "2026-03-02", halfDay: true },
      { type: "krankheit", status: "genehmigt", startDate: "2026-04-06", endDate: "2026-04-10", halfDay: false },
      { type: "ferien", status: "beantragt", startDate: "2026-12-28", endDate: "2026-12-28", halfDay: false },
      { type: "ferien", status: "abgelehnt", startDate: "2026-11-02", endDate: "2026-11-06", halfDay: false },
    ];
    const acc = vacationAccount(2026, "2026-12-22", 25, [], abs);
    // Dec 21–31: 9 weekdays minus Christmas = 8; Mar 2 half day = 0.5. Taken until 22.12.: 21., 22. + 0.5
    expect(acc.taken).toBe(2.5);
    expect(acc.planned).toBe(6);
    expect(acc.pending).toBe(1);
    expect(acc.remaining).toBe(25 - 8.5);
  });
  it("counts only scheduled working days for part-time staff", () => {
    const sch: Schedule[] = [{ validFrom: "2026-01-01", minutes: [480, 480, 0, 0, 0, 0, 0] }];
    const abs: AbsenceLike[] = [{ type: "ferien", status: "genehmigt", startDate: "2026-12-07", endDate: "2026-12-13", halfDay: false }];
    expect(vacationAccount(2026, "2026-12-31", 10, sch, abs).taken).toBe(2);
  });
  it("lets a holiday override a half vacation day", () => {
    const abs: AbsenceLike[] = [
      { type: "ferien", status: "genehmigt", startDate: "2026-12-25", endDate: "2026-12-25", halfDay: true },
      { type: "feiertag", status: "genehmigt", startDate: "2026-12-25", endDate: "2026-12-25", halfDay: false },
    ];
    expect(absenceOn("2026-12-25", abs).type).toBe("feiertag");
    expect(vacationAccount(2026, "2026-12-31", 20, [], abs).taken).toBe(0);
  });
});

import { DEFAULT_GRANTS, PENSORA_ONLY_PERMISSIONS, ROLES } from "@/server/authz/permissions";
describe("Arbeitszeit: Berechtigungen", () => {
  it("only Pensora roles track time, only Pensora GL manages, brokers get nothing", () => {
    const holders = (p: "time.track" | "time.manage") => ROLES.filter((r) => DEFAULT_GRANTS[r].includes(p)).sort();
    expect(holders("time.track")).toEqual(["pensora_advisor", "pensora_backoffice", "pensora_closer", "pensora_gl"]);
    expect(holders("time.manage")).toEqual(["pensora_gl"]);
    for (const r of ["broker_gl", "broker_advisor"] as const) for (const p of PENSORA_ONLY_PERMISSIONS) expect(DEFAULT_GRANTS[r]).not.toContain(p);
  });
});
