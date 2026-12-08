"use client";

import { ActionForm, SubmitButton } from "@/components/forms";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { ABSENCE_TYPE_LABELS, WEEKDAYS_LONG } from "@/lib/worktime";
import { correctDayAction, createAbsenceAction, deleteDayAction, setEntitlementAction, setScheduleAction } from "../../actions";

export type DayValues = { date: string; start: string; end: string; breaks: { start: string; end: string }[] };

export function CorrectionForm({ userId, day }: { userId: string; day: DayValues }) {
  const slots = [...day.breaks];
  while (slots.length < 4) slots.push({ start: "", end: "" });
  return (
    <ActionForm action={correctDayAction} className="space-y-3">
      {(s) => (
        <>
          <input type="hidden" name="userId" value={userId} />
          <input type="hidden" name="date" value={day.date} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Beginn" required error={s?.fieldErrors?.start}><Input type="time" name="start" defaultValue={s?.values?.start ?? day.start} required /></Field>
            <Field label="Ende (Feierabend)" required error={s?.fieldErrors?.end}><Input type="time" name="end" defaultValue={s?.values?.end ?? day.end} required /></Field>
          </div>
          <div className="space-y-2">
            <div className="text-sm font-medium">Pausen</div>
            {slots.map((b, i) => (
              <div key={i} className="grid grid-cols-2 gap-3">
                <Input type="time" name={`b${i}Start`} aria-label={`Pause ${i + 1} Beginn`} defaultValue={s?.values?.[`b${i}Start`] ?? b.start} />
                <Input type="time" name={`b${i}End`} aria-label={`Pause ${i + 1} Ende`} defaultValue={s?.values?.[`b${i}End`] ?? b.end} />
              </div>
            ))}
          </div>
          <Field label="Grund der Korrektur" required error={s?.fieldErrors?.reason}><Textarea name="reason" rows={2} maxLength={500} defaultValue={s?.values?.reason} required /></Field>
          <div className="flex justify-end"><SubmitButton>Korrektur speichern</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}

export function DeleteDayForm({ userId, date }: { userId: string; date: string }) {
  return (
    <ActionForm action={deleteDayAction} className="space-y-3">
      {(s) => (
        <>
          <input type="hidden" name="userId" value={userId} />
          <input type="hidden" name="date" value={date} />
          <Field label="Grund für das Löschen" error={s?.fieldErrors?.reason}><Input name="reason" maxLength={500} /></Field>
          <div className="flex justify-end"><SubmitButton variant="danger">Eintrag löschen</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}

const KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

export function ScheduleForm({ userId, current, today }: { userId: string; current: number[]; today: string }) {
  return (
    <ActionForm action={setScheduleAction} className="space-y-3">
      {(s) => (
        <>
          <input type="hidden" name="userId" value={userId} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {KEYS.map((k, i) => (
              <Field key={k} label={WEEKDAYS_LONG[i]}><Input name={k} inputMode="numeric" placeholder="0:00" defaultValue={s?.values?.[k] ?? hm(current[i])} /></Field>
            ))}
          </div>
          <Field label="Gültig ab" hint="Frühere Monate bleiben mit der bisherigen Sollzeit berechnet." error={s?.fieldErrors?.validFrom}><Input type="date" name="validFrom" defaultValue={s?.values?.validFrom ?? today} required /></Field>
          <div className="flex justify-end"><SubmitButton>Sollzeit speichern</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}

export function EntitlementForm({ userId, year, days }: { userId: string; year: number; days: number | null }) {
  return (
    <ActionForm action={setEntitlementAction} className="space-y-3">
      {(s) => (
        <>
          <input type="hidden" name="userId" value={userId} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Jahr" error={s?.fieldErrors?.year}><Input name="year" inputMode="numeric" defaultValue={s?.values?.year ?? String(year)} /></Field>
            <Field label="Ferientage pro Jahr" error={s?.fieldErrors?.days}><Input name="days" inputMode="decimal" defaultValue={s?.values?.days ?? (days === null ? "" : String(days))} placeholder="z.B. 25" /></Field>
          </div>
          <div className="flex justify-end"><SubmitButton>Anspruch speichern</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}

export function AbsenceForm({ employees, userId }: { employees?: { id: string; name: string }[]; userId?: string }) {
  return (
    <ActionForm action={createAbsenceAction} resetOnSuccess className="space-y-3">
      {(s) => (
        <>
          {userId ? (
            <input type="hidden" name="userId" value={userId} />
          ) : (
            <Field label="Mitarbeiter" required>
              <Select name="userId" defaultValue={s?.values?.userId ?? ""} required>
                <option value="" disabled>Bitte wählen</option>
                <option value="alle">Alle Mitarbeiter (nur Feiertag)</option>
                {employees?.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Art" required error={s?.fieldErrors?.type}>
            <Select name="type" defaultValue={s?.values?.type ?? "ferien"}>
              {Object.entries(ABSENCE_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Von" required error={s?.fieldErrors?.startDate}><Input type="date" name="startDate" defaultValue={s?.values?.startDate} required /></Field>
            <Field label="Bis" hint="Leer = ein Tag" error={s?.fieldErrors?.endDate}><Input type="date" name="endDate" defaultValue={s?.values?.endDate} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="halfDay" /> Halber Tag</label>
          <Field label="Bemerkung"><Input name="note" maxLength={500} defaultValue={s?.values?.note} /></Field>
          <div className="flex justify-end"><SubmitButton>Abwesenheit erfassen</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}
