"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/action-state";
import { actorOrThrow } from "@/server/auth/session";
import { run, str } from "@/server/action-utils";
import {
  cancelAbsence,
  clock,
  correctDay,
  createAbsence,
  decideAbsence,
  deleteDay,
  requestVacation,
  setEntitlement,
  setSchedule,
  withdrawRequest,
  type ClockAction,
} from "@/server/services/worktime";
import type { AbsenceType } from "@/lib/worktime";

const refresh = () => revalidatePath("/zeiterfassung", "layout");

async function clockAction(action: ClockAction): Promise<ActionState> {
  return run(null, async () => {
    const actor = await actorOrThrow("time.track");
    const msg = await clock(actor, action);
    refresh();
    return { success: msg };
  });
}
export async function clockInAction(): Promise<ActionState> { return clockAction("start"); }
export async function breakStartAction(): Promise<ActionState> { return clockAction("pause"); }
export async function breakEndAction(): Promise<ActionState> { return clockAction("resume"); }
export async function clockOutAction(): Promise<ActionState> { return clockAction("end"); }

export async function requestVacationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(fd, async () => {
    const actor = await actorOrThrow("time.track");
    await requestVacation(actor, { startDate: str(fd, "startDate"), endDate: str(fd, "endDate"), halfDay: fd.get("halfDay") === "on", note: str(fd, "note") });
    refresh();
    return { success: "Ferienantrag gestellt. Die Pensora GL wurde informiert." };
  });
}

export async function withdrawRequestAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(fd, async () => {
    const actor = await actorOrThrow("time.track");
    await withdrawRequest(actor, str(fd, "id"));
    refresh();
    return { success: "Antrag zurückgezogen." };
  });
}

/* ---------- Pensora GL ---------- */

export async function correctDayAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(fd, async () => {
    const actor = await actorOrThrow("time.manage");
    const breaks = Array.from({ length: 12 }, (_, i) => i).filter((i) => fd.has(`b${i}Start`)).map((i) => ({ start: str(fd, `b${i}Start`), end: str(fd, `b${i}End`) }));
    await correctDay(actor, str(fd, "userId"), { date: str(fd, "date"), start: str(fd, "start"), end: str(fd, "end"), breaks, reason: str(fd, "reason") });
    refresh();
    return { success: "Arbeitszeit gespeichert und protokolliert." };
  });
}

export async function deleteDayAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(fd, async () => {
    const actor = await actorOrThrow("time.manage");
    await deleteDay(actor, str(fd, "userId"), str(fd, "date"), str(fd, "reason"));
    refresh();
    return { success: "Eintrag gelöscht und protokolliert." };
  });
}

const hm = (v: string) => {
  const t = v.trim();
  if (!t) return 0;
  const m = /^(\d{1,2})(?::([0-5]\d))?$/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : NaN;
};

export async function setScheduleAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(fd, async () => {
    const actor = await actorOrThrow("time.manage");
    const minutes = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => hm(str(fd, d)));
    await setSchedule(actor, str(fd, "userId"), str(fd, "validFrom"), minutes);
    refresh();
    return { success: "Sollarbeitszeit gespeichert." };
  });
}

export async function setEntitlementAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(fd, async () => {
    const actor = await actorOrThrow("time.manage");
    await setEntitlement(actor, str(fd, "userId"), Number(str(fd, "year")), Number(str(fd, "days").replace(",", ".")));
    refresh();
    return { success: "Ferienanspruch gespeichert." };
  });
}

export async function createAbsenceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(fd, async () => {
    const actor = await actorOrThrow("time.manage");
    const n = await createAbsence(actor, str(fd, "userId"), { type: str(fd, "type") as AbsenceType, startDate: str(fd, "startDate"), endDate: str(fd, "endDate"), halfDay: fd.get("halfDay") === "on", note: str(fd, "note") });
    refresh();
    return { success: n > 1 ? `Abwesenheit für ${n} Mitarbeiter erfasst.` : "Abwesenheit erfasst." };
  });
}

export async function decideAbsenceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(fd, async () => {
    const actor = await actorOrThrow("time.manage");
    const approve = str(fd, "decision") === "approve";
    await decideAbsence(actor, str(fd, "id"), approve, str(fd, "note"));
    refresh();
    return { success: approve ? "Ferien genehmigt." : "Antrag abgelehnt." };
  });
}

export async function cancelAbsenceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(fd, async () => {
    const actor = await actorOrThrow("time.manage");
    await cancelAbsence(actor, str(fd, "id"), str(fd, "reason"));
    refresh();
    return { success: "Abwesenheit storniert." };
  });
}
