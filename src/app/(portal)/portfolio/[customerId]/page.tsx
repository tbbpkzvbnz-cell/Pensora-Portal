import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireActor } from "@/server/auth/session";
import { can, NotFoundError } from "@/server/authz";
import { getPortfolio, listFoundations } from "@/server/services/portfolio";
import { customerHistory, listNotes } from "@/server/services/notes";
import { Badge, Card, DefinitionList, EmptyRow, Input, PageHeader, Table, Tabs, Td, Th } from "@/components/ui";
import { ConfirmAction } from "@/components/forms";
import { NotesPanel } from "@/components/notes-panel";
import { HistoryList } from "@/components/history-list";
import { FoundationToggle, OrderToggle, TransactionToggle } from "./portfolio-forms";
import { formatChf, formatDate, formatDateTime } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { TRANSFER_ORDER_STATUS_LABELS } from "@/lib/labels";
import { addToPortfolioAction, deleteTransactionAction, removeFoundationAction, removeFromPortfolioAction } from "../actions";

export const metadata: Metadata = { title: "Portfolio" };

export default async function PortfolioDetailPage({ params, searchParams }: PageProps<"/portfolio/[customerId]">) {
  const actor = await requireActor("portfolio.view");
  const { customerId } = await params;
  const sp = await searchParams;
  const tab = typeof sp.tab === "string" ? sp.tab : "uebersicht";
  const data = await getPortfolio(actor, customerId).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const c = data.cust.customer;
  const edit = can(actor, "portfolio.edit");
  const header = (
    <PageHeader
      title={`${c.firstName} ${c.lastName}`}
      subtitle="Portfolio"
      breadcrumb={[{ href: "/portfolio", label: "Portfolio" }]}
      actions={<Link href={`/kunden/${customerId}`} className="inline-flex items-center rounded-lg border border-line px-4 py-2 text-sm hover:bg-brand-50">Kundenakte</Link>}
    />
  );
  if (!data.portfolio) {
    return (
      <>
        {header}
        <Card>
          <p className="text-sm text-muted">Dieser Kunde ist nicht im Portfolio.{data.accountOpened ? " Das Konto wurde eröffnet." : " Für diesen Kunden ist noch kein Antrag mit „Konto eröffnet“ erfasst."}</p>
          {edit && (
            <div className="mt-4">
              <ConfirmAction action={addToPortfolioAction} fields={{ customerId }} label="Ins Portfolio aufnehmen" variant="primary" title="Kunde ins Portfolio aufnehmen?" message="Bitte nur nach bestätigtem Geldeingang. Alle bestehenden Kundendaten, Dokumente und Verknüpfungen bleiben erhalten." confirmLabel="Aufnehmen" />
            </div>
          )}
        </Card>
      </>
    );
  }
  const foundationOpts = data.foundations.map((f) => ({ id: f.pf.foundationId, name: f.name }));
  const allFoundations = (await listFoundations()).map((f) => ({ id: f.id, name: f.name }));
  const orderOpts = data.orders.map((o) => ({ id: o.o.id, name: `${o.name} · ${formatDate(o.o.orderDate)}${o.o.orderAmount ? ` · ${formatChf(o.o.orderAmount)}` : ""}` }));
  const tabs = [
    { key: "uebersicht", href: `/portfolio/${customerId}`, label: "Übersicht" },
    { key: "notizen", href: `/portfolio/${customerId}?tab=notizen`, label: "Historie & Notizen" },
  ];
  // One combined view per foundation: transfer orders and transactions in a single, date-sorted list.
  type Entry = { key: string; date: string | null; sort: number; kind: "auftrag" | "eingang" | "korrektur"; node: React.ReactNode };
  const entriesFor = (foundationId: string): Entry[] => [
    ...data.orders
      .filter(({ o }) => o.foundationId === foundationId)
      .map(({ o }) => ({
        key: `o-${o.id}`,
        date: o.orderDate,
        sort: new Date(o.orderDate ?? o.createdAt).getTime(),
        kind: "auftrag" as const,
        node: (
          <>
            <Td className="whitespace-nowrap">{formatDate(o.orderDate)}</Td>
            <Td><span className="mr-2">Überweisungsauftrag</span><Badge tone={o.status === "ausgefuehrt" ? "green" : o.status === "storniert" ? "gray" : "violet"}>{TRANSFER_ORDER_STATUS_LABELS[o.status]}</Badge></Td>
            <Td className="text-right tabular-nums text-muted">{o.orderAmount ? formatChf(o.orderAmount) : "–"}</Td>
            <Td className="text-sm">{o.receivedOn ? `Eingang ${formatDate(o.receivedOn)}${o.receivedAmount ? ` · ${formatChf(o.receivedAmount)}` : ""}` : "–"}</Td>
            <Td className="text-xs text-muted">{formatDateTime(o.createdAt)}</Td>
            {edit && <Td className="w-72 text-right"><OrderToggle label="Bearbeiten" customerId={customerId} foundations={foundationOpts} edit={o} /></Td>}
          </>
        ),
      })),
    ...data.transactions
      .filter(({ t }) => t.foundationId === foundationId)
      .map(({ t, by }) => ({
        key: `t-${t.id}`,
        date: t.receivedOn,
        sort: new Date(t.receivedOn ?? t.createdAt).getTime(),
        kind: t.kind,
        node: (
          <>
            <Td className="whitespace-nowrap">{t.receivedOn ? formatDate(t.receivedOn) : <Badge tone="amber">ausstehend</Badge>}</Td>
            <Td>{t.kind === "korrektur" ? <Badge tone="amber">Korrektur</Badge> : "Geldeingang"}</Td>
            <Td className="text-right font-medium tabular-nums">{formatChf(t.amount)}</Td>
            <Td className="max-w-xs whitespace-pre-wrap text-sm">{t.remark ?? "–"}</Td>
            <Td className="text-xs text-muted">{formatDateTime(t.createdAt)}<br />{by}{t.updatedAt.getTime() - t.createdAt.getTime() > 1000 && <><br />geändert {formatDateTime(t.updatedAt)}</>}</Td>
            {edit && (
              <Td className="w-72">
                <div className="flex flex-wrap justify-end gap-2">
                  <TransactionToggle label="Bearbeiten" customerId={customerId} foundations={foundationOpts} orders={orderOpts} edit={t} all={allFoundations} />
                  <ConfirmAction action={deleteTransactionAction} fields={{ customerId, txId: t.id }} label="Stornieren" title="Transaktion stornieren?" message="Die Transaktion wird nicht mehr mitgerechnet, bleibt aber im Protokoll nachvollziehbar." confirmLabel="Stornieren" danger>
                    <Input name="reason" placeholder="Begründung (Pflicht)" required />
                  </ConfirmAction>
                </div>
              </Td>
            )}
          </>
        ),
      })),
  ].sort((a, b) => b.sort - a.sort);

  return (
    <>
      {header}
      <Tabs tabs={tabs} active={tab} />

      {tab === "uebersicht" && (
        <div className="space-y-6">
          <div className="grid gap-6 xl:grid-cols-3">
            <Card title="Kundeninformationen" className="xl:col-span-2">
              <DefinitionList
                items={[
                  ["Name", `${c.lastName} ${c.firstName}`],
                  ["Geburtsdatum", formatDate(c.birthDate)],
                  ["Telefon", formatPhone(c.phone)],
                  ["E-Mail", c.email],
                  ["Broker", data.cust.brokerName ?? "Pensora (intern)"],
                  ["Berater", data.cust.advisorName],
                  ["Im Portfolio seit", formatDateTime(data.portfolio.addedAt)],
                ]}
              />
            </Card>
            <Card title="Eingegangene Gelder dieses Kunden">
              <div className="text-3xl font-semibold tabular-nums text-brand-700">{formatChf(data.total)}</div>
              <div className="mt-1 text-xs text-muted">Letzter Eingang {formatDate(data.lastReceivedOn)} · automatisch aus den Geldeingängen berechnet</div>
              {edit && (
                <div className="mt-4 border-t border-line pt-4">
                  <ConfirmAction action={removeFromPortfolioAction} fields={{ customerId }} label="Aus Portfolio entfernen" title="Aus dem Portfolio entfernen?" message="Nur möglich, wenn keine Transaktionen oder Überweisungsaufträge erfasst sind (Aufbewahrungspflicht)." confirmLabel="Entfernen" danger />
                </div>
              )}
            </Card>
          </div>

          <Card
            title="Stiftungen, Überweisungsaufträge und Geldeingänge"
            actions={
              edit && (
                <div className="flex flex-wrap gap-2">
                  <TransactionToggle label="Neuer Geldeingang" variant="primary" customerId={customerId} foundations={foundationOpts} orders={orderOpts} all={allFoundations} />
                  {foundationOpts.length > 0 && <OrderToggle label="Neuer Überweisungsauftrag" customerId={customerId} foundations={foundationOpts} />}
                  <FoundationToggle label="Stiftung hinzufügen" customerId={customerId} all={allFoundations} />
                </div>
              )
            }
          >
            {data.foundations.length === 0 && <p className="text-sm text-muted">Noch keine Stiftung hinterlegt.{edit && " Einfach „Neuer Geldeingang“ wählen: Die Stiftung wird dabei direkt ausgewählt und automatisch hinterlegt."}</p>}
            <div className="-mx-5 -mb-5 divide-y divide-line">
              {data.foundations.map((f) => {
                const rows = entriesFor(f.pf.foundationId);
                const sum = data.byFoundation.find((b) => b.foundationId === f.pf.foundationId)?.total ?? 0;
                return (
                  <section key={f.pf.id} className="pt-2">
                    <div className="flex flex-wrap items-start justify-between gap-3 bg-surface px-5 py-3">
                      <div>
                        <div className="font-semibold">{f.name}</div>
                        <div className="text-xs text-muted">
                          {f.address && <>{f.address} · </>}Konto eröffnet {formatDate(f.pf.accountOpenedOn)}{f.pf.remark && <> · {f.pf.remark}</>}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="mr-2 text-sm"><span className="text-muted">Eingegangen </span><span className="font-semibold tabular-nums">{formatChf(sum)}</span></span>
                        {edit && <FoundationToggle label="Bearbeiten" customerId={customerId} all={allFoundations} edit={{ pfId: f.pf.id, foundationId: f.pf.foundationId, accountOpenedOn: f.pf.accountOpenedOn, remark: f.pf.remark }} />}
                        {edit && <ConfirmAction action={removeFoundationAction} fields={{ customerId, pfId: f.pf.id }} label="Entfernen" title="Stiftung entfernen?" message="Nur möglich, solange keine Transaktionen oder Aufträge zu dieser Stiftung bestehen." confirmLabel="Entfernen" danger />}
                      </div>
                    </div>
                    <Table>
                      <thead><tr><Th>Datum</Th><Th>Art</Th><Th className="text-right">Betrag</Th><Th>Bemerkung / Eingang</Th><Th>Erfasst</Th>{edit && <Th></Th>}</tr></thead>
                      <tbody>
                        {rows.length === 0 && <EmptyRow cols={edit ? 6 : 5} text="Noch keine Aufträge oder Geldeingänge." />}
                        {rows.map((r) => <tr key={r.key} className="align-top">{r.node}</tr>)}
                      </tbody>
                    </Table>
                  </section>
                );
              })}
            </div>
            {data.foundations.length > 0 && (
              <div className="-mx-5 -mb-5 mt-5 flex justify-end border-t border-line px-5 py-4 text-sm"><span className="mr-3 text-muted">Gesamteingang</span><span className="font-semibold tabular-nums">{formatChf(data.total)}</span></div>
            )}
          </Card>
        </div>
      )}

      {tab === "notizen" && (
        <div className="grid gap-6 xl:grid-cols-2">
          <Card title="Kundenaktivitäten & Notizen">
            <NotesPanel customerId={customerId} notes={await listNotes(actor, customerId)} canCreate={can(actor, "notes.create")} canInternal={actor.role.startsWith("pensora_")} actorId={actor.id} />
          </Card>
          <Card title="Änderungsprotokoll"><HistoryList entries={await customerHistory(actor, customerId)} /></Card>
        </div>
      )}
    </>
  );
}
