import Link from "next/link";
import type { Metadata } from "next";
import { requireActor } from "@/server/auth/session";
import { ROLE_LABELS } from "@/server/authz";
import { dashboardData, glReport } from "@/server/services/dashboard";
import { listBrokers } from "@/server/services/brokers";
import { listAdvisorOptions } from "@/server/services/users";
import { sp1 } from "@/components/table-nav";
import { ButtonLink, Card, EmptyRow, PageHeader, Select, Stat, Table, Td, Th, btn } from "@/components/ui";
import { formatChf, formatDate, formatDateTime } from "@/lib/format";
import { OUTCOME_STATUS_LABELS, REVIEW_STATUS_LABELS } from "@/lib/labels";

export const metadata: Metadata = { title: "Dashboard" };

const statusLabel = (kind: string, s: string) =>
  kind === "review" ? REVIEW_STATUS_LABELS[s as keyof typeof REVIEW_STATUS_LABELS] : kind === "outcome" ? OUTCOME_STATUS_LABELS[s as keyof typeof OUTCOME_STATUS_LABELS] : "Antrag gestartet";

const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const actor = await requireActor("dashboard.view");
  const sp = await searchParams;
  const d = await dashboardData(actor);
  const r = actor.role;
  const rf = { year: Number(sp1(sp, "jahr")) || undefined, month: Number(sp1(sp, "monat")) || undefined, brokerFirmId: sp1(sp, "broker"), advisorId: sp1(sp, "berater") };
  const [report, brokers, advisors] = r === "pensora_gl" ? await Promise.all([glReport(actor, rf), listBrokers(actor), listAdvisorOptions(actor)]) : [null, [], []];
  const isAdvisor = r === "broker_advisor" || r === "pensora_advisor";
  return (
    <>
      <PageHeader
        title={`Guten Tag, ${actor.firstName}`}
        subtitle={ROLE_LABELS[r]}
        actions={actor.permissions.has("customers.create") && <ButtonLink href="/kunden/neu">Neuer Kunde</ButtonLink>}
      />

      {r === "pensora_gl" && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Kunden gesamt" value={d.customers.toLocaleString("de-CH")} hint={`${d.customersNew30} neu erfasst (30 Tage)`} href="/kunden" />
          <Stat label="Eingereichte Anträge" value={d.submitted} hint={`${d.inCapture} in Erfassung`} href="/antraege" />
          <Stat label="Ausstehende Rückmeldungen" value={d.waiting} href="/antraege?status=warten_auf_antwort" />
          <Stat label="Eröffnete Konten" value={d.opened} href="/antraege?status=konto_eroeffnet" />
          <Stat label="Eingegangene Gelder" value={formatChf(d.money?.received)} href="/portfolio" />
          <Stat label="Überweisungsaufträge (Betrag)" value={formatChf(d.money?.transferred)} hint="Summe erteilter Aufträge" href="/portfolio" />
          {d.backoffice && <Stat label="Neu zur Prüfung" value={d.backoffice.newIn} href="/pruefung?status=neu_eingegangen" />}
          {d.backoffice && <Stat label="Bereit zur Übermittlung" value={d.backoffice.ready} href="/pruefung?status=bereit_zur_uebermittlung" />}
        </div>
      )}

      {report && (
        <Card title="Auswertung nach Zeitraum" className="mb-6">
          <form className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Select name="jahr" defaultValue={String(report.year)} aria-label="Jahr">
              {report.years.map((y) => <option key={y} value={y}>{y}</option>)}
            </Select>
            <Select name="monat" defaultValue={report.month ? String(report.month) : ""} aria-label="Monat">
              <option value="">Ganzes Jahr</option>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </Select>
            <Select name="broker" defaultValue={rf.brokerFirmId ?? ""} aria-label="Brokerfirma">
              <option value="">Alle Brokerfirmen</option>
              <option value="pensora">Pensora (intern)</option>
              {brokers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
            <Select name="berater" defaultValue={rf.advisorId ?? ""} aria-label="Berater">
              <option value="">Alle Berater</option>
              {advisors.map((a) => <option key={a.id} value={a.id}>{`${a.name} (${a.firmName})`}</option>)}
            </Select>
            <div className="flex gap-2"><button className={btn.primary}>Anzeigen</button><Link href="/dashboard" className={btn.secondary}>Zurücksetzen</Link></div>
          </form>
          <div className="mb-5 grid gap-4 sm:grid-cols-2">
            <Stat label={`Eingegangene Gelder · ${report.month ? `${MONTHS[report.month - 1]} ` : ""}${report.year}`} value={formatChf(report.received)} hint="Nach Datum des Geldeingangs" />
            <Stat label={`Eingereichte Anträge · ${report.month ? `${MONTHS[report.month - 1]} ` : ""}${report.year}`} value={report.submitted} hint="Nach Übergabe an Pensora" />
          </div>
          <div className="-mx-5 -mb-5">
            <Table>
              <thead><tr><Th>Monat {report.year}</Th><Th className="text-right">Eingegangene Gelder</Th><Th className="text-right">Eingereichte Anträge</Th></tr></thead>
              <tbody>
                {report.byMonth.map((m) => (
                  <tr key={m.month} className={report.month === m.month ? "bg-brand-50 font-medium" : ""}>
                    <Td>{MONTHS[m.month - 1]}</Td>
                    <Td className="text-right tabular-nums">{formatChf(m.received)}</Td>
                    <Td className="text-right tabular-nums">{m.submitted}</Td>
                  </tr>
                ))}
                <tr className="font-semibold"><Td>Total {report.year}</Td><Td className="text-right tabular-nums">{formatChf(report.byMonth.reduce((s, m) => s + m.received, 0))}</Td><Td className="text-right tabular-nums">{report.byMonth.reduce((s, m) => s + m.submitted, 0)}</Td></tr>
              </tbody>
            </Table>
          </div>
        </Card>
      )}

      {r === "pensora_backoffice" && d.backoffice && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Eingegangene Dokumente zur Prüfung" value={d.docsToReview} hint={`${d.backoffice.newIn} neue Anträge`} href="/pruefung?status=neu_eingegangen" />
          <Stat label="Noch nicht bearbeitet / in Prüfung" value={d.backoffice.newIn + d.backoffice.inReview} href="/pruefung" />
          <Stat label="Bereit zur Übermittlung" value={d.backoffice.ready} href="/pruefung?status=bereit_zur_uebermittlung" />
          <Stat label="Bereits übermittelt" value={d.backoffice.transmitted} hint={`${d.backoffice.responses30} Rückmeldungen (30 Tage)`} href="/pruefung/uebermittlungen" />
        </div>
      )}

      {r === "broker_gl" && (
        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <Stat label="Eigene Berater" value={d.advisorCount ?? 0} href="/mitarbeiter" />
          <Stat label="Eigene Kunden" value={d.customers} href="/kunden" />
          <Stat label="Eingereichte Anträge" value={d.submitted} href="/antraege" />
        </div>
      )}

      {isAdvisor && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Eigene Kunden" value={d.customers} href="/kunden" />
          <Stat label="Eingereichte Anträge" value={d.submitted} href="/antraege" />
          <Stat label="Offene Kundenfälle" value={d.openCases} hint="Neu, unvollständig oder bereit" href="/kunden?status=unterlagen_unvollstaendig" />
          <Stat label="Konten eröffnet" value={d.opened} href="/antraege?status=konto_eroeffnet" />
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        {(r === "pensora_gl" || r === "broker_gl") && d.byAdvisor.length > 0 && (
          <Card title={r === "broker_gl" ? "Kunden nach Mitarbeitern" : "Übersicht nach Beratern"}>
            <div className="-m-5">
              <Table>
                <thead><tr><Th>Berater</Th>{r === "pensora_gl" && <Th>Broker</Th>}<Th className="text-right">Kunden</Th><Th className="text-right">Anträge</Th></tr></thead>
                <tbody>
                  {d.byAdvisor.map((a) => (
                    <tr key={a.name + a.broker}><Td>{a.name}</Td>{r === "pensora_gl" && <Td>{a.broker ?? "Pensora"}</Td>}<Td className="text-right tabular-nums">{a.customers}</Td><Td className="text-right tabular-nums">{a.submitted}</Td></tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </Card>
        )}
        {r === "pensora_gl" && (
          <Card title="Übersicht nach Brokerfirmen">
            <div className="-m-5">
              <Table>
                <thead><tr><Th>Brokerfirma</Th><Th className="text-right">Kunden</Th><Th className="text-right">Anträge</Th></tr></thead>
                <tbody>
                  {d.byBroker.length === 0 && <EmptyRow cols={3} />}
                  {d.byBroker.map((b) => <tr key={b.name ?? "p"}><Td>{b.name ?? "Pensora (intern)"}</Td><Td className="text-right tabular-nums">{b.customers}</Td><Td className="text-right tabular-nums">{b.submitted}</Td></tr>)}
                </tbody>
              </Table>
            </div>
          </Card>
        )}
        {r !== "pensora_backoffice" && (
          <Card title="Neueste Kundenaktivitäten">
            <ul className="divide-y divide-line text-sm">
              {d.recentActivity.length === 0 && <li className="py-2 text-muted">Noch keine Aktivitäten.</li>}
              {d.recentActivity.map((a) => (
                <li key={a.id} className="py-2">
                  <Link href={`/kunden/${a.customerId}`} className="font-medium text-brand-700 hover:underline">{a.first} {a.last}</Link> · {a.summary}
                  <div className="text-xs text-muted">{formatDateTime(a.createdAt)} · {a.actorLabel ?? "System"}</div>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card title={r === "pensora_backoffice" ? "Neueste Statusänderungen" : "Neueste Anträge und Statusänderungen"}>
          <ul className="divide-y divide-line text-sm">
            {d.recentStatus.length === 0 && <li className="py-2 text-muted">Noch keine Anträge.</li>}
            {d.recentStatus.map((s) => (
              <li key={s.id} className="flex justify-between gap-3 py-2">
                <span><Link href={`/antraege/${s.appId}`} className="font-medium text-brand-700 hover:underline">{s.first} {s.last}</Link> · {statusLabel(s.kind, s.newStatus)}</span>
                <span className="whitespace-nowrap text-xs text-muted">{formatDateTime(s.changedAt)}</span>
              </li>
            ))}
          </ul>
        </Card>
        {d.backoffice && (
          <Card title="Neueste Rückmeldungen der Zentralstelle">
            <ul className="divide-y divide-line text-sm">
              {d.recentResponses.length === 0 && <li className="py-2 text-muted">Noch keine Rückmeldungen erfasst.</li>}
              {d.recentResponses.map((x) => (
                <li key={x.id} className="flex justify-between py-2"><Link href={`/pruefung/${x.appId}`} className="text-brand-700 hover:underline">{x.first} {x.last}</Link><span className="text-xs text-muted">Eingang {formatDate(x.receivedOn)}</span></li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
