import { Stat } from "@/components/ui";
import { formatDays, type VacationAccount } from "@/lib/worktime";

export function VacationStats({ account, entitlementSet }: { account: VacationAccount; entitlementSet: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Stat label={`Ferienanspruch ${account.year}`} value={entitlementSet ? formatDays(account.entitlement) : "–"} hint={entitlementSet ? undefined : "Noch nicht hinterlegt"} />
      <Stat label="Bezogen" value={formatDays(account.taken)} />
      <Stat label="Genehmigt, geplant" value={formatDays(account.planned)} />
      <Stat label="Verfügbares Guthaben" value={<span className={account.remaining < 0 ? "text-red-700" : ""}>{formatDays(account.remaining)}</span>} hint="Anspruch – bezogen – geplant" />
      <Stat label="Ausstehende Anträge" value={formatDays(account.pending)} />
    </div>
  );
}
