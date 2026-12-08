import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { Badge, Card, EmptyRow, PageHeader, Table, Td, Th, btn } from "@/components/ui";
import { ROLE_LABELS } from "@/server/authz";
import { formatDays, formatMinutes, isValidMonth, zurichDate } from "@/lib/worktime";
import { teamMonth } from "@/server/services/worktime";
import { requireTimeAccess } from "../guard";
import { TimeTabs } from "../tabs";
import { MonthNav } from "../month-view";

export const metadata: Metadata = { title: "Zeiterfassung – Mitarbeiter" };

export default async function TeamTimePage({ searchParams }: PageProps<"/zeiterfassung/mitarbeiter">) {
  const actor = await requireTimeAccess("manage");
  const sp = await searchParams;
  const month = isValidMonth(String(sp.monat ?? "")) ? String(sp.monat) : zurichDate(new Date()).slice(0, 7);
  const rows = await teamMonth(actor, month);
  return (
    <>
      <PageHeader title="Zeiterfassung" subtitle="Arbeitszeiten der Pensora-Mitarbeiter und des Backoffice" />
      <TimeTabs actor={actor} active="mitarbeiter" />
      <Card
        title="Monatsübersicht"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <MonthNav month={month} hrefFor={(m) => `/zeiterfassung/mitarbeiter?monat=${m}`} />
            <a href={`/api/zeiterfassung/export?monat=${month}`} className={btn.secondary}><Download className="h-4 w-4" aria-hidden /> CSV / Excel</a>
          </div>
        }
      >
        <Table>
          <thead>
            <tr><Th>Mitarbeiter</Th><Th>Rolle</Th><Th className="text-right">Soll Monat</Th><Th className="text-right">Ist</Th><Th className="text-right">Saldo</Th><Th className="text-right">Arbeitstage</Th><Th className="text-right">Ferien verfügbar</Th><Th>Hinweise</Th></tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={8} text="Keine Mitarbeiter mit Zeiterfassung." />}
            {rows.map((r) => {
              const s = r.summary;
              const fixes = s.days.filter((d) => d.autoClosed).length;
              return (
                <tr key={r.id} className="hover:bg-surface">
                  <Td><Link href={`/zeiterfassung/mitarbeiter/${r.id}?monat=${month}`} className="font-medium text-brand-700 hover:underline">{r.lastName} {r.firstName}</Link></Td>
                  <Td>{ROLE_LABELS[r.role]}</Td>
                  <Td className="text-right tabular-nums">{formatMinutes(s.targetMonthMinutes)}</Td>
                  <Td className="text-right tabular-nums">{formatMinutes(s.workedMinutes)}</Td>
                  <Td className={`text-right tabular-nums ${s.balanceMinutes < 0 ? "text-red-700" : "text-emerald-700"}`}>{formatMinutes(s.balanceMinutes, { signed: true })}{s.partial && <span className="block text-xs text-muted">bis heute</span>}</Td>
                  <Td className="text-right tabular-nums">{s.workDays}</Td>
                  <Td className="text-right tabular-nums">{formatDays(r.vacation.remaining)}</Td>
                  <Td>
                    <span className="flex flex-wrap gap-1">
                      {r.pendingRequests > 0 && <Badge tone="amber">{r.pendingRequests} Ferienantrag offen</Badge>}
                      {fixes > 0 && <Badge tone="red">{fixes} × Feierabend fehlte</Badge>}
                      {s.days.some((d) => d.open) && <Badge tone="green">eingeloggt</Badge>}
                      {r.status !== "active" && <Badge>Deaktiviert</Badge>}
                    </span>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
