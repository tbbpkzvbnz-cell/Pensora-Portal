import type { Metadata } from "next";
import { requireActor } from "@/server/auth/session";
import { listLockedCustomers } from "@/server/services/customers";
import { Alert, EmptyRow, PageHeader, Table, Td, Th } from "@/components/ui";
import { ConfirmAction } from "@/components/forms";
import { formatDate, formatDateTime } from "@/lib/format";
import { restoreCustomerAction } from "../actions";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Gesperrte Kunden" };

export default async function LockedCustomersPage() {
  const actor = await requireActor("customers.delete");
  if (actor.role !== "pensora_gl") redirect("/kein-zugriff");
  const rows = await listLockedCustomers(actor);
  return (
    <>
      <PageHeader
        title="Gesperrte Kunden"
        subtitle="Gelöschte Kunden mit Aufbewahrungspflicht"
        breadcrumb={[{ href: "/kunden", label: "Kunden" }]}
      />
      <div className="mb-4">
        <Alert tone="info">
          Diese Kunden wurden gelöscht, waren aber mit Vollmachten, Übermittlungen oder Geldeingängen verknüpft. Sie sind überall sonst ausgeblendet und werden bis zum Ende der Aufbewahrungsfrist (10 Jahre) verschlüsselt aufbewahrt. Danach können die Daten anonymisiert werden.
        </Alert>
      </div>
      <Table>
        <thead>
          <tr><Th>Name</Th><Th>Geburtsdatum</Th><Th>Brokerfirma</Th><Th>Gelöscht am</Th><Th>Von</Th><Th>Grund</Th><Th>Aufbewahren bis</Th><Th></Th></tr>
        </thead>
        <tbody>
          {rows.length === 0 && <EmptyRow cols={8} text="Keine gesperrten Kunden." />}
          {rows.map((r) => (
            <tr key={r.id}>
              <Td className="font-medium">{r.lastName} {r.firstName}</Td>
              <Td className="whitespace-nowrap">{formatDate(r.birthDate)}</Td>
              <Td>{r.brokerName ?? <span className="text-muted">Pensora</span>}</Td>
              <Td className="whitespace-nowrap">{formatDateTime(r.deletedAt)}</Td>
              <Td>{r.deletedByName ?? "–"}</Td>
              <Td className="max-w-[240px] truncate">{r.reason ?? <span className="text-muted">–</span>}</Td>
              <Td className="whitespace-nowrap">{formatDate(r.retentionUntil.toISOString().slice(0, 10))}</Td>
              <Td className="text-right">
                <ConfirmAction
                  action={restoreCustomerAction}
                  fields={{ id: r.id }}
                  label="Wiederherstellen"
                  title="Kunde wiederherstellen?"
                  message={`${r.firstName} ${r.lastName} erscheint danach wieder in allen Listen, für Berater, Broker GL und Backoffice wie vor der Löschung.`}
                  confirmLabel="Wiederherstellen"
                />
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </>
  );
}
