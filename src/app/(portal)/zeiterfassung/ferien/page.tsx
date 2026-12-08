import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Card, PageHeader } from "@/components/ui";
import { ConfirmAction } from "@/components/forms";
import { zurichDate } from "@/lib/worktime";
import { myVacation } from "@/server/services/worktime";
import { requireTimeAccess } from "../guard";
import { TimeTabs } from "../tabs";
import { VacationStats } from "../vacation-stats";
import { AbsenceTable } from "../absence-list";
import { VacationRequestForm } from "./request-form";
import { withdrawRequestAction } from "../actions";

export const metadata: Metadata = { title: "Meine Ferien" };

export default async function MyVacationPage({ searchParams }: PageProps<"/zeiterfassung/ferien">) {
  const actor = await requireTimeAccess("track");
  const sp = await searchParams;
  const thisYear = Number(zurichDate(new Date()).slice(0, 4));
  const y = Number(sp.jahr);
  const year = Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : thisYear;
  const v = await myVacation(actor, year);
  const today = zurichDate(new Date());
  const future = v.upcoming;
  const past = v.absences.filter((a) => a.endDate < today);
  const yearNav = (
    <div className="flex items-center gap-2">
      <Link href={`/zeiterfassung/ferien?jahr=${year - 1}`} className="rounded-lg border border-line p-2 hover:bg-surface" aria-label="Vorheriges Jahr"><ChevronLeft className="h-4 w-4" /></Link>
      <span className="text-sm font-semibold">{year}</span>
      <Link href={`/zeiterfassung/ferien?jahr=${year + 1}`} className="rounded-lg border border-line p-2 hover:bg-surface" aria-label="Nächstes Jahr"><ChevronRight className="h-4 w-4" /></Link>
    </div>
  );
  const withdraw = (a: { id: string; status: string }) =>
    a.status === "beantragt" ? <ConfirmAction action={withdrawRequestAction} fields={{ id: a.id }} label="Zurückziehen" title="Antrag zurückziehen?" message="Der Ferienantrag wird storniert." confirmLabel="Zurückziehen" /> : null;
  return (
    <>
      <PageHeader title="Zeiterfassung" subtitle="Ferienkonto, Ferienanträge und Abwesenheiten" />
      <TimeTabs actor={actor} active="ferien" />
      <div className="space-y-6">
        <Card title="Ferienkonto" actions={yearNav}>
          <VacationStats account={v.account} entitlementSet={v.entitlementSet} />
        </Card>
        <div className="grid gap-6 xl:grid-cols-3">
          <div className="space-y-6 xl:col-span-2">
            <Card title="Aktuelle und zukünftige Abwesenheiten"><AbsenceTable rows={future} action={withdraw} empty="Keine geplanten Abwesenheiten." /></Card>
            <Card title={`Vergangene Abwesenheiten ${year}`}><AbsenceTable rows={past} empty="Keine vergangenen Abwesenheiten in diesem Jahr." /></Card>
          </div>
          <Card title="Ferien beantragen">
            <p className="mb-4 text-sm text-muted">Ferien werden nach Genehmigung durch die Pensora GL automatisch in der Arbeitszeit berücksichtigt. Krankheit, Unfall und Feiertage erfasst die Pensora GL.</p>
            <VacationRequestForm />
          </Card>
        </div>
      </div>
    </>
  );
}
