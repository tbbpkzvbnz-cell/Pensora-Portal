import { Badge, EmptyRow, Table, Td, Th, type Tone } from "@/components/ui";
import { ABSENCE_STATUS_LABELS, ABSENCE_TYPE_LABELS, type AbsenceStatus, type AbsenceType } from "@/lib/worktime";

export type AbsenceRow = { id: string; type: AbsenceType; status: AbsenceStatus; startDate: string; endDate: string; halfDay: boolean; note: string | null; decisionNote: string | null; name?: string };

const TONE: Record<AbsenceStatus, Tone> = { beantragt: "amber", genehmigt: "green", abgelehnt: "red", storniert: "gray" };
const dmy = (d: string) => d.split("-").reverse().join(".");
export const absenceRange = (a: { startDate: string; endDate: string; halfDay: boolean }) =>
  `${dmy(a.startDate)}${a.endDate !== a.startDate ? ` – ${dmy(a.endDate)}` : ""}${a.halfDay ? " (½ Tag)" : ""}`;

export function AbsenceTable({ rows, showName, action, empty }: { rows: AbsenceRow[]; showName?: boolean; action?: (a: AbsenceRow) => React.ReactNode; empty?: string }) {
  const cols = 4 + (showName ? 1 : 0) + (action ? 1 : 0);
  return (
    <Table>
      <thead>
        <tr>{showName && <Th>Mitarbeiter</Th>}<Th>Zeitraum</Th><Th>Art</Th><Th>Status</Th><Th>Bemerkung</Th>{action && <Th />}</tr>
      </thead>
      <tbody>
        {rows.length === 0 && <EmptyRow cols={cols} text={empty} />}
        {rows.map((a) => (
          <tr key={a.id} className="hover:bg-surface">
            {showName && <Td className="font-medium">{a.name}</Td>}
            <Td className="whitespace-nowrap">{absenceRange(a)}</Td>
            <Td>{ABSENCE_TYPE_LABELS[a.type]}</Td>
            <Td><Badge tone={TONE[a.status]}>{ABSENCE_STATUS_LABELS[a.status]}</Badge></Td>
            <Td className="text-sm text-muted">{[a.note, a.decisionNote].filter(Boolean).join(" · ") || "–"}</Td>
            {action && <Td className="text-right">{action(a)}</Td>}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
