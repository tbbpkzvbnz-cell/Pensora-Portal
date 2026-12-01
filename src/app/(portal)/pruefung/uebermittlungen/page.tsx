import Link from "next/link";
import type { Metadata } from "next";
import { requireActor } from "@/server/auth/session";
import { listApplications } from "@/server/services/applications";
import { listBrokers } from "@/server/services/brokers";
import { listAdvisorOptions } from "@/server/services/users";
import { seesFinalOutcome } from "@/server/authz";
import { OUTCOME_STATUS_LABELS } from "@/lib/labels";
import { EmptyRow, Input, PageHeader, Select, Table, Td, Th, btn } from "@/components/ui";
import { Pagination, SortTh, sp1 } from "@/components/table-nav";
import { OutcomeBadge } from "@/components/status-badges";
import { formatAhv } from "@/lib/ahv";
import { formatDate, formatDateTime } from "@/lib/format";
import { ReviewTabs } from "../tabs";

export const metadata: Metadata = { title: "Übermittlungen" };

export default async function TransmittedPage({ searchParams }: PageProps<"/pruefung/uebermittlungen">) {
  const actor = await requireActor("review.access");
  const sp = await searchParams;
  const f = {
    view: "uebermittelt" as const,
    q: sp1(sp, "q"),
    brokerFirmId: sp1(sp, "broker"),
    advisorId: sp1(sp, "advisor"),
    outcome: sp1(sp, "status") || undefined,
    dateField: "transmitted" as const,
    from: sp1(sp, "von"),
    to: sp1(sp, "bis"),
    sort: sp1(sp, "sort") || "uebermittelt",
    dir: sp1(sp, "dir") || "desc",
    page: Number(sp1(sp, "page")) || 1,
  };
  const [{ rows, total, page, pageSize }, brokers, advisors] = await Promise.all([listApplications(actor, f), listBrokers(actor), listAdvisorOptions(actor)]);
  // Back office only follows a case until "Rückmeldung erhalten"; final outcomes are for Pensora GL.
  const statusOptions = Object.entries(OUTCOME_STATUS_LABELS).filter(([k]) => seesFinalOutcome(actor) || k === "warten_auf_antwort" || k === "rueckmeldung_erhalten");
  const base = "/pruefung/uebermittlungen";
  return (
    <>
      <PageHeader title="Überprüfungen & Übermittlungen" subtitle="An die Zentralstelle 2. Säule übermittelte Anträge" />
      <ReviewTabs active="uebermittlungen" />
      <form className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-7">
        <Input name="q" placeholder="Kundenname" defaultValue={f.q} className="lg:col-span-2" />
        <Select name="broker" defaultValue={f.brokerFirmId} aria-label="Brokerfirma">
          <option value="">Alle Firmen</option>
          <option value="pensora">Pensora (intern)</option>
          {brokers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
        <Select name="advisor" defaultValue={f.advisorId} aria-label="Berater">
          <option value="">Alle Berater</option>
          {advisors.map((a) => <option key={a.id} value={a.id}>{`${a.name} (${a.firmName})`}</option>)}
        </Select>
        <Select name="status" defaultValue={f.outcome} aria-label="Status">
          <option value="">Alle Status</option>
          {statusOptions.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Input type="date" name="von" defaultValue={f.from} aria-label="Ausgang von" title="Ausgang von" />
        <div className="flex gap-2"><Input type="date" name="bis" defaultValue={f.to} aria-label="Ausgang bis" title="Ausgang bis" /><button className={btn.secondary}>Filtern</button></div>
      </form>
      <Table>
        <thead>
          <tr>
            <SortTh base={base} sp={sp} col="name" label="Kunde" defaultSort="uebermittelt" />
            <Th>Geburtsdatum</Th>
            <Th>AHV-Nr.</Th>
            <Th>Berater</Th>
            <Th>Brokerfirma</Th>
            <SortTh base={base} sp={sp} col="eingang" label="Eingang bei Pensora" defaultSort="uebermittelt" />
            <SortTh base={base} sp={sp} col="uebermittelt" label="Ausgang an Zentralstelle" defaultSort="uebermittelt" />
            <Th>Status</Th>
            <Th>Dokumente</Th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && <EmptyRow cols={9} text="Noch keine Übermittlungen." />}
          {rows.map((a) => (
            <tr key={a.id} className="hover:bg-surface">
              <Td><Link href={`/pruefung/${a.id}`} className="font-medium text-brand-700 hover:underline">{a.lastName} {a.firstName}</Link></Td>
              <Td className="whitespace-nowrap">{formatDate(a.birthDate)}</Td>
              <Td className="whitespace-nowrap">{formatAhv(a.ahvNumber)}</Td>
              <Td>{a.advisorName}</Td>
              <Td>{a.brokerName ?? <span className="text-muted">Pensora</span>}</Td>
              <Td className="whitespace-nowrap">{formatDateTime(a.submittedToPensoraAt)}</Td>
              <Td className="whitespace-nowrap">{formatDateTime(a.transmittedAt)}</Td>
              <Td><OutcomeBadge s={a.outcomeStatus} /></Td>
              <Td className="whitespace-nowrap">{a.pdfDocumentId && <a className="text-brand-700 hover:underline" href={`/api/dokumente/${a.pdfDocumentId}?download=1`}>PDF</a>}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
      <Pagination base={base} sp={sp} page={page} pageSize={pageSize} total={total} />
    </>
  );
}
