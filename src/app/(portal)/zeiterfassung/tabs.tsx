import { Tabs } from "@/components/ui";
import type { Actor } from "@/server/authz";
import { canManageTime, canTrackTime } from "@/server/services/worktime";

export function TimeTabs({ actor, active }: { actor: Actor; active: "heute" | "ferien" | "mitarbeiter" | "abwesenheiten" }) {
  const tabs: { key: string; href: string; label: string }[] = [];
  if (canTrackTime(actor)) tabs.push({ key: "heute", href: "/zeiterfassung", label: "Meine Arbeitszeit" }, { key: "ferien", href: "/zeiterfassung/ferien", label: "Meine Ferien" });
  if (canManageTime(actor)) tabs.push({ key: "mitarbeiter", href: "/zeiterfassung/mitarbeiter", label: "Mitarbeiter" }, { key: "abwesenheiten", href: "/zeiterfassung/abwesenheiten", label: "Ferien & Abwesenheiten" });
  return <Tabs tabs={tabs} active={active} />;
}
