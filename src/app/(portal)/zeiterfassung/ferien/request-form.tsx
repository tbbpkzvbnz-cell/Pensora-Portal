"use client";

import { ActionForm, SubmitButton } from "@/components/forms";
import { Field, Input, Textarea } from "@/components/ui";
import { requestVacationAction } from "../actions";

export function VacationRequestForm() {
  return (
    <ActionForm action={requestVacationAction} resetOnSuccess className="space-y-3">
      {(s) => (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Von" required error={s?.fieldErrors?.startDate}><Input type="date" name="startDate" defaultValue={s?.values?.startDate} required /></Field>
            <Field label="Bis" hint="Leer = ein Tag" error={s?.fieldErrors?.endDate}><Input type="date" name="endDate" defaultValue={s?.values?.endDate} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="halfDay" /> Halber Ferientag</label>
          {s?.fieldErrors?.halfDay && <span className="block text-xs text-red-600">{s.fieldErrors.halfDay}</span>}
          <Field label="Bemerkung"><Textarea name="note" rows={2} maxLength={500} defaultValue={s?.values?.note} /></Field>
          <div className="flex justify-end"><SubmitButton>Ferien beantragen</SubmitButton></div>
        </>
      )}
    </ActionForm>
  );
}
