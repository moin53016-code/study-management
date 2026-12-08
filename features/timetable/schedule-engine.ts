import {
  enumerateDateRange,
  getDayOfWeekFromDateString,
  localDateTimeToUtc,
} from "@/lib/dates/timezone";
import type {
  DatedClassOccurrence,
  Holiday,
  Semester,
  TimetableVersion,
  WeeklyClassSlot,
} from "@/lib/types/domain";

export interface GeneratedOccurrenceDraft {
  semesterId: string;
  userId: string;
  subjectId: string;
  subjectNameSnapshot: string;
  timetableVersionId: string;
  weeklySlotId: string;
  classDate: string;
  startTime: string;
  endTime: string;
  startsAtUtc: Date;
  endsAtUtc: Date;
  room: string | null;
  classType: "theory" | "practical";
  color: string;
  status: "scheduled" | "holiday_excluded";
}

/**
 * Picks the latest timetable version whose effectiveFrom <= classDate.
 */
export function resolveTimetableVersionForDate(
  versions: TimetableVersion[],
  classDate: string
): TimetableVersion | null {
  const eligible = versions
    .filter((v) => v.effectiveFrom <= classDate)
    .sort((a, b) => {
      if (a.effectiveFrom !== b.effectiveFrom) {
        return b.effectiveFrom.localeCompare(a.effectiveFrom);
      }
      return b.versionNumber - a.versionNumber;
    });
  return eligible[0] ?? null;
}

/**
 * Returns true if the given calendar date is a confirmed holiday or configured weekly off.
 */
export function isDateExcludedByOffOrHoliday(
  classDate: string,
  weeklyOffDays: number[],
  holidays: Pick<Holiday, "startDate" | "endDate" | "deletedAt">[]
): { excluded: boolean; reason: "weekly_off" | "holiday" | null } {
  const dow = getDayOfWeekFromDateString(classDate);
  if (weeklyOffDays.includes(dow)) {
    return { excluded: true, reason: "weekly_off" };
  }
  const onHoliday = holidays.some(
    (h) => !h.deletedAt && classDate >= h.startDate && classDate <= h.endDate
  );
  if (onHoliday) {
    return { excluded: true, reason: "holiday" };
  }
  return { excluded: false, reason: null };
}

/**
 * Generates deterministic dated regular class drafts from `fromDate` to `toDate`,
 * clamped to never precede `semester.startDate`.
 * Existing regular occurrences for the same (weeklySlotId, classDate) are skipped so
 * historical records and marked attendance are never duplicated or overwritten.
 */
export function buildRegularOccurrenceDrafts(params: {
  semester: Semester;
  versions: TimetableVersion[];
  slots: WeeklyClassSlot[];
  holidays: Holiday[];
  existingOccurrences: Pick<
    DatedClassOccurrence,
    "weeklySlotId" | "classDate" | "isExtra" | "deletedAt"
  >[];
  fromDate: string;
  toDate: string;
}): GeneratedOccurrenceDraft[] {
  const {
    semester,
    versions,
    slots,
    holidays,
    existingOccurrences,
    fromDate,
    toDate,
  } = params;

  const effectiveStart =
    fromDate < semester.startDate ? semester.startDate : fromDate;
  if (effectiveStart > toDate || versions.length === 0) return [];

  const existingKeys = new Set<string>();
  for (const occ of existingOccurrences) {
    if (!occ.deletedAt && !occ.isExtra && occ.weeklySlotId) {
      existingKeys.add(`${occ.weeklySlotId}::${occ.classDate}`);
    }
  }

  const slotsByVersionAndDay = new Map<string, WeeklyClassSlot[]>();
  for (const slot of slots) {
    const key = `${slot.timetableVersionId}::${slot.dayOfWeek}`;
    const list = slotsByVersionAndDay.get(key) ?? [];
    list.push(slot);
    slotsByVersionAndDay.set(key, list);
  }

  const dates = enumerateDateRange(effectiveStart, toDate);
  const drafts: GeneratedOccurrenceDraft[] = [];

  for (const classDate of dates) {
    const version = resolveTimetableVersionForDate(versions, classDate);
    if (!version) continue;

    const dow = getDayOfWeekFromDateString(classDate);
    const daySlots =
      slotsByVersionAndDay.get(`${version.id}::${dow}`) ?? [];
    if (daySlots.length === 0) continue;

    const exclusion = isDateExcludedByOffOrHoliday(
      classDate,
      semester.weeklyOffDays,
      holidays
    );

    // Per spec: "On confirmed holidays/weekly offs: Do not create active regular classes."
    // If excluded, we skip creating new active regular classes!
    if (exclusion.excluded) {
      continue;
    }

    for (const slot of daySlots) {
      const key = `${slot.id}::${classDate}`;
      if (existingKeys.has(key)) continue;

      drafts.push({
        semesterId: semester.id,
        userId: semester.userId,
        subjectId: slot.subjectId,
        subjectNameSnapshot: slot.subjectNameSnapshot,
        timetableVersionId: version.id,
        weeklySlotId: slot.id,
        classDate,
        startTime: slot.startTime,
        endTime: slot.endTime,
        startsAtUtc: localDateTimeToUtc(
          classDate,
          slot.startTime,
          semester.timezone
        ),
        endsAtUtc: localDateTimeToUtc(
          classDate,
          slot.endTime,
          semester.timezone
        ),
        room: slot.room,
        classType: slot.classType,
        color: slot.color,
        status: "scheduled",
      });
    }
  }

  return drafts;
}
