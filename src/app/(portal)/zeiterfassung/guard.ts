import "server-only";
import { redirect } from "next/navigation";
import { requireActor } from "@/server/auth/session";
import { canManageTime, canTrackTime } from "@/server/services/worktime";

/** Page guard: Pensora roles with the matching permission only (external brokers never). */
export async function requireTimeAccess(kind: "track" | "manage") {
  const actor = await requireActor();
  const ok = kind === "track" ? canTrackTime(actor) : canManageTime(actor);
  if (!ok) redirect(kind === "track" && canManageTime(actor) ? "/zeiterfassung/mitarbeiter" : "/kein-zugriff");
  return actor;
}
