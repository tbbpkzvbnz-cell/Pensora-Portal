import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { Badge, Card, PageHeader, btn } from "@/components/ui";
import { NotFoundError, ROLE_LABELS } from "@/server/authz";
import { formatDateTime } from "@/lib/format";
import { WEEKDAYS_SHORT, formatMinutes, isValidDate, isValidMonth, monthLabel, scheduleFor, weekdayIndex, zurichDate, zurichTime } from "@/lib/worktime";
import { correctionLog, employeeMonth, employeeVacation, getEmployee, getSchedules } from "@/server/services/worktime";
import { requireTimeAccess } from "../../guard";
import { TimeTabs } from "../../tabs";
import { MonthNav, MonthStats, MonthTable } from "../../month-view";
import { VacationStats } from "../../vacation-stats";
import { AbsenceTable } from "../../absence-list";
import { AbsenceActions } from "../../decide";
import { AbsenceForm, CorrectionForm, DeleteDayForm, EntitlementForm, ScheduleForm } from "./forms";

export const metadata: Metadata = { title: "Zeiterfassung – Mitarbeiter" };

const dmy = (d: string) => d.split("-").reverse().join(".");

export default async function EmployeeTimePage({ params, searchParams }: PageProps<"/zeiterfassung/mitarbeiter/[id]">) {
  const actor = await requireTimeAccess("manage");
  const { id } = await params;
  const sp = await searchParams;
  const emp = await getEmployee(actor, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const today = zurichDate(new Date());
  const month = isValidMonth(String(sp.monat ?? "")) ? String(sp.monat) : today.slice(0, 7);
  const tag = String(sp.tag ?? "");
  const selected = isValidDate(tag) && tag.startsWith(month) && tag <= today ? tag : null;
  const year = Number(month.slice(0, 4));
  const [detail, vac, schedules] = await Promise.all([employeeMonth(actor, id, month), employeeVacation(actor, id, year), getSchedules(actor, id)]);
  const log = await correctionLog(actor, id, detail.rows.filter((r) => r.dayId).map((r) => r.dayId!));
  const sel = selected ? detail.rows.find((r) => r.date === selected)! : null;
  const current = scheduleFor(today, schedules);
  const href = (q: Record<string, string>) => `/zeiterfassung/mitarbeiter/${id}?${new URLSearchParams({ monat: month, ...q })}`;
  const name = `${emp.firstName} ${emp.lastName}`;
  return (
    <>
      <PageHeader
        title={name}
        subtitle={<>{ROLE_LABELS[emp.role]} {emp.status !== "active" && <Badge>Deaktiviert</Badge>}</>}
        breadcrumb={[{ href: "/zeiterfassung/mitarbeiter", label: "Zeiterfassung" }]}
        actions={<a href={`/api/zeiterfassung/export?monat=${month}&mitarbeiter=${id}`} className={btn.secondary}><Download className="h-4 w-4" aria-hidden /> Monat als CSV / Excel</a>}
      />
      <TimeTabs actor={actor} active="mitarbeiter" />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card title="Monatsübersicht" actions={<MonthNav month={month} hrefFor={(m) => `/zeiterfassung/mitarbeiter/${id}?monat=${m}`} />}>
            <div className="space-y-5">
              <MonthStats detail={detail} />
              <MonthTable
                detail={detail}
                action={(date, hasEntry) => date <= today ? <Link href={href({ tag: date }) + "#korrektur"} className="text-sm font-medium text-brand-700 hover:underline">{hasEntry ? "Korrigieren" : "Nachtragen"}</Link> : null}
              />
            </div>
          </Card>
          <Card title={`Ferien und Abwesenheiten ${year}`}>
            <div className="space-y-5">
              <VacationStats account={vac.account} entitlementSet={vac.entitlementSet} />
              <AbsenceTable rows={vac.absences.map((a) => ({ ...a, name }))} action={(a) => <AbsenceActions a={a} />} empty="Keine Abwesenheiten in diesem Jahr." />
            </div>
          </Card>
          <Card title="Korrekturprotokoll">
            {log.length === 0 ? <p className="text-sm text-muted">Keine Korrekturen in {monthLabel(month)}.</p> : (
              <ul className="space-y-2 text-sm">
                {log.map((l) => <li key={l.id}><span className="text-muted">{formatDateTime(l.createdAt)} · {l.actorLabel ?? "System"}:</span> {l.summary}</li>)}
              </ul>
            )}
          </Card>
        </div>
        <div className="space-y-6">
          {sel && (
            <Card title={`${sel.hasEntry ? "Korrektur" : "Nachtrag"} ${WEEKDAYS_SHORT[weekdayIndex(sel.date)]} ${dmy(sel.date)}`} className="scroll-mt-24" actions={<Link href={href({})} className="text-sm text-muted hover:text-ink">Schliessen</Link>}>
              <div id="korrektur" className="space-y-5">
                <p className="text-sm text-muted">Korrekturen werden mit Benutzer, Zeitpunkt und Grund protokolliert.</p>
                <CorrectionForm
                  key={sel.date}
                  userId={id}
                  day={{
                    date: sel.date,
                    start: sel.startedAt ? zurichTime(sel.startedAt) : "",
                    end: sel.endedAt ? zurichTime(sel.endedAt) : "",
                    breaks: sel.breaks.map((b) => ({ start: zurichTime(b.startedAt), end: b.endedAt ? zurichTime(b.endedAt) : "" })),
                  }}
                />
                {sel.hasEntry && <div className="border-t border-line pt-4"><DeleteDayForm userId={id} date={sel.date} /></div>}
              </div>
            </Card>
          )}
          <Card title="Sollarbeitszeit">
            <p className="mb-3 text-sm text-muted">
              Aktuell: {current.map((m, i) => `${WEEKDAYS_SHORT[i]} ${formatMinutes(m, { unit: false })}`).join(" · ")} h
              {schedules.length === 0 && " (Standard, noch nicht individuell hinterlegt)"}
            </p>
            <ScheduleForm userId={id} current={current} today={today} />
            {schedules.length > 0 && (
              <ul className="mt-4 space-y-1 border-t border-line pt-3 text-xs text-muted">
                {[...schedules].reverse().map((s) => <li key={s.validFrom}>ab {dmy(s.validFrom)}: {s.minutes.map((m, i) => `${WEEKDAYS_SHORT[i]} ${formatMinutes(m, { unit: false })}`).join(" · ")}</li>)}
              </ul>
            )}
          </Card>
          <Card title="Ferienanspruch">
            <EntitlementForm userId={id} year={year} days={vac.entitlementSet ? vac.account.entitlement : null} />
          </Card>
          <Card title="Abwesenheit erfassen">
            <AbsenceForm userId={id} />
          </Card>
        </div>
      </div>
    </>
  );
}
