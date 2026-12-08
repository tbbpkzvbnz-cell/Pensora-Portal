import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui";
import { absenceOverview, listTrackedEmployees } from "@/server/services/worktime";
import { requireTimeAccess } from "../guard";
import { TimeTabs } from "../tabs";
import { AbsenceTable } from "../absence-list";
import { AbsenceActions } from "../decide";
import { AbsenceForm } from "../mitarbeiter/[id]/forms";

export const metadata: Metadata = { title: "Ferien & Abwesenheiten" };

export default async function AbsencesPage() {
  const actor = await requireTimeAccess("manage");
  const [overview, emps] = await Promise.all([absenceOverview(actor), listTrackedEmployees(actor)]);
  return (
    <>
      <PageHeader title="Zeiterfassung" subtitle="Ferienanträge genehmigen und Abwesenheiten erfassen. Das Ferienkonto pro Mitarbeiter steht in der Mitarbeiteransicht." />
      <TimeTabs actor={actor} active="abwesenheiten" />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card title={`Ausstehende Ferienanträge (${overview.pending.length})`}>
            <AbsenceTable rows={overview.pending} showName action={(a) => <AbsenceActions a={a} />} empty="Keine offenen Anträge." />
          </Card>
          <Card title="Genehmigte aktuelle und zukünftige Abwesenheiten">
            <AbsenceTable rows={overview.upcoming} showName action={(a) => <AbsenceActions a={a} />} empty="Keine geplanten Abwesenheiten." />
          </Card>
        </div>
        <Card title="Abwesenheit erfassen">
          <p className="mb-4 text-sm text-muted">Von der Pensora GL erfasste Abwesenheiten gelten sofort als genehmigt. Krankheit, Unfall und Feiertage reduzieren das Ferienguthaben nicht.</p>
          <AbsenceForm employees={emps.filter((e) => e.status === "active").map((e) => ({ id: e.id, name: `${e.lastName} ${e.firstName}` }))} />
        </Card>
      </div>
    </>
  );
}
