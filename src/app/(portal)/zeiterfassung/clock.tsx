"use client";

import { useEffect, useState, useTransition } from "react";
import { Coffee, LogIn, LogOut, Play } from "lucide-react";
import clsx from "clsx";
import type { ActionState } from "@/lib/action-state";
import { ABSENCE_TYPE_LABELS, WORK_STATUS_LABELS, dayDurations, formatClock, formatMinutes, type AbsenceType, type WorkStatus } from "@/lib/worktime";
import { breakEndAction, breakStartAction, clockInAction, clockOutAction } from "./actions";

export type ClockProps = {
  serverNow: string;
  status: WorkStatus;
  startedAt: string | null;
  endedAt: string | null;
  breaks: { startedAt: string; endedAt: string | null }[];
  targetMinutes: number;
  absenceType: AbsenceType | null;
  staleDate: string | null;
};

const TZ = "Europe/Zurich";
const fmtTime = (d: Date, sec = false) =>
  new Intl.DateTimeFormat("de-CH", { timeZone: TZ, hour: "2-digit", minute: "2-digit", ...(sec ? { second: "2-digit" } : {}), hourCycle: "h23" }).format(d);

const STATUS_STYLE: Record<WorkStatus, string> = {
  nicht_eingeloggt: "bg-gray-100 text-gray-700 ring-gray-200",
  am_arbeiten: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  in_pause: "bg-amber-50 text-amber-800 ring-amber-200",
  feierabend: "bg-brand-50 text-brand-700 ring-brand-200",
};

export function Clock(p: ClockProps) {
  // Server time is authoritative: the device clock only advances it.
  const [now, setNow] = useState<Date | null>(null);
  const [msg, setMsg] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  const [confirmEnd, setConfirmEnd] = useState(false);
  useEffect(() => {
    const off = new Date(p.serverNow).getTime() - Date.now();
    const tick = () => setNow(new Date(Date.now() + off));
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [p.serverNow]);

  const day = p.startedAt ? { startedAt: new Date(p.startedAt), endedAt: p.endedAt ? new Date(p.endedAt) : null } : null;
  const brs = p.breaks.map((b) => ({ startedAt: new Date(b.startedAt), endedAt: b.endedAt ? new Date(b.endedAt) : null }));
  const ref = now ?? new Date(p.serverNow);
  const d = day ? dayDurations(day, brs, ref) : { gross: 0, pause: 0, net: 0 };
  const netMin = Math.floor(d.net / 60_000);
  const balance = netMin - p.targetMinutes;

  const act = (fn: () => Promise<ActionState>) => start(async () => setMsg(await fn()));
  const s = p.status;
  const button = "flex min-h-16 items-center justify-center gap-2 rounded-xl px-4 py-4 text-base font-semibold transition disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <section className="rounded-xl border border-line bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-muted">Aktuelle Uhrzeit</div>
          <div className="mt-1 text-4xl font-semibold tabular-nums text-ink" suppressHydrationWarning>{now ? fmtTime(now, true) : "–"}</div>
        </div>
        <span data-testid="work-status" className={clsx("inline-flex items-center gap-2 rounded-full px-4 py-2 text-base font-semibold ring-1 ring-inset", STATUS_STYLE[s])}>
          <span className={clsx("h-2.5 w-2.5 rounded-full", s === "am_arbeiten" ? "animate-pulse bg-emerald-500" : s === "in_pause" ? "bg-amber-500" : s === "feierabend" ? "bg-brand-500" : "bg-gray-400")} />
          {WORK_STATUS_LABELS[s]}
        </span>
      </div>

      {p.staleDate && (
        <div role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Am {p.staleDate.split("-").reverse().join(".")} wurde kein Feierabend erfasst. Beim nächsten Einloggen wird dieser Tag beim letzten Eintrag beendet; die Pensora GL korrigiert ihn bei Bedarf.
        </div>
      )}
      {p.absenceType && s === "nicht_eingeloggt" && (
        <div role="status" className="mt-4 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-800">Heute ist als {ABSENCE_TYPE_LABELS[p.absenceType]} eingetragen.</div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button type="button" disabled={pending || s !== "nicht_eingeloggt"} onClick={() => act(clockInAction)} className={clsx(button, "bg-brand-600 text-white hover:bg-brand-700")}>
          <LogIn className="h-5 w-5" aria-hidden /> Einloggen
        </button>
        <button type="button" disabled={pending || s !== "am_arbeiten"} onClick={() => act(breakStartAction)} className={clsx(button, "border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100")}>
          <Coffee className="h-5 w-5" aria-hidden /> Abmelden für die Pause
        </button>
        <button type="button" disabled={pending || s !== "in_pause"} onClick={() => act(breakEndAction)} className={clsx(button, "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100")}>
          <Play className="h-5 w-5" aria-hidden /> Wieder anmelden
        </button>
        <button
          type="button"
          disabled={pending || (s !== "am_arbeiten" && s !== "in_pause")}
          onClick={() => setConfirmEnd(true)}
          className={clsx(button, "border border-line bg-white text-ink hover:border-brand-300 hover:bg-brand-50")}
        >
          <LogOut className="h-5 w-5" aria-hidden /> Feierabend
        </button>
      </div>
      {confirmEnd && (s === "am_arbeiten" || s === "in_pause") && (
        <div className="mt-4 flex flex-col gap-3 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900 sm:flex-row sm:items-center sm:justify-between">
          <span>Feierabend erfassen? Danach kann die Arbeitszeit für heute nicht mehr fortgesetzt werden.</span>
          <span className="flex gap-2">
            <button type="button" className="rounded-lg border border-line bg-white px-4 py-2 font-medium" onClick={() => setConfirmEnd(false)}>Abbrechen</button>
            <button type="button" disabled={pending} className="rounded-lg bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-700" onClick={() => { setConfirmEnd(false); act(clockOutAction); }}>Ja, Feierabend</button>
          </span>
        </div>
      )}
      {msg?.error && <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{msg.error}</div>}
      {msg?.success && <div role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{msg.success}</div>}

      <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["Startzeit heute", day ? fmtTime(day.startedAt) : "–"],
          ["Geleistete Zeit", formatClock(d.gross)],
          ["Pausenzeit", formatClock(d.pause)],
          ["Nettoarbeitszeit", formatClock(d.net)],
          ["Sollzeit heute", formatMinutes(p.targetMinutes)],
          ["Tagessaldo", day ? formatMinutes(balance, { signed: true }) : "–"],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg bg-surface px-3 py-3">
            <dt className="text-xs font-medium uppercase tracking-wide text-muted">{k}</dt>
            <dd className={clsx("mt-1 text-lg font-semibold tabular-nums", k === "Tagessaldo" && day && (balance < 0 ? "text-red-700" : "text-emerald-700"))} suppressHydrationWarning>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
