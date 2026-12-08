import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Badge, EmptyRow, Stat, Table, Td, Th } from "@/components/ui";
import { ABSENCE_TYPE_LABELS, WEEKDAYS_SHORT, formatMinutes, monthLabel, shiftMonth, weekdayIndex, zurichTime } from "@/lib/worktime";
import type { MonthDetail } from "@/server/services/worktime";

export function MonthNav({ month, hrefFor }: { month: string; hrefFor: (m: string) => string }) {
  return (
    <div className="flex items-center gap-2">
      <Link href={hrefFor(shiftMonth(month, -1))} className="rounded-lg border border-line p-2 hover:bg-surface" aria-label="Vorheriger Monat"><ChevronLeft className="h-4 w-4" /></Link>
      <span className="min-w-36 text-center text-sm font-semibold" data-testid="month-label">{monthLabel(month)}</span>
      <Link href={hrefFor(shiftMonth(month, 1))} className="rounded-lg border border-line p-2 hover:bg-surface" aria-label="Nächster Monat"><ChevronRight className="h-4 w-4" /></Link>
    </div>
  );
}

export function MonthStats({ detail }: { detail: MonthDetail }) {
  const s = detail.summary;
  const bal = s.balanceMinutes;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Stat label="Gearbeitet" value={formatMinutes(s.workedMinutes)} />
      <Stat label="Sollarbeitszeit Monat" value={formatMinutes(s.targetMonthMinutes)} hint={s.partial ? `bis heute ${formatMinutes(s.targetToDateMinutes)}` : undefined} />
      <Stat label={s.partial ? "Monatssaldo (bis heute)" : "Monatssaldo"} value={<span className={bal < 0 ? "text-red-700" : "text-emerald-700"}>{formatMinutes(bal, { signed: true })}</span>} />
      <Stat label={bal < 0 ? "Minusstunden" : "Überstunden"} value={formatMinutes(Math.abs(bal))} />
      <Stat label="Erfasste Arbeitstage" value={s.workDays} />
    </div>
  );
}

const dmy = (d: string) => d.split("-").reverse().join(".");

/** Daily overview; `action` renders an optional cell (e.g. "Korrigieren" for Pensora GL). */
export function MonthTable({ detail, action }: { detail: MonthDetail; action?: (date: string, hasEntry: boolean) => React.ReactNode }) {
  const rows = detail.rows.filter((r) => r.hasEntry || r.scheduleMinutes > 0 || r.absenceType);
  const cols = action ? 9 : 8;
  return (
    <Table>
      <thead>
        <tr><Th>Datum</Th><Th>Beginn</Th><Th>Ende</Th><Th className="text-right">Pause</Th><Th className="text-right">Netto</Th><Th className="text-right">Soll</Th><Th className="text-right">Saldo</Th><Th>Bemerkung</Th>{action && <Th />}</tr>
      </thead>
      <tbody>
        {rows.length === 0 && <EmptyRow cols={cols} />}
        {rows.map((r) => (
          <tr key={r.date} className="hover:bg-surface" data-date={r.date}>
            <Td className="whitespace-nowrap">{WEEKDAYS_SHORT[weekdayIndex(r.date)]} {dmy(r.date)}</Td>
            <Td className="tabular-nums">{r.startedAt ? zurichTime(r.startedAt) : "–"}</Td>
            <Td className="tabular-nums">{r.endedAt ? zurichTime(r.endedAt) : r.hasEntry ? <Badge tone="green">läuft</Badge> : "–"}</Td>
            <Td className="text-right tabular-nums">{r.hasEntry ? formatMinutes(r.pauseMinutes, { unit: false }) : "–"}</Td>
            <Td className="text-right tabular-nums">{r.hasEntry ? formatMinutes(r.workedMinutes, { unit: false }) : "–"}</Td>
            <Td className="text-right tabular-nums">{formatMinutes(r.targetMinutes, { unit: false })}</Td>
            <Td className={`text-right tabular-nums ${r.counted ? (r.balanceMinutes < 0 ? "text-red-700" : r.balanceMinutes > 0 ? "text-emerald-700" : "") : "text-muted"}`}>{r.counted ? formatMinutes(r.balanceMinutes, { signed: true, unit: false }) : "–"}</Td>
            <Td>
              <span className="flex flex-wrap gap-1">
                {r.absenceType && <Badge tone="violet">{ABSENCE_TYPE_LABELS[r.absenceType]}{r.absenceShare < 1 ? " (½ Tag)" : ""}</Badge>}
                {r.autoClosed && <Badge tone="amber">Feierabend fehlte</Badge>}
              </span>
            </Td>
            {action && <Td className="text-right">{action(r.date, r.hasEntry)}</Td>}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
