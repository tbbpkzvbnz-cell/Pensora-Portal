import { ConfirmAction } from "@/components/forms";
import { Field, Input } from "@/components/ui";
import { cancelAbsenceAction, decideAbsenceAction } from "./actions";
import { absenceRange, type AbsenceRow } from "./absence-list";

/** Approve/reject buttons for requests, cancel for approved absences (Pensora GL). */
export function AbsenceActions({ a }: { a: AbsenceRow }) {
  if (a.status === "beantragt") {
    return (
      <span className="flex flex-wrap justify-end gap-2">
        <ConfirmAction action={decideAbsenceAction} fields={{ id: a.id, decision: "approve" }} variant="primary" label="Genehmigen" title="Ferien genehmigen?" message={`${a.name ?? ""} ${absenceRange(a)}`} confirmLabel="Genehmigen">
          <Field label="Bemerkung (optional)"><Input name="note" maxLength={500} /></Field>
        </ConfirmAction>
        <ConfirmAction action={decideAbsenceAction} fields={{ id: a.id, decision: "reject" }} label="Ablehnen" title="Ferienantrag ablehnen?" message={`${a.name ?? ""} ${absenceRange(a)}`} confirmLabel="Ablehnen" danger>
          <Field label="Begründung (optional)"><Input name="note" maxLength={500} /></Field>
        </ConfirmAction>
      </span>
    );
  }
  if (a.status === "genehmigt") {
    return (
      <ConfirmAction action={cancelAbsenceAction} fields={{ id: a.id }} label="Stornieren" title="Abwesenheit stornieren?" message={`${a.name ?? ""} ${absenceRange(a)} wird nicht mehr in Arbeitszeit und Ferienkonto berücksichtigt.`} confirmLabel="Stornieren" danger>
        <Field label="Grund" required><Input name="reason" maxLength={500} required /></Field>
      </ConfirmAction>
    );
  }
  return null;
}
