import { NextResponse, type NextRequest } from "next/server";
import { getActor } from "@/server/auth/session";
import { AuthzError, NotFoundError } from "@/server/authz";
import { canManageTime, employeeMonth, getEmployee, teamMonth } from "@/server/services/worktime";
import { logActivity } from "@/server/audit";
import { toCsv } from "@/lib/csv";
import { ABSENCE_TYPE_LABELS, WEEKDAYS_SHORT, formatMinutes, isValidMonth, weekdayIndex, zurichTime } from "@/lib/worktime";

/** Monthly working hours as CSV (opens directly in Excel). Pensora GL only. */
export async function GET(req: NextRequest) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  if (!canManageTime(actor)) return NextResponse.json({ error: "Keine Berechtigung" }, { status: 403 });
  const month = req.nextUrl.searchParams.get("monat") ?? "";
  const userId = req.nextUrl.searchParams.get("mitarbeiter");
  if (!isValidMonth(month)) return NextResponse.json({ error: "Ungültiger Monat" }, { status: 400 });
  const h = (m: number, signed = false) => formatMinutes(m, { signed, unit: false });
  const dec = (m: number) => (m / 60).toFixed(2);
  try {
    let rows: (string | number | null)[][];
    let name: string;
    if (userId) {
      const emp = await getEmployee(actor, userId);
      const d = await employeeMonth(actor, userId, month);
      name = `${emp.lastName}-${emp.firstName}`;
      rows = [["Mitarbeiter", "Datum", "Tag", "Beginn", "Ende", "Pause (h:mm)", "Netto (h:mm)", "Netto (Std. dezimal)", "Soll (h:mm)", "Saldo (h:mm)", "Abwesenheit", "Hinweis"]];
      for (const r of d.rows) {
        if (!r.hasEntry && r.scheduleMinutes === 0 && !r.absenceType) continue;
        rows.push([
          `${emp.lastName} ${emp.firstName}`, r.date.split("-").reverse().join("."), WEEKDAYS_SHORT[weekdayIndex(r.date)],
          r.startedAt ? zurichTime(r.startedAt) : "", r.endedAt ? zurichTime(r.endedAt) : r.hasEntry ? "läuft" : "",
          r.hasEntry ? h(r.pauseMinutes) : "", r.hasEntry ? h(r.workedMinutes) : "", r.hasEntry ? dec(r.workedMinutes) : "",
          h(r.targetMinutes), r.counted ? h(r.balanceMinutes, true) : "",
          r.absenceType ? ABSENCE_TYPE_LABELS[r.absenceType] + (r.absenceShare < 1 ? " (½ Tag)" : "") : "", r.autoClosed ? "Feierabend fehlte" : "",
        ]);
      }
      const s = d.summary;
      rows.push([], ["Total", "", "", "", "", "", h(s.workedMinutes), dec(s.workedMinutes), h(s.targetMonthMinutes), h(s.balanceMinutes, true), "", s.partial ? "Monat läuft noch, Saldo bis heute" : ""]);
    } else {
      name = "alle";
      rows = [["Mitarbeiter", "Monat", "Soll (h:mm)", "Ist (h:mm)", "Ist (Std. dezimal)", "Saldo (h:mm)", "Arbeitstage", "Ferien verfügbar (Tage)", "Hinweis"]];
      for (const r of await teamMonth(actor, month)) {
        const s = r.summary;
        rows.push([`${r.lastName} ${r.firstName}`, month, h(s.targetMonthMinutes), h(s.workedMinutes), dec(s.workedMinutes), h(s.balanceMinutes, true), s.workDays, r.vacation.remaining, s.partial ? "Monat läuft noch, Saldo bis heute" : ""]);
      }
    }
    await logActivity({ actor, action: "export", entityType: "zeiterfassung", summary: `Export Arbeitszeiten ${month} (${userId ? name : "alle Mitarbeiter"})` });
    return new NextResponse(toCsv(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="pensora-arbeitszeit-${month}-${name.replace(/[^A-Za-z0-9-]/g, "_")}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof AuthzError) return NextResponse.json({ error: "Keine Berechtigung" }, { status: 403 });
    if (e instanceof NotFoundError) return NextResponse.json({ error: "Nicht gefunden" }, { status: 404 });
    console.error(e);
    return NextResponse.json({ error: "Fehler" }, { status: 500 });
  }
}
