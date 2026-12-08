import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui";
import { isValidMonth, zurichDate } from "@/lib/worktime";
import { getClockState, myMonth } from "@/server/services/worktime";
import { Clock } from "./clock";
import { TimeTabs } from "./tabs";
import { requireTimeAccess } from "./guard";
import { MonthNav, MonthStats, MonthTable } from "./month-view";

export const metadata: Metadata = { title: "Zeiterfassung" };

export default async function TimePage({ searchParams }: PageProps<"/zeiterfassung">) {
  const actor = await requireTimeAccess("track");
  const sp = await searchParams;
  const current = zurichDate(new Date()).slice(0, 7);
  const month = isValidMonth(String(sp.monat ?? "")) ? String(sp.monat) : current;
  const [state, detail] = await Promise.all([getClockState(actor), myMonth(actor, month)]);
  return (
    <>
      <PageHeader title="Zeiterfassung" subtitle="Arbeitszeit mit einem Klick erfassen. Alle Zeiten werden vom Server gespeichert (Europe/Zurich)." />
      <TimeTabs actor={actor} active="heute" />
      <div className="space-y-6">
        <Clock {...state} />
        <Card title="Monatsübersicht">
          <div className="space-y-5">
            <MonthNav month={month} hrefFor={(m) => `/zeiterfassung?monat=${m}`} />
            <MonthStats detail={detail} />
            <MonthTable detail={detail} />
          </div>
        </Card>
      </div>
    </>
  );
}
