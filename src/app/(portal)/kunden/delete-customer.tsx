"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { btn } from "@/components/ui";
import { SubmitButton } from "@/components/forms";
import { checkCustomerDeletionAction, deleteCustomerAction, type DeletionCheckResult } from "./actions";

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Delete button with a two-step safety prompt: the server first checks what deleting means
 * (complete deletion or lock because of retention duties), then the name must be typed to confirm.
 */
export function DeleteCustomerButton({ customerId, name, compact }: { customerId: string; name: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [check, setCheck] = useState<DeletionCheckResult | null>(null);
  const [typed, setTyped] = useState("");
  const [state, formAction] = useActionState(deleteCustomerAction, null);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) ref.current?.showModal();
    else ref.current?.close();
  }, [open]);
  const start = async () => {
    setCheck(null);
    setTyped("");
    setOpen(true);
    setCheck(await checkCustomerDeletionAction(customerId));
  };
  const ok = check && !("error" in check);
  const matches = norm(typed) === norm(name);
  return (
    <>
      <button type="button" onClick={start} className={compact ? "text-sm text-red-700 hover:underline" : btn.danger} aria-label={`Kunde ${name} löschen`}>
        {compact ? "Löschen" : "Kunde löschen"}
      </button>
      <dialog ref={ref} onClose={() => setOpen(false)} className="m-auto w-[min(92vw,540px)] rounded-xl border border-line p-0 text-left shadow-xl backdrop:bg-black/30">
        <form action={formAction} className="p-6">
          <input type="hidden" name="id" value={customerId} />
          <h3 className="text-lg font-semibold">Kunde „{name}“ löschen?</h3>
          {!check && <p className="mt-3 text-sm text-muted">Verknüpfte Anträge, Vollmachten und Transaktionen werden geprüft…</p>}
          {check && "error" in check && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{check.error}</div>}
          {ok && check.mode === "delete" && (
            <div className="mt-3 space-y-2 text-sm">
              <p>Der Kunde hat <strong>keine geschäftsrelevanten Vorgänge</strong>. Er wird <strong>vollständig und unwiderruflich gelöscht</strong>: Stammdaten, Anträge in Erfassung, Ausweiskopien, Unterschrift, Notizen und Erfassungslinks.</p>
              <p className="text-muted">Im Protokoll bleibt nur der Vorgang ohne Personendaten erhalten.</p>
            </div>
          )}
          {ok && check.mode === "lock" && (
            <div className="mt-3 space-y-2 text-sm">
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                <strong>Aufbewahrungspflicht:</strong> Der Kunde ist verknüpft mit {check.reasons.join(", ")}. Diese Unterlagen müssen 10 Jahre aufbewahrt werden (Art. 958f OR), darum ist eine vollständige Löschung nicht zulässig.
              </div>
              <p>Der Kunde wird stattdessen <strong>gelöscht und gesperrt</strong>: Er erscheint nicht mehr in Kundenübersicht, Anträgen, Suche, Filtern und Arbeitslisten, auch nicht für Berater und Backoffice. Die Daten bleiben verschlüsselt gespeichert und sind nur für Pensora GL im Archiv „Gesperrte Kunden“ sichtbar.</p>
            </div>
          )}
          {ok && check.openProcess && (
            <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">Achtung: Es läuft noch ein Antrag oder eine Erfassung. Offene Erfassungslinks werden sofort ungültig.</p>
          )}
          {ok && (
            <div className="mt-4 space-y-3">
              <label className="block text-sm">
                <span className="font-medium">Grund (optional)</span>
                <input name="reason" maxLength={500} className="mt-1 w-full rounded-lg border border-line px-3 py-2" placeholder="z.B. Wunsch des Kunden, Doppelerfassung" />
              </label>
              <label className="block text-sm">
                <span className="font-medium">Zur Bestätigung den Namen eintippen: <span className="select-all font-mono">{name}</span></span>
                <input name="confirmName" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="mt-1 w-full rounded-lg border border-line px-3 py-2" aria-label="Name zur Bestätigung" />
              </label>
            </div>
          )}
          {state?.error && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</div>}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" className={btn.secondary} onClick={() => setOpen(false)}>Abbrechen</button>
            {ok && matches ? (
              <SubmitButton variant="danger" pendingText="Wird gelöscht…">{check.mode === "lock" ? "Endgültig löschen und sperren" : "Endgültig löschen"}</SubmitButton>
            ) : (
              <button type="button" disabled className={`${btn.danger} cursor-not-allowed opacity-50`}>Endgültig löschen</button>
            )}
          </div>
        </form>
      </dialog>
    </>
  );
}
