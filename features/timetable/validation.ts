import type { ClassType } from "@/lib/types/domain";

export interface SlotCandidate {
  id?: string;
  subjectName: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  room?: string | null;
  classType: ClassType;
  batchSection?: string | null;
  color: string;
}

export interface SlotValidationWarning {
  indexA: number;
  indexB: number;
  kind: "duplicate" | "overlap";
  message: string;
}

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function normalizeSubjectName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Checks a set of weekly timetable slots for duplicate entries and overlapping timings.
 * Batch/section-aware: slots belonging to explicitly different batches do not warn as same-student overlaps.
 */
export function analyzeTimetableSlots(
  slots: SlotCandidate[]
): SlotValidationWarning[] {
  const warnings: SlotValidationWarning[] = [];

  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i];
      const b = slots[j];
      if (a.dayOfWeek !== b.dayOfWeek) continue;

      const batchA = (a.batchSection ?? "").trim().toLowerCase();
      const batchB = (b.batchSection ?? "").trim().toLowerCase();
      const differentExplicitBatches =
        batchA.length > 0 && batchB.length > 0 && batchA !== batchB;
      if (differentExplicitBatches) continue;

      const startA = toMinutes(a.startTime);
      const endA = toMinutes(a.endTime);
      const startB = toMinutes(b.startTime);
      const endB = toMinutes(b.endTime);

      const sameSubject =
        normalizeSubjectName(a.subjectName) === normalizeSubjectName(b.subjectName);

      if (sameSubject && startA === startB && endA === endB && a.classType === b.classType) {
        warnings.push({
          indexA: i,
          indexB: j,
          kind: "duplicate",
          message: `Duplicate ${a.subjectName} (${a.classType}) on ${DAY_NAMES[a.dayOfWeek]} at ${a.startTime}–${a.endTime}.`,
        });
        continue;
      }

      // Overlap check: startA < endB && startB < endA
      if (startA < endB && startB < endA) {
        warnings.push({
          indexA: i,
          indexB: j,
          kind: "overlap",
          message: `${DAY_NAMES[a.dayOfWeek]} overlap between ${a.subjectName} (${a.startTime}–${a.endTime}) and ${b.subjectName} (${b.startTime}–${b.endTime}).`,
        });
      }
    }
  }

  return warnings;
}
